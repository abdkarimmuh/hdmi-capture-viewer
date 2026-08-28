# HDMI Capture Viewer

PWA sederhana untuk menampilkan HDMI capture card secara fullscreen di browser — alternatif untuk aplikasi kamera bawaan device yang tidak bisa fullscreen.

Capture card terbaca sistem operasi sebagai UVC webcam, jadi aplikasi ini mengaksesnya lewat `getUserMedia` lalu menampilkannya di `<video>` fullscreen dengan kontrol tambahan (pilih device/resolusi, wake lock, lock orientasi landscape di mobile).

## Fitur

- Pilih video & audio source dari daftar device yang terdeteksi
- Pilih resolusi/frame rate (1080p60, 1080p30, 720p60, 720p30, 480p30, atau otomatis)
- Fullscreen dengan overlay kontrol yang auto-hide
- Lock orientasi landscape otomatis saat fullscreen di mobile
- Screen wake lock — layar tidak mati sendiri saat dipakai lama
- Deteksi device dicabut/dicolok ulang (`devicechange`) + tombol reconnect
- Installable sebagai PWA (manifest + service worker, bisa dibuka offline sebagai app shell)

## Menjalankan di Local

Butuh static server (tidak bisa dibuka langsung dari `file://` karena `getUserMedia` dan service worker butuh secure context).

```bash
cd hdmi-capture-viewer
python3 -m http.server 8811
```

Buka `http://localhost:8811` di Chrome/Edge, izinkan akses kamera, pilih capture card dari dropdown, lalu mulai streaming.

## Testing di HP (Android)

`localhost` hanya bisa diakses dari laptop yang menjalankan server. Untuk tes di HP:

1. **Deploy ke hosting static** (Vercel/Netlify/GitHub Pages) supaya dapat HTTPS asli dan bisa diakses dari HP — cara paling mudah.
2. Atau akses lewat IP LAN laptop (`http://<IP-laptop>:8811`) dan tambahkan origin tersebut ke `chrome://flags/#unsafely-treat-insecure-origin-as-secure` di Chrome Android.

Setelah dibuka di Chrome Android, gunakan menu "Add to Home Screen" untuk install sebagai PWA standalone.

## Struktur Project

```
hdmi-capture-viewer/
├── index.html      # UI: layar setup + layar viewer fullscreen
├── style.css        # Dark theme, object-fit: contain
├── app.js           # Logic: enumerasi device, stream, fullscreen, wake lock
├── manifest.json     # PWA manifest
├── sw.js            # Service worker (cache-first app shell)
└── icons/
    ├── icon.svg
    └── favicon.ico
```

## Requirement Browser

- Chrome/Edge (desktop & Android) direkomendasikan — dukungan penuh untuk `getUserMedia`, Fullscreen API, Screen Wake Lock API, dan `screen.orientation.lock`.
- Safari/iOS: streaming & fullscreen dasar berjalan, tapi Wake Lock API dan orientation lock tidak didukung.
