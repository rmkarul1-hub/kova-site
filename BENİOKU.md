KOVA her sabah Türkiye saatiyle 05.00’te en fazla üç konser seçer.
En az üç gün sonraki konserlerden önce farklı sanatçıları gösterir.
Ana dala kod gönderdiğinde de site yenilenir.
GitHub’da Settings → Pages altında kaynak olarak GitHub Actions’ı seç.
Settings → Secrets and variables → Actions bölümünü aç.
Variables’a SUPABASE_URL, Secrets’a SUPABASE_PUBLISHABLE_KEY ekle.
Elle yenilemek için Actions → Konserler → Run workflow’u ana dalda çalıştır.
Yenileme başarısız olursa önceki liste yayımlanır ve işlem kırmızı görünür.
Hata e-postası almak için GitHub bildirimlerinde Actions e-postalarını aç.
Tarayıcı geçmiş konserleri gizler, hepsi geçtiyse “Yeni tarihler yakında.” yazar.
