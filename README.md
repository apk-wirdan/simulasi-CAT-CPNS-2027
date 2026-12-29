# Simulasi CAT CPNS 2027

Aplikasi simulasi tes SKD CPNS (TWK, TIU, TKP): 1.050 soal, penilaian otomatis, monitoring langsung,
peringkat, pendaftaran berbayar, akun uji coba, dan token pengawas.

> **Repositori ini harus tetap PRIVATE.** `data/bank-soal.xlsx` memuat kunci jawaban, dan
> `data/data-awal.json` memuat nama peserta lama.

| Bagian | Layanan |
|---|---|
| Kode & deploy otomatis | GitHub + GitHub Actions |
| Bank soal, nilai, pendaftar, token | Supabase (PostgreSQL) |
| Server (pengacakan, penilaian, admin) | Supabase Edge Function `api` |
| Login peserta, tamu, dan admin | Firebase Authentication |
| Gambar soal & bukti bayar | Firebase Storage |
| Alamat web | Firebase Hosting |

Browser tidak pernah membaca database langsung. Semua permintaan lewat server, yang memeriksa token login
Firebase. Kunci jawaban dan pembahasan hanya dikirim ke Admin.

## Pemasangan pertama

### 1. Firebase ([console.firebase.google.com](https://console.firebase.google.com))
1. Buat proyek, lalu tambahkan aplikasi **Web**. Catat `apiKey`, `projectId`, `storageBucket`, `appId`.
2. **Authentication → Sign-in method**: aktifkan **Email/Password** dan **Anonymous**.
3. **Authentication → Users → Add user**: buat akun Admin (email + password kuat).
4. **Storage → Get started**. Membuat bucket memerlukan paket **Blaze** (perlu kartu pembayaran; ada kuota gratis).
   Pasang *budget alert* di Google Cloud Billing.
5. **Project settings → Service accounts → Generate new private key**: unduh file JSON.
6. Di Google Cloud Console → **IAM**, beri akun layanan tersebut peran **Firebase Admin**
   dan **Service Usage Consumer** agar bisa men-deploy Hosting dan Storage Rules.

### 2. Supabase ([supabase.com/dashboard](https://supabase.com/dashboard))
1. Buat proyek (region Singapore paling dekat). Simpan password database-nya.
2. Catat *Project ref* (Settings → General) dan *Secret key* `sb_secret_...` (Settings → API Keys).
3. Buat *Access token* di Account → Access Tokens.

### 3. GitHub: Settings → Secrets and variables → Actions

**Secrets** (rahasia):

| Nama | Isi |
|---|---|
| `SUPABASE_ACCESS_TOKEN` | Access token Supabase |
| `SUPABASE_DB_PASSWORD` | Password database |
| `SUPABASE_SECRET_KEY` | Secret key `sb_secret_...` |
| `FIREBASE_SERVICE_ACCOUNT` | Seluruh isi file JSON akun layanan |

**Variables** (tidak rahasia): `SUPABASE_PROJECT_REF`, `FIREBASE_PROJECT_ID`, `FIREBASE_API_KEY`,
`FIREBASE_STORAGE_BUCKET`, `FIREBASE_APP_ID`.

### 4. Jalankan (tab Actions)
1. **Deploy** → Run workflow. Membuat tabel, server, dan web.
2. **Kelola** → `impor-soal`. Mengisi soal, gambar, akun uji coba, token, dan riwayat nilai lama.
3. **Kelola** → `jadikan-admin` dengan email Admin dari langkah 1.3.

Web aktif di `https://<projectId>.web.app`. Setelah itu setiap perubahan di `main` di-deploy otomatis.

## Pemakaian

- **Mengubah soal:** edit `data/bank-soal.xlsx`, unggah ke GitHub di lokasi yang sama; impor berjalan sendiri.
  Data diperiksa dulu dan impor batal bila ada kesalahan. Excel adalah sumber utama: soal yang dihapus dari Excel
  dinonaktifkan, dan perubahan langsung di Supabase akan tertimpa impor berikutnya.
- **Gambar soal:** sel boleh berisi kode SVG, URL https, atau nama file di `data/gambar/`.
- **Masuk Admin:** tombol Login Admin, klik logo 3×, atau `/?page=admin`.
- **Log aktivitas:** tab *Log Aktivitas* di Panel Admin mencatat pendaftaran, mulai ujian, selesai ujian, dan
  percobaan masuk/daftar yang ditolak server. Tombol *Bersihkan Log* menghapusnya tanpa menyentuh nilai atau data peserta.
- **Peserta lupa password:** hapus penggunanya di Firebase Authentication, tolak pendaftaran lamanya di Panel Admin,
  lalu minta peserta mendaftar ulang.

## Menjalankan di komputer sendiri

Salin `.env.example` menjadi `.env.local`, isi nilainya, lalu `npm install` dan `npm run dev`.
Periksa Excel tanpa mengunggah: `npm run import-soal -- --cek`.
