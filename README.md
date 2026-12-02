# Moda Suite & Arka Bahçe — Kadıköy, İstanbul

Kadıköy / Moda merkezindeki **Moda Suite Hotel & Arka Bahçe** için hazırlanmış 3D WebGL uzaysal kaydırma (scrollytelling), Framer Motion animasyonları, 360° sürükle-bak oda inceleme stüdyosu ve şeffaf cam arayüzüne sahip web projesi.

## Özellikler
- **3D WebGL Uzaysal Galeri (`Three.js`)**: Sayfa kaydırıldıkça kamera Z-ekseninde ilerler; Kadıköy, Moda tramvayı, süitler ve Arka Bahçe kavisli 3D portallar olarak sahnede süzülür.
- **Gerçek Tesis & Oda Fotoğrafları**: `public/assets/` altında yerel olarak barındırılan gerçek oda, banyo, mutfak, çatı süiti, sokak ve teras fotoğrafları.
- **360° Sürükle-Bak & Çoklu Oda Galerisi**: Her süit kartından açılan etkileşimli 3D oda inceleme stüdyosu.
- **Tam Responsive & Şeffaf Status Barlar**: Mobil (`safe-area-inset` uyumlu şeffaf alt/üst durum çubukları) ve masaüstü (sağ yüzen rota pusulası HUD) uyumlu.
- **GitHub Pages Otomatik Yayın**: `.github/workflows/deploy.yml` ile `main` dalına push edildiğinde otomatik derlenir ve yayınlanır.

## Kurulum ve Çalıştırma

```bash
npm install
npm run dev
```

## Üretim Derlemesi (Build)

```bash
npm run build
```

## GitHub'a Yükleme ve Yayınlama

1. GitHub'da yeni bir depo (repository) oluşturun ve bu klasörü pushlayın:
   ```bash
   git init
   git add .
   git commit -m "Moda Suite 3D WebGL website"
   git branch -M main
   git remote add origin https://github.com/<kullanici-adin>/<depo-adin>.git
   git push -u origin main
   ```
2. GitHub deponuzda **Settings → Pages → Source** kısmından **GitHub Actions** seçeneğini seçin.
3. Birkaç dakika içinde siteniz otomatik olarak yayına alınacaktır.
