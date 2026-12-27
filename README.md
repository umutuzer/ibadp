# ibADP

Ortak siparişlerin fişlerini asan, kimin kime ne kadar ödeyeceğini gösteren site. Yalnızca QR kod ya da onun bağlantısıyla açılır.

## Nasıl çalışır

- **Fiş as:** Siparişin ekran görüntüsünü seç. Ürünler, fiyatlar ve toplam cihazın içinde okunur. Kimin ne yediğini işaretle, fiş askıya asılsın.
- **Öde:** Fişteki adına dokun, IBAN'ı ve tutarı kopyala, "Ödendi, üstünü çiz" de.
- **Depo:** Fişteki herkesin üstü çizilince fiş, parayı ödeyen kişinin deposuna iner.
- **Borçlar:** Kimin kime toplam ne kadar borçlu olduğunu harita ve liste olarak gösterir; karşılıklı borçlar düşülür.
- **Sohbet:** QR'ı olan herkesin gördüğü ortak sohbet. Son 200 mesaj şifreli olarak gizli depoda durur.

## Kurulum

1. Bu klasörü herkese açık bir GitHub deposuna koy, Settings > Pages'ten yayına al.
2. Siteyi aç, "İlk kez kuruyorum" de. Sayfa, kayıtların duracağı ikinci ve **gizli** depoyu ve token'ı oluşturman için seni yönlendirir.
3. Çıkan QR'ı arkadaşlarınla paylaş.

## Güvenlik

- Bu depoda IBAN, isim, token ya da şifre yoktur. Kayıtlar gizli depoda AES-GCM ile şifreli durur.
- Şifre ve token yalnızca QR'daki bağlantının `#` sonrasındadır. QR'ı olan herkes kayıtları görebilir ve değiştirebilir; QR'ı ya da bağlantıyı herkese açık bir yerde paylaşma.
- QR yanlış birinin eline geçerse sitedeki QR penceresinden değiştir ve eski token'ı GitHub'dan sil.
- Yanlışlıkla silinen bir kayıt, gizli deponun commit geçmişinden geri alınabilir.

Ekran görüntüsü okuma: [tesseract.js](https://github.com/naptha/tesseract.js) (Apache 2.0). QR: [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT). Yazı tipleri: Pixelify Sans, Jersey 10 (OFL).
