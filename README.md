# Tek Kasa

![CI](https://github.com/sayhakilic61/tek-kasa/actions/workflows/ci.yml/badge.svg)
![Lisans](https://img.shields.io/badge/Lisans-Kullan%C4%B1m%20serbest%2C%20kopyalama%20izne%20ba%C4%9Fl%C4%B1-8A2BE2)
![Bağımlılık: 0](https://img.shields.io/badge/ba%C4%9F%C4%B1ml%C4%B1l%C4%B1k-0-1e5b3a.svg)

"Bu ay 90 bin lira ciro yaptım. Peki bana kaç lira kaldı?" Trendyol, Hepsiburada, Amazon, N11 ve kendi sitende satan biri için: siparişleri tek defterde toplar, **fatura taslağını kendiliğinden hazırlar**, iadede doğru belgeyi söyler, KDV'yi çıkarır ve her 100 liradan cebine kalanı gösterir.

**Dene (uydurma veriyle):** https://sayhakilic61.github.io/tek-kasa/

> **EN:** Local-first back office for Turkish marketplace sellers. Pulls orders and returns from Trendyol and Amazon SP-API, imports CSV from the rest, drafts UBL-TR e-invoices, picks the legally right return document, reports VAT, true profit and payout gaps. AES-256-GCM vault, zero dependencies. Tax rules default to Türkiye; other countries can be set for VAT and profit maths.

![Panel](docs/ekran.png)

## Ne yapar?

| Soru | Cevap |
|---|---|
| Gerçekten kazanıyor muyum? | Ciro = maliyet + komisyon + kargo + hizmet bedeli + KDV + **sana kalan**. Gün, kanal ve ürün bazında, kuruşu kuruşuna |
| En az kaça satmalıyım? | Fiyat masası: zarar etmeyen ve hedef kârı bırakan en düşük fiyat |
| Faturayı kim kesecek? | Kargoya verilen siparişin taslağı kendiliğinden hazırlanır; eksik bilgi varsa nedenini söyler, 7 günlük süreyi sayar |
| İade geldi, ne keseceğim? | Tüketicide gider pusulası ya da imzalı iade bölümü, kurumsalda alıcının iade faturası |
| Pazaryeri eksik mi yatırdı? | Ödeme dökümünü ver, sipariş sipariş farkı gör |
| Bu ay KDV ne kadar? | Belgelerden oran oran özet, muhasebeciye CSV |

## Kurulum

1. [Node.js](https://nodejs.org) LTS sürümünü kur (20 ya da üstü).
2. Bu sayfada **Code > Download ZIP** ile indir, klasöre çıkar.
3. Windows'ta `baslat.bat` dosyasına çift tıkla. Mac ve Linux'ta `node sunucu.js` yaz, `http://127.0.0.1:4161` adresini aç.

## Bağlantılar

| Kanal | Sipariş | İade |
|---|---|---|
| Trendyol | API ([v2](https://developers.trendyol.com/v3.0/docs/2-get-shipment-packages)) | API ([getClaims](https://developers.trendyol.com/v3.0/docs/2-getting-returned-orders)) |
| Amazon | API ([Orders 2026-01-01](https://developer-docs.amazon/sp-api/docs/orders-api-migration-guide)) | Elle |
| Hepsiburada, N11, kendi siten | CSV, sütunları sen eşlersin | Elle |

Pazaryerlerinden yalnız okur; sipariş durumu ya da stok değiştirmez.

## Nasıl çalışır?

```mermaid
flowchart LR
    A[Trendyol / Amazon API] --> C[Tek sipariş biçimi]
    B[CSV] --> C
    C --> D{Denetim<br/>tutar, VKN, KDV, kargo, çift fatura}
    D -- eksik --> E[Nedeniyle bekletir]
    D -- tamam --> F[UBL-TR taslağı]
    F --> G[Entegratörün] --> H[GİB]
    C --> I[Kâr, KDV, hakediş]
```

- **Kuruş kaybolmaz.** Tutarlar tam sayı kuruştur. Para denklemi 400 rastgele siparişte sınanır; hepsi iade edilince satış kalemleri tam sıfıra döner.
- **Çift fatura kesmez.** Aynı sipariş kaç kez gelirse gelsin tek kayıttır. Pazaryerinde başka fatura görünüyorsa durur. Otomatik kesim, açıldığı günden önceki siparişlere dokunmaz.
- **Emin değilse durur.** Satır toplamı pazaryerinin bildirdiği tutardan bir kuruş farklıysa fatura kesmez.

## Dayandığı kurallar

Fatura süresi teslimden sonraki 7 gün ([VUK 231/5](https://www.alomaliye.com/2026/01/08/vergi-usul-kanunu-kapsaminda-fatura-duzenlenmesinde-7-gun-suresi-karmasasi/)), internet satışı e-Arşiv bilgileri ve iade bölümü ([509 no'lu VUK Tebliği özeti](https://www.muhasebenews.com/?p=113417)), KDV hariç tutardan %1 e-ticaret stopajı ([9284 sayılı Karar, açıklama](https://www.alomaliye.com/2024/12/24/tum-yonleriyle-e-ticarette-tevkifat-uygulamasi-ve-ornekler/)), KDV oranları %1, %10, %20. Aralık 2026'da kontrol edildi; mevzuat değişir, mali müşavirine danış.

Almanya, Fransa ve Hollanda oranları ([AB, Temmuz 2026](https://www.europa.eu/youreurope/business/taxation/vat/vat-rules-rates)) hazırdır; başka ülke için kendi oranlarını yazarsın. Bu durumda yalnız vergi ve kâr hesabı yapılır.

## Sınırlar

- **Kendi başına yasal e-fatura kesmez.** İmzasız taslak üretir. Geçerli fatura için özel entegratör hesabın ya da GİB portalı gerekir. Mali müşavirlik yerine geçmez.
- **Gerçek satıcı hesabıyla denenmedi.** Trendyol ve Amazon bağlantısı resmî belgelere göre yazıldı, sahte sunucuyla test edildi. İlk günlerde sonucu panelinle karşılaştır.
- Üretilen XML biçim olarak sağlamdır ama GİB şema ve şematron denetiminden geçirilmedi. İlk belgeyi entegratörünün test ortamında dene.
- Entegratör adresi, XML'i doğrudan POST ile kabul eden bir servis ister. Çoğu entegratörün kendi API'si vardır; o durumda XML'i elle yüklersin.
- Tevkifat, ÖTV, istisna (%0), ihracat ve dövizli fatura yok; bu siparişlerde durur.
- Trendyol'un karşıladığı indirimin satıcıya ödemesi kâra eklenmez, hakediş farkı olarak görünür. Kapıda ödemede stopaj kesilmeyebilir.
- Alıcının e-Fatura mükellefi olup olmadığını GİB'e sormaz; Trendyol'un bildirdiği bilgiyi kullanır.
- Kira, personel ve reklam gibi genel giderler kâra dahil değildir.
- Tek bilgisayar, tek kullanıcı. Program kapalıyken sipariş çekmez.

## Güvenlik

Sunucu yalnız kendi bilgisayarını dinler. Defter ve API anahtarları parolanla (scrypt, AES-256-GCM) şifreli durur, anahtarlar tarayıcıya geri dönmez. **Parolayı unutursan veriler açılamaz.** Her gün ilk kayıtta şifreli yedek alınır (son 30). Canlı deneme sayfası şifresizdir; gerçek müşteri verisini oraya koyma. Müşteri bilgileri KVKK kapsamındadır.

## Geliştirme

`node --test tests/*.test.js` ile 33 test çalışır: KDV ve dağıtım, para denklemi, numara sırası, iade belgesi, XML, bağlantılar ve kasa güvenliği.

Bağımsız bir projedir; adı geçen pazaryerleri ve kurumlarla bağlantısı yoktur. Örneklerdeki firma ve kişiler uydurmadır.

## Lisans

Kendi işletmende ücretsiz kurup çalıştırabilirsin. Kopyasını ya da değiştirilmiş halini ayrı bir ürün veya depo olarak yayımlamak, satmak veya kendi eserin gibi göstermek izne bağlıdır ve 5846 sayılı FSEK kapsamında suç oluşturabilir. Ayrıntı: [LICENSE](LICENSE).
