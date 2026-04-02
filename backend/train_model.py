"""
SkewSense - Decision Tree Model Training Script
İki aşamalı (strateji + partition) Decision Tree modellerini sentetik veri ile eğitir.
"""

import os
import pickle
import numpy as np
from sklearn.base import clone
from sklearn.metrics import confusion_matrix
from sklearn.model_selection import StratifiedKFold, cross_val_predict, cross_val_score
from sklearn.tree import DecisionTreeClassifier, DecisionTreeRegressor, export_text


# ==============================
# Ortak özellik hesaplama
# ==============================
def compute_features(
    total_row_count: int,
    unique_key_count: int,
    max_frequency: int,
    resource_profile: str,
) -> dict:
    avg_frequency = total_row_count / unique_key_count
    skew_ratio = max_frequency / total_row_count
    imbalance_ratio = max_frequency / avg_frequency

    rp = resource_profile.lower()
    if rp == "low":
        rp_enc = 0
    elif rp == "high":
        rp_enc = 2
    else:
        rp_enc = 1

    return {
        "total_row_count": float(total_row_count),
        "unique_key_count": float(unique_key_count),
        "max_frequency": float(max_frequency),
        "avg_frequency": float(avg_frequency),
        "skew_ratio": float(skew_ratio),
        "imbalance_ratio": float(imbalance_ratio),
        "resource_profile_encoded": float(rp_enc),
    }


STRATEGY_LABEL_MAP = {0: "hash", 1: "range", 2: "custom_salting"}
STRATEGY_INVERSE_LABEL_MAP = {v: k for k, v in STRATEGY_LABEL_MAP.items()}


# ==============================
# 1. Sentetik Eğitim Verisi
# ==============================
# Çekirdek senaryolar: düşük / orta / yüksek skew ve farklı kaynak profilleri
synthetic_rows = []


def add_sample(
    total_row_count: int,
    unique_key_count: int,
    max_frequency: int,
    resource_profile: str,
    strategy_label: str,
    target_partitions: int,
) -> None:
    feats = compute_features(total_row_count, unique_key_count, max_frequency, resource_profile)
    synthetic_rows.append(
        {
            "features": feats,
            "resource_profile": resource_profile,
            "strategy_label": strategy_label,
            "target_partitions": target_partitions,
        }
    )


# Düşük skew → hash
add_sample(50_000_000, 10_000_000, 200_000, "medium", "hash", 16)
add_sample(120_000_000, 30_000_000, 350_000, "medium", "hash", 24)
add_sample(200_000_000, 40_000_000, 400_000, "high", "hash", 32)
add_sample(30_000_000, 8_000_000, 150_000, "low", "hash", 12)
add_sample(80_000_000, 20_000_000, 250_000, "low", "hash", 16)

# Orta skew → range
add_sample(40_000_000, 1_000_000, 4_000_000, "medium", "range", 24)
add_sample(90_000_000, 2_000_000, 9_000_000, "medium", "range", 32)
add_sample(150_000_000, 3_000_000, 12_000_000, "high", "range", 48)
add_sample(25_000_000, 700_000, 2_500_000, "low", "range", 16)
add_sample(60_000_000, 1_500_000, 6_000_000, "low", "range", 21)

# Yüksek skew / hot-key → custom_salting
add_sample(20_000_000, 50_000, 8_000_000, "medium", "custom_salting", 32)
add_sample(50_000_000, 80_000, 20_000_000, "medium", "custom_salting", 48)
add_sample(100_000_000, 120_000, 40_000_000, "high", "custom_salting", 64)
add_sample(15_000_000, 30_000, 7_000_000, "low", "custom_salting", 24)
add_sample(35_000_000, 60_000, 12_000_000, "low", "custom_salting", 32)


# Eğitim matrislerini oluştur
X_strategy = []
y_strategy = []
X_partition = []
y_partition = []

for row in synthetic_rows:
    f = row["features"]
    strat_label = STRATEGY_INVERSE_LABEL_MAP[row["strategy_label"]]

    # Strateji modeli özellikleri
    X_strategy.append(
        [
            f["total_row_count"],
            f["unique_key_count"],
            f["max_frequency"],
            f["skew_ratio"],
            f["imbalance_ratio"],
            f["resource_profile_encoded"],
        ]
    )
    y_strategy.append(strat_label)

    # Partition modeli özellikleri (ek olarak strateji kodu)
    X_partition.append(
        [
            f["total_row_count"],
            f["unique_key_count"],
            f["max_frequency"],
            f["skew_ratio"],
            f["imbalance_ratio"],
            f["resource_profile_encoded"],
            float(strat_label),
        ]
    )
    y_partition.append(row["target_partitions"])

X_strategy = np.array(X_strategy)
y_strategy = np.array(y_strategy)
X_partition = np.array(X_partition)
y_partition = np.array(y_partition)


