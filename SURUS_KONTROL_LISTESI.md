# Yedi Tepe – Elle Sürüş Kontrol Listesi (Aşama 5 + Aşama 6)

Bu liste **senin** (insan sürücünün) bakacağı yerler içindir. Otomatik pilotun sonuçları raporlarda ayrı durur (`YEDI_TEPE_ASAMA_5_RAPOR.md` bölüm 6, `YEDI_TEPE_ASAMA_6_RAPOR.md` bölüm 9). Pilotun "temiz" dediği bir yer burada yine de bakılacak diye listelenmiş olabilir: pilot insan gibi sürmez, gözle görülen sorunu ölçemez.

## Nasıl kullanılır

1. Geliştirme sunucusunu başlat:

   ```powershell
   npm run dev
   ```

2. Tarayıcıda aşağıdaki adreslerden birini aç (port sunucunun yazdığı porttur, burada 5173 varsayıldı).
   - `?surus=<bölge>`: o bölgenin görevleriyle başlar.
   - `&git=x,z,yön`: aracı o noktaya koyar. `yön` radyandır: 0 = +z yönü, 1,57 = +x, 3,14 = −z.
3. Tuşlar:

   | Tuş | İşlevi |
   |---|---|
   | J | Sorun işaretle. Konum (x, y, z), yön, hız, yol kimliği ve o anki ekran görüntüsü kaydedilir. |
   | K | Görev tamam |
   | I | Sıradaki görev |
   | Shift+I | Sıradaki bölge |
   | Y | Görevin başına dön |
   | U | Paneli gizle |

4. Kayıtlar `.shots/surus/` altına düşer:
   - `elle-<bölge>-<saat>.json`: görevler, gözcü bulguları ve `isaretler` listesi. Her işarette `foto` alanı görüntünün adını verir.
   - `elle-<bölge>-<saat>-isaret<N>.png`
5. Her satırın sonucunu bu dosyaya yaz:
   - **Sonuç**: `[x]` tamam ya da `[!]` sorun
   - **Not**: kısa bir açıklama
   - **İşaret**: J ile kaydettiğin görüntünün numarası (ör. `isaret3`)

Bu dosyayı bana geri verdiğinde işaretli yerleri koordinatından bulurum.

## A6. Aşama 6'da değişen yerler (en öncelikli)

Bu satırların hiçbiri insan tarafından sürülmedi. Not sütunundaki ölçümler otomatik pilottan ya da fizik ölçüm setinden gelir; senin hissini yerine koymaz.

