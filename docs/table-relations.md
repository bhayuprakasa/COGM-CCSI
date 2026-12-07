# Dokumentasi Tabel & Relasi — COGM-CCSI

> Sistem Manufacturing BOM (Bill of Materials) untuk menghitung COGS (Cost of Goods Sold)
> kabel fiber optik. Dibuat dengan Node.js + MySQL.

---

## Struktur Menu & Tabel

```
SIDEBAR
├── MASTER DATA
│   ├── 💲 Item Price      → item_prices, item_price_logs
│   ├── 💱 Exchange Rate   → exrates, exrate_lines
│   ├── 🏭 DL-FOH          → dlfoh
│   ├── 🧵 Master Item FG  → items, item_fg_machines
│   ├── ⚡ Master Route     → mesin, kapasitas
│   └── 📐 Master BOM      → masterbom, masterbom_groups, masterbom_lines
│
├── DOKUMEN
│   ├── 📋 COGS Calculated → bom, bom_groups, bom_lines, bom_dlfoh,
│   │                         bom_rate_snapshots, bom_routing
│   ├── 📜 COGS Approved   → bom (filter status=approved)
│   └── 📊 COGS Summary    → cogs_summary, cogs_summary_lines
│
└── ADMIN
    └── 🔑 Access Role     → users, roles_config, role_permissions
```

---

## 💲 Menu: Item Price

### Tabel: `item_prices`
Menyimpan harga beli per item material (raw material).

| Kolom | Tipe | Keterangan |
|-------|------|------------|
| id | INT AUTO_INCREMENT | Primary key |
| item_code | VARCHAR(100) | Kode item — UNIQUE, link ke `items.code` |
| item_name | VARCHAR(255) | Nama item (disimpan langsung, tidak JOIN) |
| uom | VARCHAR(50) | Satuan (Meter, Kg, pcs, dll.) |
| currency | VARCHAR(20) | Mata uang: USD, IDR, EUR, dll. |
| price | DECIMAL(20,6) | Harga per satuan |
| hedging | DECIMAL(10,4) | % biaya hedging valuta asing |
| landed | DECIMAL(10,4) | % landed cost (ongkos kirim, bea cukai) |
| material_type | VARCHAR(20) | 'fiber' atau 'other' |
| keterangan | TEXT | Keterangan tambahan |
| loose_tube_qty | INT | Jumlah loose tube (khusus fiber) |
| fiber_per_tube_qty | INT | Fiber per tube (khusus fiber) |
| total_fiber_qty | INT | Total fiber = loose_tube × fiber_per_tube |

### Tabel: `item_price_logs`
Audit trail setiap perubahan harga — history harga naik/turun.

| Kolom | Tipe | Keterangan |
|-------|------|------------|
| id | INT AUTO_INCREMENT | Primary key |
| item_code | VARCHAR(100) | Kode item yang berubah |
| old_price / new_price | DECIMAL(20,6) | Harga lama vs baru |
| old_currency / new_currency | VARCHAR(20) | Mata uang lama vs baru |
| old_hedging / new_hedging | DECIMAL(10,4) | Hedging lama vs baru |
| old_landed / new_landed | DECIMAL(10,4) | Landed lama vs baru |
| changed_by | VARCHAR(100) | User yang mengubah |
| changed_dt | VARCHAR(50) | Tanggal perubahan |
| note | VARCHAR(255) | Catatan alasan perubahan |

**Relasi:**
```
item_prices.item_code ←→ items.code (referensi soft, tidak ada FK)
item_price_logs.item_code → item_prices.item_code
```

---

## 💱 Menu: Exchange Rate

### Tabel: `exrates` (Header)
Daftar mata uang yang didaftarkan.

| Kolom | Tipe | Keterangan |
|-------|------|------------|
| id | VARCHAR(100) | Primary key |
| currency_id | VARCHAR(20) | Kode mata uang — UNIQUE (USD, EUR, JPY, dll.) |
| created_dt / updated_dt | VARCHAR(50) | Audit timestamp |

