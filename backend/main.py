"""
SkewSense - FastAPI Backend
Veri çarpıklığı analizi ve partition stratejisi önerisi
"""

import os
import pickle
from typing import Optional

import numpy as np
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

# ==============================
# App & CORS
# ==============================
app = FastAPI(
    title="SkewSense API",
    description="Dağıtık büyük veri sistemlerinde veri çarpıklığı analizi",
    version="1.0.0"
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

MODEL_DIR = os.path.join(os.path.dirname(__file__), "model")
STRATEGY_MODEL_PATH = os.path.join(MODEL_DIR, "strategy_model.pkl")
PARTITION_MODEL_PATH = os.path.join(MODEL_DIR, "partition_model.pkl")

with open(STRATEGY_MODEL_PATH, "rb") as f:
    strategy_model = pickle.load(f)

with open(PARTITION_MODEL_PATH, "rb") as f:
    partition_model = pickle.load(f)

# 0,1,2 -> hash, range, custom_salting
STRATEGY_LABEL_MAP = {0: "hash", 1: "range", 2: "custom_salting"}
STRATEGY_INVERSE_LABEL_MAP = {v: k for k, v in STRATEGY_LABEL_MAP.items()}


# ==============================
# Request / Response Modelleri
# ==============================
class AnalyzeRequest(BaseModel):
    table_name: str = Field(..., description="Spark tablosu veya view adı")
    skew_column: str = Field(..., description="Çarpıklık analizi yapılacak sütun adı")
    total_row_count: int = Field(..., gt=0, description="Toplam satır sayısı")
    unique_key_count: int = Field(..., gt=0, description="Benzersiz anahtar sayısı (skew_column için)")
    max_frequency: int = Field(..., gt=0, description="En sık görülen anahtarın frekansı")

    min_partition: Optional[int] = Field(
        default=None,
        description="Önerilecek minimum partition sayısı (opsiyonel)",
    )
    max_partition: Optional[int] = Field(
        default=None,
        description="Önerilecek maksimum partition sayısı (opsiyonel)",
    )

    data_type: Optional[str] = Field(
        default=None,
        description="Skew sütununun veri tipi (ör. numeric, categorical, timestamp)",
    )
    resource_profile: Optional[str] = Field(
        default="medium",
        description="Kaynak profili: low / medium / high",
    )


class AnalyzeResponse(BaseModel):
    table_name: str
    skew_column: str
    total_row_count: int
    unique_key_count: int
    max_frequency: int

    avg_frequency: float
    skew_ratio: float
    imbalance_ratio: float

    risk_level: str
    recommended_strategy: str
    recommended_partition_count: int
    confidence_level: str

    short_explanation: str
    generated_scala_code: str


# ==============================
# Özellik Hesaplama & Yardımcılar
# ==============================
def _encode_resource_profile(resource_profile: Optional[str]) -> int:
    value = (resource_profile or "medium").lower()
    if value == "low":
        return 0
    if value == "high":
        return 2
    return 1


def compute_features(req: AnalyzeRequest) -> dict:
    """Model için türetilmiş özellikleri hesapla."""
    avg_frequency = req.total_row_count / req.unique_key_count
    skew_ratio = req.max_frequency / req.total_row_count
    imbalance_ratio = req.max_frequency / avg_frequency
    resource_profile_encoded = _encode_resource_profile(req.resource_profile)

    return {
        "total_row_count": float(req.total_row_count),
        "unique_key_count": float(req.unique_key_count),
        "max_frequency": float(req.max_frequency),
        "avg_frequency": float(avg_frequency),
        "skew_ratio": float(skew_ratio),
        "imbalance_ratio": float(imbalance_ratio),
        "resource_profile_encoded": float(resource_profile_encoded),
    }


def _determine_risk_level(imbalance_ratio: float) -> str:
    """Çarpıklık seviyesi için sade risk etiketi."""
    if imbalance_ratio < 1.5:
        return "Low"
    if imbalance_ratio < 3.0:
        return "Medium"
    return "High"


def _confidence_to_level(prob: float) -> str:
    """Model olasılığını Low/Medium/High seviyesine çevir."""
    if prob < 0.5:
        return "Low"
    if prob < 0.8:
        return "Medium"
    return "High"


def _combined_confidence_level(prob: float, risk_level: str) -> str:
    """Olasılık ve risk seviyesini birlikte değerlendir."""
    base = _confidence_to_level(prob)
    if risk_level == "High" and base == "High":
        return "Medium"
    return base


def _clamp_partition(
    raw_value: float,
    min_partition: Optional[int],
    max_partition: Optional[int],
    resource_profile_encoded: float,
) -> int:
    """Ham partition tahminini güvenli ve ayrık aralığa sıkıştır."""
    # Varsayılan güvenli aralık
    default_min = 8
    default_max = 64

    lo = min_partition if (min_partition and min_partition > 0) else default_min
    hi = max_partition if (max_partition and max_partition >= lo) else default_max

    # Kaynak profiline göre yumuşak ölçekleme
    if resource_profile_encoded == 0:  # low
        hi = max(lo, int(hi * 0.8))
    elif resource_profile_encoded == 2:  # high
        hi = int(hi * 1.2)

    # Tahmini yuvarla ve clamp et
    value = int(round(raw_value))
    value = max(lo, min(value, hi))

    # Ayrık, pratik partition değerlerine yaklaştır
    allowed = [8, 16, 21, 24, 32, 48, 64]
    candidates = [v for v in allowed if lo <= v <= hi]
    if not candidates:
        return value

    snapped = min(candidates, key=lambda v: abs(v - value))
    return snapped


# ==============================
# Spark Kod Üretici
# ==============================
def generate_spark_code(
    table_name: str,
    skew_column: str,
    strategy: str,
    partition_count: int,
) -> str:
    """Seçilen stratejiye göre uygulanabilir Spark Scala kodu üret."""
    if strategy == "hash":
        return f"""// Hash-based partitioning for fairly balanced keys
import org.apache.spark.sql.functions.col

val df = spark.table("{table_name}")

val repartitionedDF = df.repartition({partition_count}, col("{skew_column}"))

// Write repartitioned data
repartitionedDF.write
  .mode("overwrite")
  .format("parquet")
  .save("/data/{table_name}_hash_partitioned")"""

    if strategy == "range":
        return f"""// Range-based partitioning for moderately skewed, ordered access patterns
import org.apache.spark.sql.functions.col

val df = spark.table("{table_name}")

val repartitionedDF = df.repartitionByRange({partition_count}, col("{skew_column}"))

// Optional: sort within partitions when you have strong ordering needs
// val sortedDF = repartitionedDF.sortWithinPartitions(col("{skew_column}"))

repartitionedDF.write
  .mode("overwrite")
  .format("parquet")
  .save("/data/{table_name}_range_partitioned")"""

    # custom_salting
    return f"""// Custom salting for highly skewed hot keys
import org.apache.spark.sql.functions._

val df = spark.table("{table_name}")

// Add a salted key to spread hot keys across partitions
val saltBuckets = math.max(4, math.min(16, {partition_count} / 2))

val salted = df.withColumn(
  "salted_key",
  concat(
    col("{skew_column}").cast("string"),
    lit("_"),
    (rand() * saltBuckets).cast("int")
  )
)

val repartitionedDF = salted.repartition({partition_count}, col("salted_key"))

repartitionedDF.write
  .mode("overwrite")
  .format("parquet")
  .save("/data/{table_name}_custom_salted")"""


# ==============================
# Açıklama Üretici
# ==============================
def generate_short_explanation(
    strategy: str,
    imbalance_ratio: float,
    partition_count: int,
    resource_profile: Optional[str],
) -> str:
    """Kısa, teknik ve savunulabilir açıklama üret."""
    profile = (resource_profile or "medium").lower()
    base = (
        f"Veri kümesinde anahtar bazında dengesizlik katsayısı (imbalance_ratio) {imbalance_ratio:.2f} olarak hesaplandı. "
    )

    if strategy == "hash":
        strategy_txt = (
            "Dengesizlik görece düşük olduğu için standart hash tabanlı partitioning seçildi. "
        )
    elif strategy == "range":
        strategy_txt = (
            "Orta düzeyde dengesizlik ve sıralı erişim ihtimali nedeniyle range tabanlı partitioning seçildi. "
        )
    else:
        strategy_txt = (
            "Yüksek dengesizlik ve hot-key baskınlığı nedeniyle custom salting ile anahtarların kontrollü olarak dağıtılması önerildi. "
        )

    if profile == "low":
        resource_txt = (
            "Kaynak profili düşük olduğundan partition sayısı daha temkinli bir seviyede tutuldu. "
        )
    elif profile == "high":
        resource_txt = (
            "Kaynak profili yüksek olduğundan daha agresif bir paralellik seviyesi güvenli kabul edildi. "
        )
    else:
        resource_txt = "Orta seviye kaynak profili için dengeli bir paralellik seviyesi hedeflendi. "

    partition_txt = f"Nihai öneri olarak {partition_count} partition kullanılmalıdır."

    return base + strategy_txt + resource_txt + partition_txt


# ==============================
# ENDPOINTS
# ==============================

@app.post("/analyze", response_model=AnalyzeResponse)
def analyze(request: AnalyzeRequest):
    """Metrikleri analiz et, strateji ve partition sayısı öner."""
    # 1) Özellikleri hesapla
    feats = compute_features(request)

    # 2) Strateji tahmini
    strategy_features = np.array([[
        feats["total_row_count"],
        feats["unique_key_count"],
        feats["max_frequency"],
        feats["skew_ratio"],
        feats["imbalance_ratio"],
        feats["resource_profile_encoded"],
    ]])

    strategy_pred = strategy_model.predict(strategy_features)[0]
    strategy = STRATEGY_LABEL_MAP[int(strategy_pred)]

    strategy_proba = strategy_model.predict_proba(strategy_features)[0]
    max_prob = float(strategy_proba.max())

    # Yüksek dengesizlik için güvenlik katmanı:
    # Eğer imbalance_ratio çok yüksekse ve model custom_salting önermediyse,
    # stratejiyi custom_salting'e yükselt.
    if feats["imbalance_ratio"] >= 10.0 and strategy != "custom_salting":
        strategy = "custom_salting"
        strategy_pred = STRATEGY_INVERSE_LABEL_MAP[strategy]

    # 3) Partition sayısı tahmini
    strategy_encoded = float(STRATEGY_INVERSE_LABEL_MAP[strategy])
    partition_features = np.array([[
        feats["total_row_count"],
        feats["unique_key_count"],
        feats["max_frequency"],
        feats["skew_ratio"],
        feats["imbalance_ratio"],
        feats["resource_profile_encoded"],
        strategy_encoded,
    ]])

    raw_partition = float(partition_model.predict(partition_features)[0])
    recommended_partition_count = _clamp_partition(
        raw_value=raw_partition,
        min_partition=request.min_partition,
        max_partition=request.max_partition,
        resource_profile_encoded=feats["resource_profile_encoded"],
    )

    # 4) Risk seviyesi, güven düzeyi ve açıklama
    risk_level = _determine_risk_level(feats["imbalance_ratio"])
    confidence_level = _combined_confidence_level(max_prob, risk_level)
    short_explanation = generate_short_explanation(
        strategy=strategy,
        imbalance_ratio=feats["imbalance_ratio"],
        partition_count=recommended_partition_count,
        resource_profile=request.resource_profile,
    )

    # 5) Spark Scala kodu üret
    scala_code = generate_spark_code(
        table_name=request.table_name,
        skew_column=request.skew_column,
        strategy=strategy,
        partition_count=recommended_partition_count,
    )

    return AnalyzeResponse(
        table_name=request.table_name,
        skew_column=request.skew_column,
        total_row_count=request.total_row_count,
        unique_key_count=request.unique_key_count,
        max_frequency=request.max_frequency,
        avg_frequency=round(feats["avg_frequency"], 6),
        skew_ratio=round(feats["skew_ratio"], 6),
        imbalance_ratio=round(feats["imbalance_ratio"], 6),
        risk_level=risk_level,
        recommended_strategy=strategy,
        recommended_partition_count=recommended_partition_count,
        confidence_level=confidence_level,
        short_explanation=short_explanation,
        generated_scala_code=scala_code,
    )


@app.get("/model-info")
def model_info():
    """Decision Tree modelinin karar mantığını açıkla."""
    from sklearn.tree import export_text

    strategy_feature_names = [
        "total_row_count",
        "unique_key_count",
        "max_frequency",
        "skew_ratio",
        "imbalance_ratio",
        "resource_profile_encoded",
    ]
    partition_feature_names = strategy_feature_names + ["strategy_encoded"]

    strategy_rules = export_text(strategy_model, feature_names=strategy_feature_names)
    partition_rules = export_text(partition_model, feature_names=partition_feature_names)

    return {
        "strategy_model": {
            "model_type": "Decision Tree Classifier",
            "features": strategy_feature_names,
            "labels": {str(k): v for k, v in STRATEGY_LABEL_MAP.items()},
            "max_depth": int(strategy_model.get_depth()),
            "n_leaves": int(strategy_model.get_n_leaves()),
            "decision_rules": strategy_rules,
        },
        "partition_model": {
            "model_type": "Decision Tree",
            "features": partition_feature_names,
            "max_depth": int(partition_model.get_depth()),
            "n_leaves": int(partition_model.get_n_leaves()),
            "decision_rules": partition_rules,
        },
        "description": (
            "Sistem iki aşamalı Decision Tree yaklaşımı kullanır:\n"
            "1) Strateji modeli veri çarpıklığını ve kaynak profilini dikkate alarak hash / range / custom_salting seçimini yapar.\n"
            "2) Partition modeli aynı özellikler ve seçilen stratejiye göre mantıklı bir partition sayısı önerir.\n"
            "Karar mantığı özellikle imbalance_ratio ve skew_ratio üzerinden açıklanabilir eşiklere dayanmaktadır."
        ),
    }


@app.get("/")
def root():
    return {"message": "SkewSense API is running", "docs": "/docs"}
