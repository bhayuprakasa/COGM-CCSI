# COGM Manufacturing BOM System
## Panduan Deploy di Server Lokal (LAN/Intranet)

Versi: **2.0.1** | Build: 2026-11-24 | Database: **MySQL (XAMPP)**

---

## STRUKTUR FOLDER

```
cogm-server/
├── server.js              ← Entry point server (Node.js + Express)
├── package.json           ← Daftar dependensi
├── config.json            ← Konfigurasi koneksi MySQL ⚠️ sesuaikan ini
├── INSTALL.bat            ← Installer dependencies (Windows, double-click)
├── START.bat              ← Jalankan server Windows (pastikan XAMPP MySQL aktif)
├── BACKUP.bat             ← Backup database manual
├── setup-db.bat           ← Buat database cogm_db di MySQL (jalankan sekali)
├── MIGRATE.bat            ← Migrasi data lama cogm.json ke MySQL
├── start.sh               ← Jalankan server Linux/Mac
├── bom-system.html        ← File frontend utama
├── bom-system-standalone.html ← Versi standalone (tanpa server)
├── db/
│   ├── database.js        ← Koneksi pool MySQL & inisialisasi skema
│   └── auth.js            ← Autentikasi & manajemen session (file-persisted)
├── routes/
│   ├── master.js          ← API master data (items, users, mesin, exrates, dll)
│   ├── bom.js             ← API BOM, Master BOM & COGS
│   └── item_prices.js     ← API harga item & log perubahan harga
├── public/                ← File frontend yang disajikan server
│   ├── index.html         ← (salin dari bom-system.html, otomatis saat INSTALL.bat)
│   └── api-client.js      ← Koneksi frontend ke API
├── data/                  ← Data runtime (auto-created)
│   ├── sessions.json      ← Session aktif (persisted ke file)
│   └── backups/           ← Backup file JSON
└── scripts/
    ├── backup.js          ← Script backup data
    ├── migrate.js         ← Migrasi cogm.json → MySQL
    └── import_excel_duct12f.py ← Import data Excel DUCT 12F
```

---

## PRASYARAT

Sebelum install, pastikan sudah ada:

| Software | Keterangan |
|----------|------------|
| **Node.js LTS** | Download dari https://nodejs.org (versi 20.x LTS) |
| **XAMPP** | Download dari https://apachefriends.org — dibutuhkan untuk MySQL |

> XAMPP harus dijalankan dan **MySQL harus START** setiap kali server COGM dijalankan.

---

## CARA INSTALL (WINDOWS)

### Langkah 1 — Install Node.js
1. Download dari **https://nodejs.org** → pilih versi **LTS**
2. Jalankan installer, klik Next sampai selesai
3. Restart komputer

### Langkah 2 — Install XAMPP
1. Download dari **https://apachefriends.org**
2. Install, lalu buka **XAMPP Control Panel**
3. Klik **START** di baris **MySQL**