### Tabel: `exrate_lines` (Detail)
Riwayat kurs per tanggal untuk setiap mata uang.

| Kolom | Tipe | Keterangan |
|-------|------|------------|
| id | INT AUTO_INCREMENT | Primary key |
| exrate_id | VARCHAR(100) | FK → exrates.id |
| tanggal | VARCHAR(50) | Tanggal kurs berlaku |
| rate | DECIMAL(20,6) | Nilai kurs (misal: 1 USD = 15.800 IDR) |
| rate_conversion | DECIMAL(20,6) | Faktor konversi (default=1) |

**Relasi:**
```
exrate_lines.exrate_id → exrates.id (CASCADE DELETE)
```
*Pola Header-Detail: satu currency punya banyak baris kurs sesuai tanggal.*

---

## 🏭 Menu: DL-FOH

### Tabel: `dlfoh`
Master kategori Direct Labor (DL) dan Factory Overhead (FOH).
Tarif per jam untuk tiap mesin/proses.

| Kolom | Tipe | Keterangan |
|-------|------|------------|
| id | VARCHAR(100) | Primary key |
| catid | VARCHAR(100) | Kode kategori — UNIQUE |
| type | VARCHAR(50) | 'DL' atau 'FOH' |
| machine_line | VARCHAR(100) | Lini mesin terkait |
| setup_proses | VARCHAR(50) | Jenis: 'setup' atau 'proses' |
| rate | DECIMAL(20,4) | Tarif default (IDR/jam) |
| rate_process | DECIMAL(20,4) | Tarif saat proses berjalan |
| rate_setup | DECIMAL(20,4) | Tarif saat setup mesin |

**Relasi:**
```
dlfoh.catid ← dipakai di bom_dlfoh.cat (referensi nilai, tidak FK)
dlfoh.machine_line ← cocokkan dengan kapasitas.machine_id
```

---

## 🧵 Menu: Master Item FG

### Tabel: `items`
Master semua item — baik Finished Goods (FG) maupun material/komponen.

| Kolom | Tipe | Keterangan |
|-------|------|------------|
| id | VARCHAR(50) | Primary key |
| code | VARCHAR(100) | Kode item — UNIQUE |
| name | VARCHAR(255) | Nama item |
| uom | VARCHAR(50) | Satuan |
| is_fg | TINYINT(1) | 1 = Finished Good, 0 = material/komponen |
| loose_tube_qty | INT | Jumlah loose tube (FG fiber) |
| fiber_qty | INT | Fiber per tube |
| total_fiber_qty | INT | Total fiber = loose × fiber |

### Tabel: `item_fg_machines`
Urutan lini mesin yang digunakan untuk memproses satu item FG.

| Kolom | Tipe | Keterangan |
|-------|------|------------|
| id | INT AUTO_INCREMENT | Primary key |
| item_code | VARCHAR(100) | Kode item FG |
| machine_line | VARCHAR(100) | Nama lini mesin (SZ, SHEATHING, dll.) |
| sort_order | INT | Urutan proses |

**Relasi:**
```
item_fg_machines.item_code → items.code (is_fg=1)
items.code ← dipakai di masterbom_lines, bom_lines, item_prices (soft ref)
```

---

## ⚡ Menu: Master Route

### Tabel: `mesin`
Master daftar mesin yang dimiliki pabrik.

| Kolom | Tipe | Keterangan |
|-------|------|------------|
| id | VARCHAR(100) | Primary key |
| machine_id | VARCHAR(100) | Kode mesin — UNIQUE |
| machine_name | VARCHAR(255) | Nama mesin |
| machine_line | VARCHAR(100) | Lini mesin (SZ, SHEATHING, dll.) |

### Tabel: `kapasitas`
Master routing: kapasitas mesin per item FG per proses.
Menentukan kecepatan produksi dan jumlah DL yang dibutuhkan.

