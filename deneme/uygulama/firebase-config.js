/* Firebase proje ayarları (gizli değildir; oyunun Firebase projesini bulmasını sağlar) */
window.PARAPOLY_FB = {
  "apiKey": "AIzaSyAmMNo3Lqcz_LOjtLzXdwDvpZezAWLPHO0",
  "authDomain": "parapoly-78f0d.firebaseapp.com",
  "databaseURL": "https://parapoly-78f0d-default-rtdb.europe-west1.firebasedatabase.app",
  "projectId": "parapoly-78f0d",
  "storageBucket": "parapoly-78f0d.firebasestorage.app",
  "messagingSenderId": "483524809862",
  "appId": "1:483524809862:web:4fddc3133ef37a8df1ed07"
};
/* Oyunun internet adresi (davet ve paylaşım bağlantıları için). Sonu / ile biter. */
window.PARAPOLY_URL = window.PARAPOLY_URL || "https://parapolyoyun.web.app/";
/* GitHub deposu (Android güncelleme kontrolü için) */
window.PARAPOLY_REPO = window.PARAPOLY_REPO || "";
/* Sesli sohbet: istersen kendi TURN sunucunu yaz (bos birakilirsa ucretsiz Open Relay kullanilir). Ornek:
   window.PARAPOLY_ICE = [{urls:"turn:SUNUCU:80", username:"KULLANICI", credential:"SIFRE"}]; */
/* Gizlilik ve hesap silme talepleri icin iletisim e-postasi (Google Play gelistirici e-postasi) */
window.PARAPOLY_MAIL = window.PARAPOLY_MAIL || "parapoly001@gmail.com";
/* AdMob odullu reklam. Asagidakiler Google'in TEST kimlikleridir. Test kimlikleriyle (test:1) Google Play ve iPhone
   paketlerine reklam eklenmez, odul hediye olarak verilir. Gercek kimlikler gelince app, unit, iosApp, iosUnit degisir
   ve test 0 olur; bir sonraki derlemede reklam kendiliginden acilir. */
window.PARAPOLY_ADMOB = window.PARAPOLY_ADMOB || {app:"ca-app-pub-3940256099942544~3347511713", unit:"ca-app-pub-3940256099942544/5224354917", iosApp:"ca-app-pub-3940256099942544~1458002511", iosUnit:"ca-app-pub-3940256099942544/1712485313", test:1};
/* Magaza baglantilari. Google Play'de yayina girince PARAPOLY_PLAY_LIVE = 1 yapilir: indir.html Android'i Play'e yollar.
   App Store'da yayina girince uygulamanin App Store adresi PARAPOLY_IOS_STORE'a yazilir (ornek: https://apps.apple.com/app/id1234567890). */
window.PARAPOLY_PLAY_LIVE = window.PARAPOLY_PLAY_LIVE || 0;
window.PARAPOLY_IOS_STORE = window.PARAPOLY_IOS_STORE || "";