### Langkah 3 — Siapkan File
1. Salin seluruh folder `cogm-server` ke komputer server (misal: `C:\cogm-server\`)

### Langkah 4 — Setup Database
1. Masuk ke folder `cogm-server`
2. Double-click **`setup-db.bat`** → membuat database `cogm_db` di MySQL
3. Jika gagal: buka phpMyAdmin (`http://localhost/phpmyadmin`) → klik **New** → buat database `cogm_db` dengan collation `utf8mb4_unicode_ci`

### Langkah 5 — Install Dependencies
1. Double-click **`INSTALL.bat`**
2. Tunggu hingga selesai ("Instalasi selesai!")

### Langkah 6 — Konfigurasi (opsional)
Edit `config.json` jika MySQL bukan konfigurasi XAMPP default:
```json
{
  "host":     "localhost",
  "port":     3306,
  "user":     "root",
  "password": "",
  "database": "cogs_db"
}
```
> XAMPP default: user=`root`, password=kosong.

### Langkah 7 — Jalankan Server
1. Pastikan XAMPP MySQL sudah **START**
2. Double-click **`START.bat`**
3. Server berjalan — tampil alamat IP server di konsol

### Langkah 8 — Akses dari Komputer Lain
1. Buka browser di komputer lain (terhubung WiFi/LAN yang sama)
2. Ketik: `http://192.168.1.xxx:3001` (IP yang tampil di START.bat)
3. Login dengan akun yang tersedia

### Langkah 9 — Migrasi Data Lama (jika ada)
Jika sebelumnya menggunakan versi lama dengan `data/cogm.json`:
1. Pastikan `data/cogm.json` ada
2. Double-click **`MIGRATE.bat`**

---

## CARA INSTALL (LINUX/UBUNTU)

```bash
# 1. Install Node.js
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs

# 2. Install MySQL (atau gunakan MariaDB)
sudo apt-get install -y mysql-server
sudo mysql -u root -e "CREATE DATABASE cogm_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"

# 3. Pindah ke folder
cd /home/user/cogm-server

# 4. Salin frontend
cp bom-system.html public/index.html

# 5. Install dependencies
npm install

# 6. Sesuaikan config.json jika perlu (password MySQL Linux biasanya ada)
# nano config.json

# 7. Jalankan
./start.sh
```

### Jalankan otomatis saat server menyala (Linux):
```bash
# Install PM2
sudo npm install -g pm2

# Jalankan dengan PM2
cd /home/user/cogm-server
pm2 start server.js --name cogm

# Auto-start saat reboot
pm2 startup
pm2 save
```

---

## CARA INSTALL (RASPBERRY PI)

Raspberry Pi: pilihan hemat listrik (~5W) untuk server 24 jam.

```bash
# 1. Flash Raspberry Pi OS ke SD card, nyalakan, hubungkan ke jaringan
ssh pi@raspberrypi.local

# 2. Install Node.js
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs

# 3. Install MariaDB (pengganti MySQL di Raspberry Pi)
sudo apt-get install -y mariadb-server
sudo mysql -u root -e "CREATE DATABASE cogm_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"

# 4. Salin file dari PC ke Raspberry Pi
scp -r cogm-server pi@raspberrypi.local:/home/pi/
scp bom-system.html pi@raspberrypi.local:/home/pi/cogm-server/

# 5. Di Raspberry Pi:
cd /home/pi/cogm-server
npm install
cp bom-system.html public/index.html

# 6. Jalankan permanen
sudo npm install -g pm2
pm2 start server.js --name cogm
pm2 startup systemd
pm2 save
```

---

## AKUN DEFAULT

| Username | Password  | Role         | Akses                                    |
|----------|-----------|--------------|------------------------------------------|
| admin    | admin123  | Administrator| Semua akses + approve + kelola user      |
| editor   | edit123   | Editor       | Input & edit semua master data + BOM     |
| approver | appr123   | Approver     | Approve/reject BOM                       |
| viewer   | view123   | Viewer       | Lihat semua data, tidak bisa edit        |

**⚠️ PENTING: Ganti semua password default sebelum dipakai produksi!**
Masuk sebagai admin → halaman Access Role → Edit user → ganti password.

---

## BACKUP DATABASE

Backup mencakup data di MySQL melalui export JSON ke `data/backups/`.

### Manual (Windows):
Double-click `BACKUP.bat`

### Manual (Linux):
```bash
cd /home/user/cogm-server
node scripts/backup.js
```

### Otomatis setiap hari jam 23:00 (Windows Task Scheduler):
1. Buka Task Scheduler
2. Create Basic Task → Name: "COGM Backup"
3. Trigger: Daily, 23:00
4. Action: Start a program → `C:\cogm-server\BACKUP.bat`

### Otomatis setiap hari (Linux cron):
```bash
crontab -e
# Tambahkan baris:
0 23 * * * cd /home/user/cogm-server && node scripts/backup.js >> /tmp/cogm-backup.log 2>&1
```

File backup tersimpan di: `data/backups/cogm_YYYY-MM-DDTHH-MM-SS.json`
Otomatis hapus backup lebih dari 30 file terlama.

---

## TROUBLESHOOTING

### "Port 3001 sudah dipakai"
```bash
# Windows:
netstat -ano | findstr :3001
taskkill /PID <PID> /F

# Linux:
sudo lsof -i :3001
sudo kill -9 <PID>
```
Atau ganti port: edit `server.js` baris `const PORT = process.env.PORT || 3001;`

### "XAMPP MySQL belum START" / ECONNREFUSED
- Buka XAMPP Control Panel → klik **START** di baris **MySQL**
- Pastikan MySQL menyala sebelum menjalankan `START.bat`

### Database "cogs_db" belum ada / ER_BAD_DB_ERROR
- Jalankan `setup-db.bat`, atau
- Buka phpMyAdmin (`http://localhost/phpmyadmin`) → buat database `cogs_db`

### Username/password MySQL salah / ER_ACCESS_DENIED_ERROR
- Edit `config.json`: XAMPP default user=`root`, password=kosong (`""`)
- Jika MySQL di-set password, isi field `password` di `config.json`

### Tidak bisa akses dari komputer lain
- Pastikan kedua komputer terhubung ke WiFi/LAN yang sama
- Periksa firewall Windows: Control Panel → Windows Defender Firewall
  → Allow an app → Node.js → centang Private

### Lupa password admin
Jalankan di folder `cogm-server` (pastikan XAMPP MySQL aktif):
```bash
node -e "
const mysql = require('mysql2/promise');
const cfg = require('./config.json');
(async () => {
  const conn = await mysql.createConnection(cfg);
  await conn.execute(\"UPDATE users SET password='admin123' WHERE username='admin'\");
  console.log('Password admin direset ke: admin123');
  await conn.end();
})();
"
```

### Session tidak terbaca / login ulang terus
Session disimpan di `data/sessions.json`. Jika file corrupt:
```bash
# Hapus file session (semua user akan logout otomatis)
rm data/sessions.json  # Linux
del data\sessions.json  # Windows
```

---

## KEAMANAN (untuk lingkungan UMKM)

1. **Ganti semua password default** segera setelah install
2. **config.json**: jangan simpan password MySQL di sini jika server bisa diakses publik; gunakan environment variable `DB_PASSWORD`
3. **Firewall**: pastikan port 3001 hanya bisa diakses dari jaringan internal (LAN)
4. **Backup rutin**: aktifkan backup otomatis harian
5. **UPS**: pasang UPS di komputer server agar tidak mati tiba-tiba (MySQL butuh shutdown bersih)
6. **Jangan expose ke internet** tanpa konfigurasi keamanan tambahan (HTTPS, reverse proxy)

---

## SPESIFIKASI MINIMUM SERVER

| Komponen | Minimum      | Rekomendasi     |
|----------|-------------|-----------------|
| RAM      | 1 GB        | 2 GB            |
| Storage  | 2 GB free   | 10 GB (MySQL + backup) |
| OS       | Windows 7+  | Windows 10/11   |
| CPU      | Dual-core   | Any modern CPU  |
| Network  | WiFi/LAN    | Kabel LAN       |
| Software | Node.js LTS + XAMPP | Node.js LTS + XAMPP |

> MySQL membutuhkan lebih banyak RAM dibanding SQLite. Minimum 1 GB RAM direkomendasikan.

---

## API ENDPOINTS (untuk integrasi)

Semua endpoint membutuhkan header: `x-token: <token_dari_login>`

### Auth
| Method | Endpoint            | Deskripsi              |
|--------|---------------------|------------------------|
| POST   | /api/auth/login     | Login, return token    |
| POST   | /api/auth/logout    | Logout, hapus session  |
| GET    | /api/auth/me        | Info user saat ini     |

### Master Data
| Method | Endpoint                  | Deskripsi              |
|--------|--------------------------|------------------------|
| GET    | /api/users                | Daftar user            |
| POST   | /api/users                | Tambah user            |
| PUT    | /api/users/:id            | Update user            |
| DELETE | /api/users/:id            | Hapus user             |
| GET    | /api/items                | Daftar item            |
| GET    | /api/items/fg             | Daftar item FG saja    |
| POST   | /api/items                | Tambah item            |
| PUT    | /api/items/:id            | Update item            |
| DELETE | /api/items/:id            | Hapus item             |
| GET    | /api/item-fg              | Master item FG         |
| POST   | /api/item-fg              | Tambah item FG         |
| PUT    | /api/item-fg/:id          | Update item FG         |
| DELETE | /api/item-fg/:id          | Hapus item FG          |
| GET    | /api/prices               | Daftar purchase price  |
| POST   | /api/prices               | Tambah purchase price  |
| PUT    | /api/prices/:id           | Update purchase price  |
| DELETE | /api/prices/:id           | Hapus purchase price   |
| GET    | /api/item-prices          | Daftar harga per item  |
| GET    | /api/item-prices/:code    | Harga item + history   |
| GET    | /api/item-prices/:code/logs | Log perubahan harga  |
| POST   | /api/item-prices          | Tambah/update harga    |
| PUT    | /api/item-prices/:code    | Update harga item      |
| DELETE | /api/item-prices/:code    | Hapus harga item       |
| GET    | /api/price-logs           | Semua log harga        |
| GET    | /api/exrates              | Daftar exchange rate   |
| POST   | /api/exrates              | Tambah exchange rate   |
| PUT    | /api/exrates/:id          | Update exchange rate   |
| DELETE | /api/exrates/:id          | Hapus exchange rate    |
| GET    | /api/dlfoh                | Daftar DL-FOH          |
| POST   | /api/dlfoh                | Tambah DL-FOH          |
| PUT    | /api/dlfoh/:id            | Update DL-FOH          |
| DELETE | /api/dlfoh/:id            | Hapus DL-FOH           |
| GET    | /api/mesin                | Daftar mesin           |
| POST   | /api/mesin                | Tambah mesin           |
| PUT    | /api/mesin/:id            | Update mesin           |
| DELETE | /api/mesin/:id            | Hapus mesin            |
| GET    | /api/kapasitas            | Daftar kapasitas       |
| POST   | /api/kapasitas            | Tambah kapasitas       |
| PUT    | /api/kapasitas/:id        | Update kapasitas       |
| DELETE | /api/kapasitas/:id        | Hapus kapasitas        |
| GET    | /api/sequences            | Generator sequence ID  |
| GET    | /api/roles-config         | Konfigurasi role       |
| POST   | /api/roles-config         | Tambah konfigurasi role|
| PUT    | /api/roles-config/:role   | Update konfigurasi role|

### BOM & COGS
| Method | Endpoint                      | Deskripsi              |
|--------|-------------------------------|------------------------|
| GET    | /api/masterbom                | Daftar master BOM      |
| POST   | /api/masterbom                | Tambah master BOM      |
| PUT    | /api/masterbom/:id            | Update master BOM      |
| DELETE | /api/masterbom/:id            | Hapus master BOM       |
| GET    | /api/bom                      | Daftar BOM             |
| GET    | /api/bom/history              | History BOM approved   |
| POST   | /api/bom                      | Buat BOM baru          |
| PUT    | /api/bom/:id                  | Update BOM             |
| DELETE | /api/bom/:id                  | Hapus BOM              |
| POST   | /api/bom/:id/submit           | Submit BOM untuk review|
| POST   | /api/bom/:id/approve          | Approve/Reject BOM     |
| POST   | /api/bom/:id/cancel           | Batalkan BOM           |
| POST   | /api/bom/:id/recalculate      | Hitung ulang BOM       |
| GET    | /api/cogs                     | Daftar COGS            |
| POST   | /api/cogs                     | Tambah COGS            |
| PUT    | /api/cogs/:id                 | Update COGS            |
| DELETE | /api/cogs/:id                 | Hapus COGS             |

### Sistem
| Method | Endpoint       | Deskripsi                       |
|--------|----------------|---------------------------------|
| GET    | /api/health    | Status server, versi, jumlah data |
| GET    | /api/template/:type | Template import Excel      |
| GET    | /api/item-prices/export | Export harga ke CSV   |