| # | Yer | Adres (eki) | Ne bakılacak | Sonuç | Not | İşaret |
|---|---|---|---|---|---|---|
| A6-1 | Levent, Hakim Sokağı yokuşu, üst uç | `?surus=levent&git=2017.1,-7945.9,0` | 50 ve 70 km/sa ile in. Tepede teker kalkıyorsa iniş artık daha sert olmalı (havada süzülme kaldırıldı). İniş "tak" diye mi, yoksa doğal mı? | [ ] | Fizik seti: en büyük kopma 0,13 m, tepede en çok 0,52 sn havada (20 m/sn) | |
| A6-2 | Levent, Ağaoğlu / Hakim tepe noktası | `?surus=levent&git=1882,-7913` | Tepeden geç. Gövde 0,17 m kalkıyor (fizik seti); gözle sıçrama gibi görünüyor mu? | [ ] | Aşama 5'te de aynı yerde 0,17 m | |
| A6-3 | Levent, Çil Sokağı 90° köşe | `?surus=levent&git=1572,-7786` | Köşeyi dönerken iç kenarda kaplama bitiyor, arazi 0,76 m alçakta. Araç köşede 23° yana yatıyor (yalnız görüntü). Kenar bir kot farkı gibi görünüyor mu, köşe dönülebilir mi? | [ ] | Gözlendi (zemin sorgusu) | |
| A6-4 | 15 Temmuz, Muallim Naci Caddesi kavşağı | `?surus=15temmuz&git=4849.4,-5635.3,0` | Kavşaktan geç, Sahil Çıkmazı Sokağı'na dön. Ağızda basamak, havada duran ya da gömülen trafik aracı var mı? | [ ] | Sahil Çıkmazı ağzı artık eğimli başlangıçla v2 | |
| A6-5 | 15 Temmuz, Muallim Naci'nin batısındaki dik yan yol (OSM 229738029) | `?surus=15temmuz&git=4849.4,-5635.3,4.7` | Bu yol veride ilk 8 m'de 3 m tırmanıyor (%36–40). Gerçekte böyle dik mi? Yokuşa çıkabiliyor musun? | [ ] | **İnsan kontrolü gerekli:** veri doğrulanamadı, ağız v1'de bırakıldı | |
| A6-6 | 15 Temmuz, Leylekyuvası'na çıkan sokak, keskin viraj | `?surus=15temmuz&git=4064.6,-5712.3,3.14` | Virajın iç kenarından yavaş dön. Aşama 5'te 0,64 m basamak vardı; şimdi ölçümde 5 cm. | [ ] | Ölçüldü (üretici) | |
| A6-7 | Mahmutbey, bağlantı kolu | `?surus=mahmutbey&git=-12262.3,-5634.4,0` | İki kaplamanın birleştiği çizgide araç bir an çöküyor mu? | [ ] | Pilot 113/114 → 114/114 | |
| A6-8 | 15 Temmuz Köprüsü tabliye–viyadük birleşimi | `?surus=15temmuz&git=4900,-5400` | 70–90 km/sa ile köprüye gir ve çık. Birleşimde vuruntu ya da kamera titremesi var mı? | [ ] | | |
| A6-9 | Sultanahmet, Torun Sokağı – Küçük Ayasofya kavşağı | `?surus=sultanahmet&git=152,10` | Kavşaktan yavaş geç. Taş yol ile asfalt birleşiminde basamak hissi var mı? | [ ] | Fizik seti: en büyük kopma 4,4 cm | |
| A6-10 | Galata Köprüsü, Eminönü girişi | `?surus=galata&git=-353,-1510` | Köprüye gir. Girişte basamak var mı? | [ ] | | |
| A6-11 | Galata (kapatılan 6,6 m boşluk) | `?surus=galata&git=4563.2,815.5,0` | Aşama 5'te çözülmeyen boşluk kapatıldı. Kaplamada delik görünüyor mu? | [ ] | Ölçüldü: boşluk denetiminde yok | |
| A6-12 | Mahmutbey, v1'de kalan Y ayrımı (kot çelişkisi) | `?surus=mahmutbey&git=-12278.9,-5565.2` | İki yol üst üste biniyor (kot farkı 0,34 m). Hangi yüzeye bastığın belli mi, kenarda çıkıntı var mı? | [ ] | Dikiş prototipi bunu çözmedi (rapor bölüm 6) | |
| A6-13 | Genel: sert fren ve dik yokuşta kalkış | Herhangi bir bölge | 100 km/sa'ten tam fren (ölçüm 48 m), %33'te kalkış (ölçüm: geri kayma yok). Gerçekçi mi? | [ ] | Fizik seti | |

## A. Aşama 5'te değişen yerler (öncelikli)

