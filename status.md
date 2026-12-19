# Routempo · 19 Aralık 2026

[Canlı planlayıcı](https://routempo.beydahsaglam.com/) · [Kaynak](https://github.com/beydah/routempo) · [Denetim](audit.md) · [Kurulum](docs/setup.md)

## Ne değişti?

Logo ve marka renkleri korundu. Açık temada önce adresler ve saatler geliyor. Harita ve ayrıntılar gerektiğinde açılıyor. Hareket ve geçişler ikincil tutuldu. Beş ürün sorusuna yanıt gelmediğinden misafir kullanımını, isteğe bağlı yerel kaydı ve ulaşım türleri arasında karşılaştırmayı seçtik.

- Mobil [önce](docs/before-mobile.png) · [sonra](docs/planner-390.png) · [sonuç](docs/results-390.png)
- Masaüstü [önce](docs/before-desktop.png) · [sonra](docs/planner-1440.png) · [sonuç](preview.png)

Adres yazmak tek başına koordinat üretmiyordu. Öneriler, klavye seçimi ve haritadan konum seçimi bu sorunu ele alıyor. Transitous bazı bölgelerde tarife döndürmüyor. Böyle durumlarda tekrar deneme, harici harita ve kapsam içindeyse İETT durak rehberi sunuluyor. Rehber yalnızca TM13 ve 55T üzerindeki seçili durakları kapsıyor. 21 Aralık sabahı denemesinde saatli sonuç alınamadı. Başlangıç ve bitiş yürüyüşü toplamı yaklaşık 4 dakika çıktı. Aktarma yürüyüşü bu hesaba dahil değil.

Kalkış, araç ve yürüyüş sınırları korunuyor. Varış aralığını kaçıranlar ayrı gösteriliyor. Geçerli seçeneklerde süre ve varış zamanı normalize ediliyor. İlk kalkışla karşılaştırma ve tür bazında seçenekler var. OSRM sabit süre verdiğinden farklı saatlerde aynı yol sorgusu tekrarlanmıyor. Tarihsel trafik ve hat talebi canlı yoğunluğu göstermiyor.

## Doğrulama

33/33 otomatik test geçti. Canlı Chrome denemesinde 320, 360, 375, 390, 412, 430, 768, 1024 ve 1440 piksel genişliklerde form ve sonuçlar sınandı. 390 pikselde ana düğme eskiden 1082 pikselde başlıyordu, şimdi 523 pikselde bitiyor. Kadıköy–Taksim sorgusu 1,91 saniye, DOMContentLoaded 1,49 saniye sürdü. Bunlar tek çalıştırma ölçümleri. Dil değişimi, harita, düzenleme ve çevrimdışı hata durumu denendi. Fiziksel telefonlar sınanmadı.

DNS CNAME Vercel'e çözülüyor. İki IPv4 adresi döndü. IPv6 doğrulanamadı. HTTP 308 ile HTTPS'e geçiyor. Ana sayfa, robots.txt, sitemap.xml ve connections.js HTTPS 200 döndürdü. Statik HTML formu ve bilgi sayfaları sunuluyor. Rota hesabı tarayıcıda JavaScript gerektiriyor. ChatGPT web aracı sayfaya ulaşamadı. Tarayıcıdan erişim başarılı olsa da özel tarayıcı botlarının erişimi doğrulanamadı.

## İşletim ve sıradaki işler

Yeni ücretli hizmet açılmadı. Her tür için normalde bir rota çağrısı, ek olarak adres aramaları ve harita karoları kullanılır. Yürüyüş kontrolü iki ek çağrı yapabilir. Yerel sınırlar adres aramasında 60/gün ve 900/ay, tür başına 20/gün ve 300/ay. Bunlar sunucu kotası sağlamaz. Yaygın kullanımdan önce lisanslı tam tarife kaynağı, merkezi kota ve trafik verisi gerekir.

Misafir sürümünde veritabanı değişmedi. Supabase hesabı entegrasyonu, Google OAuth ve Google Routes etkin değil. Tarayıcıya özel anahtar konmadı. Hesaplar için ayrı proje, OAuth istemcisi ve kullanıcıya özel erişim kuralları gerekiyor. Ücretli çağrılar için bütçe kararı gerekiyor.

Vercel üretim sürümü dpl_41RwX84UJ71dXaAF8QQ1gTXch4jw. Önizleme dpl_dxHrWW1vg6dxXZhHRQ8kTtKfbFbi üzerinde yeni modül HTTP 200 döndürdü. Geri almak için Vercel Deployments üzerinden dpl_2MPcu43sHNVroBNkP3bC2Z6FpDQe sürümünü yeniden üretime taşıyıp alan adını ve aramayı sınayın. GitHub Pages ayrı çalışır. Gerekirse sürüm commit'ini git revert ile geri alıp CI sonucunu kontrol edin. Önceki kaynak 58e44ba.