| Kolom | Tipe | Keterangan |
|-------|------|------------|
| id | VARCHAR(100) | Primary key |
| kapid | VARCHAR(100) | Kode kapasitas — UNIQUE |
| item_code | VARCHAR(100) | Kode item FG |
| item_name | VARCHAR(255) | Nama item FG |
| proses | VARCHAR(255) | Nama proses (SZ Stranding, Sheathing, dll.) |
| machine_id | VARCHAR(100) | Kode mesin yang dipakai |
| machine_name | VARCHAR(255) | Nama mesin |
| tube | INT | Jumlah tube yang diproses |
| fiber | INT | Jumlah fiber yang diproses |
| kecepatan | DECIMAL(15,4) | Kecepatan produksi (meter/jam) |
| dl | INT | Jumlah DL (Direct Labor) yang dibutuhkan |
| efisiensi | DECIMAL(10,4) | Efisiensi mesin (0–100%) |
| notes | TEXT | Catatan tambahan / routing info |

**Relasi:**
```
kapasitas.machine_id → mesin.machine_id (soft ref)
kapasitas.item_code  → items.code (is_fg=1)
kapasitas.kapid ← dipakai di masterbom_groups.kap_id, bom_groups.kap_id
```

---

## 📐 Menu: Master BOM

Master template struktur produk — dipakai sebagai "cetakan" saat membuat BOM baru.

### Tabel: `masterbom` (Header)
| Kolom | Tipe | Keterangan |
|-------|------|------------|
| id | VARCHAR(100) | Primary key |
| bomid | VARCHAR(50) | Nomor Master BOM — UNIQUE |
| product | VARCHAR(255) | Nama produk |
| product_code | VARCHAR(100) | Kode produk FG |
| project | VARCHAR(255) | Nama proyek |
| fiber_cnt | VARCHAR(50) | Jumlah fiber count |
| buffer_qty | VARCHAR(50) | Jumlah buffer tube |
| fiber_qty | VARCHAR(50) | Jumlah fiber per tube |
| no_spec | VARCHAR(255) | Nomor spesifikasi produk |

### Tabel: `masterbom_groups` (Kelompok Proses)
Setiap group = satu lini mesin/proses dalam BOM.

| Kolom | Tipe | Keterangan |
|-------|------|------------|
| id | VARCHAR(100) | Primary key |
| masterbom_id | VARCHAR(100) | FK → masterbom.id |
| machine_line | VARCHAR(100) | Lini mesin |
| machine_id | VARCHAR(100) | Kode mesin |
| kap_id | VARCHAR(100) | Kode routing → kapasitas.kapid |
| speed | DECIMAL(10,4) | Kecepatan (override dari kapasitas) |
| kap_pct | DECIMAL(10,4) | % kapasitas yang terpakai |
| dl_lot | DECIMAL(10,4) | Faktor DL per lot |
| foh_lot | DECIMAL(10,4) | Faktor FOH per lot |
| sort_order | INT | Urutan tampil |

### Tabel: `masterbom_lines` (Baris Material)
Detail material per group proses.

| Kolom | Tipe | Keterangan |
|-------|------|------------|
| id | INT AUTO_INCREMENT | Primary key |
| group_id | VARCHAR(100) | FK → masterbom_groups.id |
| item_code | VARCHAR(100) | Kode material |
| item_name | VARCHAR(255) | Nama material |
| uom | VARCHAR(50) | Satuan |
| qty | DECIMAL(15,4) | Quantity per unit produk |
| scrap | DECIMAL(10,4) | % scrap/waste |
| scrap_fix | DECIMAL(15,4) | Scrap nilai tetap (absolute) |
| factor | DECIMAL(10,4) | Faktor perkalian |
| total_qty | DECIMAL(15,4) | qty × factor × (1 + scrap%) |
| sort_order | INT | Urutan tampil |