| # | Yer | Adres (eki) | Ne bakılacak | Sonuç | Not | İşaret |
|---|---|---|---|---|---|---|
| A1 | Levent, Hakim Sokağı yokuşu (%27), üst uç | `?surus=levent&git=2017.1,-7945.9,0` | 30, 50 ve 70 km/sa ile in. Araç tepede havalanıyor mu, gövde yaylanması doğal mı, inişte fren tutuyor mu? | [ ] | | |
| A2 | Levent, Hakim Sokağı yokuşu, alt kavşak | `?surus=levent&git=1985.6,-7852.2,2.4` | Kavşaktan yokuşa çık ve tersine in. Kavşak yüzeyinde çukur, oluk ya da basamak hissi var mı? (Aşama 4'te 0,4 m oluk vardı.) | [ ] | | |
| A3 | Levent, Hakim Sokağı, orta kesim | `?surus=levent&git=2010,-7900,3.3` | Yokuşta dur ve yeniden kalk. Araç geri kayıyor mu, kalkış gücü yeterli mi? | [ ] | | |
| A4 | 15 Temmuz, Muallim Naci yan yolu bağlantısı | `?surus=15temmuz&git=4652.6,-4977.3,0` | Yan yoldan ana yola geç ve tersine dön. Aşama 4'te 0,47 m basamak vardı; artık yumuşak geçiş olmalı. | [ ] | | |
| A5 | 15 Temmuz, yaya yolunun bitişiği | `?surus=15temmuz&git=4798.3,-5374.7,0` | Araç yaya yoluna "yapışıp" 0,3 m yukarı sıçrıyor mu? Araç kaplamasında kalmalı. | [ ] | | |
| A6 | Kuzey Marmara Otoyolu, taşıt izleri silinen kesim | `?surus=mahmutbey&git=-6553.6,-25448.5,1.57` | Şeritte bina kalmamalı. Uzaktan bakınca şeritte kutu görünüp yaklaşınca kayboluyor mu? (Uzak bina katmanında kalmış olabilir.) | [ ] | | |
| A7 | Otoyol, ikinci kesim | `?surus=mahmutbey&git=2490.7,-23834.9,1.57` | A6 ile aynı | [ ] | | |
| A8 | Kapatılan boşluk (U dönüşü) | `?surus=mahmutbey&git=-17095,-10414,0` | Kaplamada delik ya da üçgen boşluk var mı? | [ ] | | |
| A9 | Kapatılan boşluk (U dönüşü) | `?surus=mahmutbey&git=-13936,-10843,0` | A8 ile aynı | [ ] | | |
| A10 | 6,6 m boşluk (Aşama 6'da kapatıldı, A6-11) | `?surus=galata&git=4563.2,815.5,0` | Boşluk görünüyor mu, araç içine düşüyor mu? (Çözülmedi, raporda bölüm 7.) | [ ] | | |
| A12 | Levent, Güzeldere Caddesi bağlantı kolu | `?surus=levent&git=1690,-8398,4.3` | Batıya doğru 50 km/sa ile in. Kavşağa girerken basamak ya da sıçrama hissi var mı? (Zeminde iki yüzey üst üste: kol ucu 86,77, kavşak 86,50. Pilot bir koşuda takıldı, son koşuda temiz geçti.) | [ ] | | |
| A13 | Mahmutbey, bağlantı kolu | `?surus=mahmutbey&git=-12262.3,-5634.4,0` | 0,5 m'lik kaplama boşluğu ve 0,42 m düşüş (pilot burada "yol kotu sıçraması" buldu). Aşama 6: A6-7. | [ ] | | |
| A14 | 15 Temmuz, Muallim Naci Caddesi kavşağı | `?surus=15temmuz&git=4860,-5660,0` | Caddeden kavşağa doğru 50 km/sa ile geç, sonra Sahil Çıkmazı Sokağı'na ve batıdaki dik yan yola dön. Kaplamada basamak, havalanma ya da havada duran trafik aracı var mı? (Kavşak v1'de; bu gece trafik araçları burada zeminin 0,6 m üstünde ölçüldü.) | [ ] | | |
| A15 | 15 Temmuz, Leylekyuvası Sokağı'na çıkan sokak, viraj | `?surus=15temmuz&git=4067,-5690,3.14` | Yokuştan viraja doğru in, virajın iç kenarından yavaş dön. Virajda 0,6 m'lik basamak hissi var mı? (Pilot 3,5 m/sn ile bastı.) | [ ] | | |
| A11 | Genel: yeni süspansiyon | Herhangi bir bölge | Kaldırım kenarına çıkış, hız kesici, sert fren ve dik yokuşta kalkış. Gövde fazla mı sallanıyor, sert mi? | [ ] | | |

## B. Beş bölgede insan gözü isteyen maddeler

| # | Bölge | Adres (eki) | Ne bakılacak | Sonuç | Not | İşaret |
|---|---|---|---|---|---|---|
| B1 | Mahmutbey | `?surus=mahmutbey` | Katılma ve ayrılma kolları sürerken doğal hissediliyor mu? | [ ] | | |
| B2 | Mahmutbey | `?surus=mahmutbey` | Gişe / yan yol ayrımlarında hangi şeridin nereye gittiği anlaşılıyor mu? | [ ] | | |
| B3 | Mahmutbey | `?surus=mahmutbey` | Trafik katılırken yol veriyor mu, kırmızıda duruyor mu? | [ ] | | |
| B4 | Sultanahmet | `?surus=sultanahmet` | Dar sokaklarda kaldırım ve bina köşeleri sürüşü engelliyor mu? | [ ] | | |
| B5 | Sultanahmet | `?surus=sultanahmet` | Arnavut kaldırımı ile asfaltın birleştiği yerde gözle görülür boşluk var mı? | [ ] | | |
| B6 | Sultanahmet | `?surus=sultanahmet` | Tramvay hattı boyunca sürüş rahat mı? | [ ] | | |
| B7 | Levent | `?surus=levent` | Büyükdere Caddesi alt / üst geçitlerde yön seçimi doğru mu? | [ ] | | |
| B8 | Levent | `?surus=levent` | Kule çevresindeki yan yollara giriş çıkış rahat mı? | [ ] | | |
| B9 | Levent | `?surus=levent` | Çok şeritli bölümde şerit çizgileri yolla uyumlu mu? | [ ] | | |
| B10 | Galata | `?surus=galata` | Köprü girişlerinde (Eminönü, Karaköy) zeminde görünür basamak var mı? | [ ] | | |
| B11 | Galata | `?surus=galata` | Köprü üstünde tramvay yolu ile şerit ayrımı doğru mu? | [ ] | | |
| B12 | Galata | `?surus=galata` | Kıyı kavşaklarında çizgiler ve oklar anlaşılır mı? | [ ] | | |
| B13 | 15 Temmuz | `?surus=15temmuz` | Köprü tabliyesi ile yaklaşım viyadüğü birleşimi gözle düzgün mü? | [ ] | | |
| B14 | 15 Temmuz | `?surus=15temmuz` | Katılımlardan köprüye girerken araç korkuluğa takılıyor mu? | [ ] | | |
| B15 | 15 Temmuz | `?surus=15temmuz` | Köprü üstünde uzun sürüşte kamera ve zemin titriyor mu? | [ ] | | |

## C. Bilerek değiştirilmeyen bina çakışmaları (gözle karar)

Bu binalar OSM'de gerçek bina olarak kayıtlı. Kırpılınca tabanları çok küçülüyordu, bu yüzden yerinde bırakıldılar. Sürüşü engelliyorlarsa işaretle; engellemiyorlarsa öyle kalsınlar.

| # | Yer | Adres (eki) | Ne bakılacak | Sonuç | Not | İşaret |
|---|---|---|---|---|---|---|
| C1 | Yeniköy, Köybaşı Caddesi kıyısındaki lokantalar | `?surus=levent&git=7296.5,-12351.3,0` | Bina caddeye 4 m giriyor. Yol mu fazla geniş, bina mı yanlış yerde? | [ ] | | |
| C2 | 9092,6; −5835 (sokak ekseninde OSM binası) | `?surus=15temmuz&git=9092.6,-5835,0` | Sokak binanın içinden geçiyor mu? | [ ] | | |
| C3 | 6082,4; 10434,8 (1 katlı, 0,8 m yükseklikte "bina") | `?surus=levent&git=6082.4,10434.8,0` | Yolun ortasında alçak bir duvar/kutu var mı? | [ ] | | |