# ==============================
# 2a. Strateji modeli: 5-katlı çapraz doğrulama (küçük örneklem → yüksek fold varyansı)
# ==============================
_cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)
_strategy_template = DecisionTreeClassifier(
    max_depth=4,
    random_state=42,
    min_samples_leaf=2,
)
_cv_scores = cross_val_score(
    clone(_strategy_template),
    X_strategy,
    y_strategy,
    cv=_cv,
    scoring="accuracy",
)
_cv_mean_pct = _cv_scores.mean() * 100
_cv_std_pct = _cv_scores.std() * 100
_y_oof = cross_val_predict(
    clone(_strategy_template),
    X_strategy,
    y_strategy,
    cv=_cv,
)
_cm = confusion_matrix(y_strategy, _y_oof, labels=[0, 1, 2])
_fold_pcts = [round(float(s) * 100, 1) for s in _cv_scores]
print(
    "📈 Strateji modeli 5-fold CV ortalama doğruluk:",
    f"{_cv_mean_pct:.1f}% (std: {_cv_std_pct:.1f} pp, kat başı: {_fold_pcts})",
)
print("📈 OOF karmaşıklık matrisi [satır=gerçek, sütun=tahmin], sıra: hash, range, custom_salting:")
print(_cm)


# ==============================
# 2. Modelleri Eğit
# ==============================
strategy_model = DecisionTreeClassifier(
    max_depth=4,
    random_state=42,
    min_samples_leaf=2,
)
strategy_model.fit(X_strategy, y_strategy)

partition_model = DecisionTreeRegressor(
    max_depth=4,
    random_state=42,
    min_samples_leaf=2,
)
partition_model.fit(X_partition, y_partition)

print("✅ Strategy modeli eğitim doğruluğu:", f"{strategy_model.score(X_strategy, y_strategy) * 100:.1f}%")
print("✅ Partition modeli R^2 skoru:", f"{partition_model.score(X_partition, y_partition):.3f}")


# ==============================
# 3. Modelleri Kaydet
# ==============================
model_dir = os.path.join(os.path.dirname(__file__), "model")
os.makedirs(model_dir, exist_ok=True)

strategy_path = os.path.join(model_dir, "strategy_model.pkl")
with open(strategy_path, "wb") as f:
    pickle.dump(strategy_model, f)

partition_path = os.path.join(model_dir, "partition_model.pkl")
with open(partition_path, "wb") as f:
    pickle.dump(partition_model, f)

print(f"✅ Strategy modeli kaydedildi: {strategy_path}")
print(f"✅ Partition modeli kaydedildi: {partition_path}")


# ==============================
# 4. Karar Kurallarını Göster
# ==============================
strategy_feature_names = [
    "total_row_count",
    "unique_key_count",
    "max_frequency",
    "skew_ratio",
    "imbalance_ratio",
    "resource_profile_encoded",
]
partition_feature_names = strategy_feature_names + ["strategy_encoded"]

print("\n📊 Strategy Decision Tree Kuralları:")
print(export_text(strategy_model, feature_names=strategy_feature_names))

print("\n📊 Partition Decision Tree Kuralları:")
print(export_text(partition_model, feature_names=partition_feature_names))


# ==============================
# 5. Örnek Tahminler
# ==============================
test_cases = [
    # Düşük skew, medium kaynak → hash + ~16-24 partition
    dict(total_row_count=60_000_000, unique_key_count=15_000_000, max_frequency=250_000, resource_profile="medium"),
    # Orta skew, medium kaynak → range
    dict(total_row_count=70_000_000, unique_key_count=1_800_000, max_frequency=7_000_000, resource_profile="medium"),
    # Yüksek skew, high kaynak → custom_salting
    dict(total_row_count=80_000_000, unique_key_count=70_000, max_frequency=30_000_000, resource_profile="high"),
]

print("\n🧪 Örnek Tahminler:")
for case in test_cases:
    feats = compute_features(
        case["total_row_count"],
        case["unique_key_count"],
        case["max_frequency"],
        case["resource_profile"],
    )
    s_vec = np.array(
        [
            [
                feats["total_row_count"],
                feats["unique_key_count"],
                feats["max_frequency"],
                feats["skew_ratio"],
                feats["imbalance_ratio"],
                feats["resource_profile_encoded"],
            ]
        ]
    )
    strat_pred = strategy_model.predict(s_vec)[0]
    strat_name = STRATEGY_LABEL_MAP[int(strat_pred)]

    p_vec = np.array(
        [
            [
                feats["total_row_count"],
                feats["unique_key_count"],
                feats["max_frequency"],
                feats["skew_ratio"],
                feats["imbalance_ratio"],
                feats["resource_profile_encoded"],
                float(strat_pred),
            ]
        ]
    )
    part_pred = partition_model.predict(p_vec)[0]

    print(
        f"  rows={case['total_row_count']:,}, unique={case['unique_key_count']:,}, "
        f"max_freq={case['max_frequency']:,}, profile={case['resource_profile']} "
        f"→ strategy={strat_name}, partitions≈{part_pred:.1f}"
    )