**Relasi:**
```
masterbom ──1──< masterbom_groups ──1──< masterbom_lines
masterbom_groups.kap_id → kapasitas.kapid
masterbom.id ← bom.master_bom_id (template referensi)
```

---

## 📋 Menu: COGS Calculated

Dokumen BOM aktual per order/proyek — dihitung berdasarkan Master BOM + harga terkini.

### Tabel: `bom` (Header)
| Kolom | Tipe | Keterangan |
|-------|------|------------|
| id | VARCHAR(100) | Primary key |
| bomid | VARCHAR(50) | Nomor BOM — UNIQUE |
| product | VARCHAR(255) | Nama produk |
| product_code | VARCHAR(100) | Kode produk FG |
| item_code | VARCHAR(100) | Item FG → items.code |
| customer | VARCHAR(255) | Nama customer |
| project | VARCHAR(255) | Nama proyek |
| master_bom_id | VARCHAR(100) | Referensi Master BOM yang digunakan |
| master_route_id | VARCHAR(100) | Routing utama → kapasitas.kapid |
| price_id | VARCHAR(100) | Referensi price list → prices.id |
| usd_rate_snapshot | DECIMAL(20,4) | Kurs USD saat BOM dibuat (snapshot) |
| status | VARCHAR(50) | draft / submitted / approved / rejected |
| submitted_by | VARCHAR(100) | User yang submit |
| approved_by_l1/l2/l3 | VARCHAR(100) | User approver level 1/2/3 |
| approval_date_l1/l2/l3 | VARCHAR(50) | Tanggal approval tiap level |
| approval_note_l1/l2/l3 | TEXT | Catatan approval tiap level |

### Tabel: `bom_groups` (Kelompok Proses)
Sama struktur dengan `masterbom_groups` tapi untuk BOM aktual.

| Kolom | Tipe | Keterangan |
|-------|------|------------|
| id | VARCHAR(100) | Primary key |
| bom_id | VARCHAR(100) | FK → bom.id |
| machine_line | VARCHAR(100) | Lini mesin |
| kap_id | VARCHAR(100) | Kode routing → kapasitas.kapid |
| speed / kap_pct / dl_lot / foh_lot | DECIMAL | Parameter produksi |

### Tabel: `bom_lines` (Baris Material + Harga)
Sama dengan `masterbom_lines` tapi ditambah kolom harga.

| Kolom | Tipe | Keterangan |
|-------|------|------------|
| id | INT AUTO_INCREMENT | Primary key |
| group_id | VARCHAR(100) | FK → bom_groups.id |
| item_code | VARCHAR(100) | Kode material |
| qty / scrap / factor / total_qty | DECIMAL | Kuantitas & faktor |
| currency | VARCHAR(20) | Mata uang harga |
| price | DECIMAL(20,6) | Harga per satuan |
| landed | DECIMAL(10,4) | % landed cost |
| hedging | DECIMAL(10,4) | % hedging |
| exchange_rate | DECIMAL(20,4) | Kurs saat BOM dihitung |
| total_amt | DECIMAL(20,6) | total_qty × price |
| total_idr | DECIMAL(20,4) | total_amt × exchange_rate |

### Tabel: `bom_dlfoh` (Biaya DL-FOH per Group)
Kalkulasi biaya Direct Labor dan Factory Overhead per group proses.

| Kolom | Tipe | Keterangan |
|-------|------|------------|
| id | INT AUTO_INCREMENT | Primary key |
| group_id | VARCHAR(100) | FK → bom_groups.id |
| cat | VARCHAR(100) | Kategori DL/FOH → dlfoh.catid |
| type | VARCHAR(50) | 'DL' atau 'FOH' |
| idx | DECIMAL(15,6) | Index waktu (jam per unit) |
| index_manual | TINYINT | 1 = override manual |
| setup | DECIMAL(10,4) | Waktu setup (jam) |
| factor | DECIMAL(10,4) | Faktor perkalian |
| total_hour | DECIMAL(15,6) | Total jam kerja |
| total_cost | DECIMAL(20,4) | Total biaya IDR |

