# SkewSense

**SkewSense**, dağıtık büyük veri ortamlarında (örneğin Apache Spark) tablolarınızdaki **veri çarpıklığını (data skew)** ölçmek ve buna göre **partition stratejisi** ile **partition sayısı** önermek için geliştirilmiş bir yardımcı araçtır. Makine öğrenmesi modelleri (Decision Tree) ile eğitilmiş modeller, tablo istatistiklerinize göre **hash**, **range** veya **custom salting** gibi stratejilerden birini seçer; risk seviyesi, güven düzeyi ve kısa bir açıklama üretir. İsteğe bağlı olarak **Scala/Spark tarzı örnek kod** da sunar.

Bu depo, **FastAPI** tabanlı bir backend ve **React (Vite)** ile yazılmış bir web arayüzünden oluşur.

---

## Ne işe yarar?

- Büyük tablolarda belirli anahtarlara (ör. `user_id`, `city`) aşırı yük biriktiğinde işler yavaşlar veya bazı executor’lar şişer; buna **skew** denir.
- SkewSense, **toplam satır**, **benzersiz anahtar sayısı**, **en sık görülen anahtarın frekansı** gibi girdilerle türetilen metriklerle (ör. skew oranı, dengesizlik oranı) durumu sınıflandırır.
- **Önerilen strateji** ve **önerilen partition sayısı** ile birlikte **risk seviyesi** ve **güven** bilgisi verir; geliştiricinin Spark tarafında repartition / salting gibi adımları planlamasına yardımcı olur.

---

## Mimari

| Bileşen | Teknoloji | Açıklama |
|--------|-------------|----------|
| API | FastAPI | `/analyze` uç noktası ile çarpıklık analizi ve öneri |
| ML | scikit-learn (Decision Tree) | Strateji ve partition sayısı için eğitilmiş `.pkl` modeller |
| Arayüz | React 19 + Vite | Form, sonuç kartları, örnek kod kopyalama / indirme |

Modeller `backend/train_model.py` ile sentetik senaryolar üzerinden yeniden eğitilebilir; çıktılar `backend/model/` altına yazılır.

---

## Kurulum

### Backend

```bash
cd backend
python -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
```

Gerekirse önce modelleri üretin:

```bash
python train_model.py
```

API’yi çalıştırın:

```bash
uvicorn main:app --reload --host 0.0.0.0 --port 8000
```

Dokümantasyon: [http://localhost:8000/docs](http://localhost:8000/docs)

### Frontend

```bash
cd frontend
npm install
npm run dev
```

Varsayılan olarak arayüz API’yi `http://localhost:8000` adresinde arar. Gerekirse `frontend/src/App.jsx` içindeki `API_URL` değerini güncelleyin.

---

## Kullanım özeti

1. Backend’i ve frontend’i yukarıdaki gibi başlatın.
2. Arayüzde tablo adı, toplam satır sayısı ve analiz edilecek sütun(lar) için **benzersiz anahtar sayısı** ile **en yüksek frekans** değerlerini girin.
3. Birden fazla sütun seçildiğinde, **en yüksek çarpıklık oranına** sahip sütun otomatik olarak analiz için kullanılır.
4. Sonuçta önerilen strateji, partition sayısı, risk ve üretilen örnek kodu görüntüleyebilirsiniz.

---

## Lisans ve katkı

Proje bitirme çalışması kapsamında geliştirilmiştir. Katkı ve geri bildirimler için issue veya pull request kullanabilirsiniz.

---

**SkewSense** — dağıtık veri sistemlerinde çarpıklığı anlamak ve partition kararlarını desteklemek için.
