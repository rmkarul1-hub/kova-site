KOVA her sabah Türkiye saatiyle 05.00’te İzmir, Ankara ve İstanbul’un konserlerini yeniler.
Her şehirde o günkü en çok üç konser görünür, `araclar/konser-sanatcilari.json` içindeki sanatçılar önce gelir. O gün konser yoksa sıradaki konser görünür.
Ana dala kod gönderdiğinde de site yenilenir.
GitHub’da Settings → Pages altında kaynak olarak GitHub Actions’ı seç.
Settings → Secrets and variables → Actions bölümünü aç.
Secrets’a SUPABASE_URL ve SUPABASE_PUBLISHABLE_KEY ekle.
Elle yenilemek için Actions → Konserler → Run workflow’u ana dalda çalıştır.
Yenileme başarısız olursa önceki liste yayımlanır ve işlem kırmızı görünür.
Hata e-postası almak için GitHub bildirimlerinde Actions e-postalarını aç.
Tarayıcı geçmiş konserleri gizler, hepsi geçtiyse “Yeni tarihler yakında.” yazar.