### Tabel: `bom_rate_snapshots`
Snapshot kurs semua currency saat BOM dibuat — mencegah perubahan kurs mempengaruhi BOM lama.

| Kolom | Tipe | Keterangan |
|-------|------|------------|
| id | INT AUTO_INCREMENT | Primary key |
| bom_id | VARCHAR(100) | FK → bom.id |
| currency | VARCHAR(20) | Kode mata uang |
| rate | DECIMAL(20,6) | Nilai kurs saat di-snapshot |
| snapped_dt | VARCHAR(50) | Waktu snapshot |

### Tabel: `bom_routing`
Snapshot routing DL-FOH flat (denormalized) untuk tampilan summary.

| Kolom | Tipe | Keterangan |
|-------|------|------------|
| id | INT AUTO_INCREMENT | Primary key |
| bom_id | VARCHAR(100) | FK → bom.id |
| cat | VARCHAR(100) | Kode kategori DL/FOH |
| type | VARCHAR(50) | 'DL' atau 'FOH' |
| process_time / setup_time / total_hour / total_cost | DECIMAL | Kalkulasi biaya |

**Relasi:**
```
bom ──1──< bom_groups ──1──< bom_lines
                      ──1──< bom_dlfoh
bom ──1──< bom_rate_snapshots
bom ──1──< bom_routing
bom.master_bom_id → masterbom.id
bom.price_id      → prices.id
bom_groups.kap_id → kapasitas.kapid
bom_lines.item_code → item_prices.item_code (harga diambil saat kalkulasi)
bom_dlfoh.cat → dlfoh.catid
```

---

## 📜 Menu: COGS Approved

Menggunakan tabel yang sama dengan COGS Calculated (`bom`),
hanya difilter berdasarkan `bom.status = 'approved'`.

---

## 📊 Menu: COGS Summary

Rekapitulasi COGS beberapa BOM sekaligus (misal untuk satu proyek besar).

### Tabel: `cogs_summary` (Header)
| Kolom | Tipe | Keterangan |
|-------|------|------------|
| id | VARCHAR(100) | Primary key |
| cogsid | VARCHAR(50) | Nomor COGS Summary — UNIQUE |
| name | VARCHAR(255) | Judul/nama summary |
| date | VARCHAR(50) | Tanggal dokumen |
| note | TEXT | Keterangan |
| total_cogs_idr | DECIMAL(20,4) | Total COGS dalam IDR |
| total_cogs_usd | DECIMAL(20,6) | Total COGS dalam USD |

### Tabel: `cogs_summary_lines` (Detail)
| Kolom | Tipe | Keterangan |
|-------|------|------------|
| id | INT AUTO_INCREMENT | Primary key |
| cogs_id | VARCHAR(100) | FK → cogs_summary.id |
| bom_id | VARCHAR(100) | BOM yang dimasukkan → bom.id |
| bom_number | VARCHAR(50) | Nomor BOM (snapshot) |
| product | VARCHAR(255) | Nama produk (snapshot) |
| est_qty | DECIMAL(15,4) | Estimasi quantity produksi |
| jenis_fiber | VARCHAR(100) | Jenis fiber |
| fiber_usd | DECIMAL(20,6) | Biaya material fiber (USD) |
| rm_others | DECIMAL(20,6) | Biaya material lainnya (USD) |
| usd_rate | DECIMAL(20,4) | Kurs USD yang dipakai |
| total_idr | DECIMAL(20,4) | Total material cost (IDR) |
| dl_idr / fohf_idr / fohv_idr | DECIMAL | Biaya DL, FOH Fixed, FOH Variable |
| cogs_idr / cogs_usd | DECIMAL | Total COGS per line |

