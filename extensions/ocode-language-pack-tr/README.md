# O Code — Öz Türkçe Dil Paketi

O Code için yerleşik, çevrimdışı çalışan **Öz Türkçe** (`tr`) dil paketi. Hiçbir Pazar Yeri bağlantısı veya harici indirme gerektirmez; tüm çeviriler depo ile birlikte gelir ve Sıfır Veri Saklama (ZDR) ilkesine tam uyumludur.

## Neler İçerir?

- **Menü Çubuğu ve Eylemler:** Kütük, Düzenle, Seçim, Görünüm, Git, Çalıştır, Uçbirim, Yardım menüleri ve tüm pencere, düzen ve dosya komutları.
- **Çalışma Tezgâhı Parçaları:** Etkinlik Çubuğu, Birincil Kenar Çubuğu, Panel, Durum Çubuğu, Düzenleyici Sekmeleri, Kırıntılar, Bildirimler ve Hızlı Giriş.
- **Gezgin, Arama, Kaynak Denetimi, Aksaklık Ayıklama, Uçbirim, Çıktı ve Sorunlar** görünümleri.
- **Karşılama ve Başlangıç:** Hoş Geldiniz, Başlangıç, Son Kullanılanlar ve Kendinize Göre Uyarlayın akışları.
- **Eklentiler ve Uyarlamalar:** Eklenti görünümü, Pazar Yeri etiketleri, Uyarlamalar düzenleyicisi ve ayar kategorileri.
- **Görüntüleme Dili:** Kurulu / Kullanılabilir dil listeleri, yeniden başlatma iletişim kutuları ve dil paketi kurulum iletileri.
- **O Code Katkıları:** Sıfır Veri Saklama ilkesi, arka uç durumu, güncelleme denetimleri, görüntüleme dili komutları ve tüm O Code stüdyo katkıları.

## Öz Türkçe Terim Sözlüğü

| English | Öz Türkçe |
| --- | --- |
| File | Kütük |
| Folder | Dizin |
| Edit | Düzenle |
| Selection | Seçim |
| View | Görünüm |
| Go | Git |
| Run | Çalıştır |
| Terminal | Uçbirim |
| Help | Yardım |
| Explorer | Gezgin |
| Search | Arama |
| Source Control | Kaynak Denetimi |
| Run and Debug | Çalıştır ve Aksaklık Ayıkla |
| Extensions | Eklentiler |
| Settings | Uyarlamalar |
| Keyboard Shortcuts | Düğme Kısayolları |
| Command Palette | Buyruk Seçkesi |
| Problems | Sorunlar |
| Output | Çıktı |
| Debug Console | Aksaklık Ayıklama Konsolu |
| Save | Sakla |
| Save As | Farklı Sakla |
| Undo / Redo | Geri Al / Yinele |
| Cut / Copy / Paste | Kes / Çoğalt / Yapıştır |
| Find / Replace | Bul / Değiştir |
| Zero Data Retention | Sıfır Veri Saklama |
| Display Language | Görüntüleme Dili |
| Marketplace | Pazar Yeri |

## Görüntüleme Dilini Değiştirme

1. `Ctrl+Shift+P` (veya `Cmd+Shift+P`) ile **Buyruk Seçkesi**'ni açın.
2. **O Code: Görüntüleme Dilini Değiştir (Öz Türkçe / English)** komutunu çalıştırın veya doğrudan **O Code: Öz Türkçe'ye Geç** komutunu seçin.
3. O Code yeniden başlatıldığında arayüz tamamen Öz Türkçe olur.

Komut kimlikleri:

- `ocode.switchDisplayLanguage` — Öz Türkçe ile English arasında seçim yapar.
- `ocode.activateOzTurkce` — tek adımda Öz Türkçe'yi etkinleştirir.

## Biçim ve Tutarlılık

- Tüm kullanıcı arayüzü etiketleri O Code **Başlık Düzeni (Title Case)** kurallarına uyar; `ve`, `veya`, `ile`, `için`, `gibi`, `kadar`, `göre`, `de`, `da` gibi bağlaç ve ilgeçler küçük harf kalır.
- Tam cümleler normal cümle düzeninde yazılır.
- Türkçe `İ`/`I` büyük-küçük harf yazımı korunur (`İlkesini`, `Işık`, `Görüntüleme`).
- Her yer tutucu (`{0}`, `{1}`) ve menü anımsatıcısı (`&&`) İngilizce özgün iletiyle birebir eşleşir.
- Marka adları yalnızca **O Code** olarak geçer.

## Lisans

MIT