**Relasi:**
```
cogs_summary ──1──< cogs_summary_lines
cogs_summary_lines.bom_id → bom.id
```

---

## 🔑 Menu: Access Role

### Tabel: `users`
| Kolom | Tipe | Keterangan |
|-------|------|------------|
| id | VARCHAR(50) | Primary key |
| username | VARCHAR(100) | Username login — UNIQUE |
| password | VARCHAR(255) | Password (plain text, belum hash) |
| nama | VARCHAR(200) | Nama lengkap |
| role | VARCHAR(100) | Role → roles_config.role |
| custom_pages | TEXT | JSON array halaman tambahan yang bisa diakses |

### Tabel: `roles_config`
Konfigurasi role yang tersedia di sistem.

| Kolom | Tipe | Keterangan |
|-------|------|------------|
| role | VARCHAR(100) | Primary key (admin, editor, viewer, dll.) |
| label | VARCHAR(100) | Label tampil (Administrator, Editor, dll.) |
| can_approve | TINYINT(1) | Bisa approve BOM |
| can_edit | TINYINT(1) | Bisa tambah/ubah/hapus data |
| can_delete | TINYINT(1) | Bisa hapus data secara terpisah |
| is_system | TINYINT(1) | 1 = role bawaan, tidak bisa dihapus |
| deleted | TINYINT(1) | Soft delete |

### Tabel: `role_permissions`
Hak akses per role per halaman (granular).

| Kolom | Tipe | Keterangan |
|-------|------|------------|
| id | INT AUTO_INCREMENT | Primary key |
| role | VARCHAR(100) | Nama role |
| page | VARCHAR(100) | Nama halaman (price, bom, cogs, dll.) |
| access_level | TINYINT | 0=none, 1=view, 2=edit, 3=approve |

**Relasi:**
```
users.role → roles_config.role
role_permissions.role → roles_config.role
```

---

## Tabel Sistem (Supporting Tables)

### `sequences`
Counter auto-increment untuk generate nomor dokumen.

| name | Keterangan |
|------|------------|
| item | Counter kode item |
| price | Counter price list |
| kap | Counter kapasitas/routing |
| masterbom | Counter Master BOM |
| bom | Counter BOM |
| cogs | Counter COGS Summary |

### `prices` + `price_lines`
Price list khusus untuk satu BOM (snapshot harga saat order diterima).
- `prices` = header price list
- `price_lines` = detail harga per item dalam price list

---

## Diagram Relasi Ringkas

```
[mesin] ←── [kapasitas] ──→ [items (is_fg)]
                │
                ├──→ [masterbom_groups] ──→ [masterbom] (template)
                │         │
                │         └──→ [masterbom_lines] → [items (material)]
                │
                └──→ [bom_groups] ──→ [bom] ──→ [cogs_summary_lines]
                          │               │                │
                          ├──→ [bom_lines]│         [cogs_summary]
                          │       │       │
                          │   [item_prices]◄── [exrates]
                          │                        │
                          │                   [exrate_lines]
                          │
                          └──→ [bom_dlfoh] ──→ [dlfoh]

[users] ──→ [roles_config] ←── [role_permissions]
```

---

## Alur Kerja (Business Flow)

```
1. Setup Master Data
   items → item_prices → exrates → dlfoh → mesin → kapasitas

2. Buat Template
   masterbom (pakai kapasitas sebagai routing)
   masterbom_groups → masterbom_lines

3. Buat BOM per Order
   bom (dari masterbom sebagai template)
   bom_groups → bom_lines (harga dari item_prices)
              → bom_dlfoh (tarif dari dlfoh)
   Snapshot: bom_rate_snapshots (kurs saat itu)

4. Approval Workflow
   bom.status: draft → submitted → approved/rejected
   (multi-level: l1 → l2 → l3)

5. Rekapitulasi
   cogs_summary → pilih beberapa bom → hitung total COGS
```
