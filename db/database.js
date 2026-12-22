// db/database.js — MySQL/XAMPP via mysql2
'use strict';
const mysql = require('mysql2/promise');
const path  = require('path');
const fs    = require('fs');

const CFG_PATH = path.join(__dirname, '..', 'config.json');
let cfg = { host:'localhost', port:3306, user:'root', password:'', database:'cogs_db' };
if (fs.existsSync(CFG_PATH)) {
  try { Object.assign(cfg, JSON.parse(fs.readFileSync(CFG_PATH,'utf8'))); }
  catch(e) { console.warn('config.json error:', e.message); }
}

// Override lokal per-environment (TIDAK di-commit): config.local.json
// Dipakai untuk kredensial DB berbeda di server live vs dev, sehingga
// 'git pull' tidak pernah bentrok dengan config.json milik repo.
const LOCAL_PATH = path.join(__dirname, '..', 'config.local.json');
if (fs.existsSync(LOCAL_PATH)) {
  try { Object.assign(cfg, JSON.parse(fs.readFileSync(LOCAL_PATH,'utf8'))); }
  catch(e) { console.warn('config.local.json error:', e.message); }
}

let pool = null;

async function getPool() {
  if (!pool) {
    pool = mysql.createPool({
      host: cfg.host, port: cfg.port || 3306,
      user: cfg.user, password: cfg.password || '',
      database: cfg.database,
      waitForConnections: true,
      connectionLimit:    5,
      queueLimit:         0,
      connectTimeout:     30000,
      charset:            'utf8mb4',
    });
    // Test with single connection
    const conn = await pool.getConnection();
    await conn.ping();
    conn.release();
    console.log(`✅ MySQL connected: ${cfg.host}:${cfg.port||3306}/${cfg.database}`);
  }
  return pool;
}

async function query(sql, params = []) {
  const p = await getPool();
  const [rows] = await p.execute(sql, params);
  return rows;
}

// ── Run all schema in ONE dedicated connection ──
async function initSchema() {
  const p    = await getPool();
  const conn = await p.getConnection();
  try {
    console.log('   Creating tables...');

    const tables = [
      `CREATE TABLE IF NOT EXISTS users (
        id VARCHAR(50) PRIMARY KEY, username VARCHAR(100) UNIQUE NOT NULL,
        password VARCHAR(255) NOT NULL, nama VARCHAR(200) NOT NULL,
        role VARCHAR(100) NOT NULL DEFAULT 'viewer', custom_pages TEXT,
        created_dt VARCHAR(50), updated_dt VARCHAR(50)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS items (
        id VARCHAR(50) PRIMARY KEY, code VARCHAR(100) UNIQUE NOT NULL,
        name VARCHAR(255) NOT NULL, uom VARCHAR(50) NOT NULL,
        is_fg TINYINT(1) NOT NULL DEFAULT 0,
        created_by VARCHAR(100), created_dt VARCHAR(50),
        modified_by VARCHAR(100), modified_dt VARCHAR(50)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS item_prices (
        id INT AUTO_INCREMENT PRIMARY KEY,
        item_code VARCHAR(100) NOT NULL,
        item_name VARCHAR(255) DEFAULT '',
        uom VARCHAR(50) DEFAULT '',
        currency VARCHAR(20) DEFAULT 'USD',
        price DECIMAL(20,6) DEFAULT 0,
        hedging DECIMAL(10,4) DEFAULT 0,
        landed DECIMAL(10,4) DEFAULT 0,
        created_by VARCHAR(100), created_dt VARCHAR(50),
        modified_by VARCHAR(100), modified_dt VARCHAR(50),
        UNIQUE KEY uk_item_code (item_code)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS item_price_logs (
        id INT AUTO_INCREMENT PRIMARY KEY,
        item_code VARCHAR(100) NOT NULL,
        old_price DECIMAL(20,6) DEFAULT 0,
        new_price DECIMAL(20,6) DEFAULT 0,
        old_currency VARCHAR(20),
        new_currency VARCHAR(20),
        old_hedging DECIMAL(10,4) DEFAULT 0,
        new_hedging DECIMAL(10,4) DEFAULT 0,
        old_landed DECIMAL(10,4) DEFAULT 0,
        new_landed DECIMAL(10,4) DEFAULT 0,
        changed_by VARCHAR(100),
        changed_dt VARCHAR(50),
        note VARCHAR(255),
        INDEX idx_item_price_logs_code (item_code)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS exrates (
        id VARCHAR(100) PRIMARY KEY, currency_id VARCHAR(20) UNIQUE NOT NULL,
        created_dt VARCHAR(50), updated_dt VARCHAR(50),
        modified_by VARCHAR(100), modified_dt VARCHAR(50)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS exrate_lines (
        id INT AUTO_INCREMENT PRIMARY KEY, exrate_id VARCHAR(100) NOT NULL,
        tanggal VARCHAR(50), rate DECIMAL(20,6) DEFAULT 0,
        rate_conversion DECIMAL(20,6) DEFAULT 1,
        FOREIGN KEY (exrate_id) REFERENCES exrates(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS dlfoh (
        id VARCHAR(100) PRIMARY KEY, catid VARCHAR(100) UNIQUE NOT NULL,
        \`desc\` VARCHAR(255), type VARCHAR(50), rate DECIMAL(20,4) DEFAULT 0,
        rate_process DECIMAL(20,4) DEFAULT 0, rate_setup DECIMAL(20,4) DEFAULT 0,
        created_by VARCHAR(100), created_dt VARCHAR(50),
        modified_by VARCHAR(100), modified_dt VARCHAR(50)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS mesin (
        id VARCHAR(100) PRIMARY KEY, machine_id VARCHAR(100) UNIQUE NOT NULL,
        machine_name VARCHAR(255) NOT NULL, machine_line VARCHAR(100) NOT NULL,
        created_by VARCHAR(100), created_dt VARCHAR(50),
        modified_by VARCHAR(100), modified_dt VARCHAR(50)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS kapasitas (
        id VARCHAR(100) PRIMARY KEY, kapid VARCHAR(100) UNIQUE NOT NULL,
        item_code VARCHAR(100), item_name VARCHAR(255), proses VARCHAR(255),
        machine_id VARCHAR(100), machine_name VARCHAR(255),
        tube INT DEFAULT 0, fiber INT DEFAULT 0,
        kecepatan DECIMAL(15,4) DEFAULT 0, dl INT DEFAULT 0,
        efisiensi DECIMAL(10,4) DEFAULT 0, notes TEXT,
        created_by VARCHAR(100), created_dt VARCHAR(50),
        modified_by VARCHAR(100), modified_dt VARCHAR(50)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS masterbom (
        id VARCHAR(100) PRIMARY KEY, bomid VARCHAR(50) UNIQUE NOT NULL,
        product VARCHAR(255) NOT NULL,
        project VARCHAR(255), fiber_cnt VARCHAR(50),
        buffer_qty VARCHAR(50), fiber_qty VARCHAR(50),
        created_by VARCHAR(100), created_dt VARCHAR(50),
        modified_by VARCHAR(100), modified_dt VARCHAR(50)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS masterbom_groups (
        id VARCHAR(100) PRIMARY KEY, masterbom_id VARCHAR(100) NOT NULL,
        machine_line VARCHAR(100), machine_id VARCHAR(100), kap_id VARCHAR(100),
        speed DECIMAL(10,4) DEFAULT 1, kap_pct DECIMAL(10,4) DEFAULT 100,
        dl_lot DECIMAL(10,4) DEFAULT 1, foh_lot DECIMAL(10,4) DEFAULT 1,
        sort_order INT DEFAULT 0,
        FOREIGN KEY (masterbom_id) REFERENCES masterbom(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS masterbom_lines (
        id INT AUTO_INCREMENT PRIMARY KEY, group_id VARCHAR(100) NOT NULL,
        item_code VARCHAR(100), item_name VARCHAR(255), uom VARCHAR(50),
        qty DECIMAL(15,4) DEFAULT 0, scrap DECIMAL(10,4) DEFAULT 0,
        factor DECIMAL(10,4) DEFAULT 1, total_qty DECIMAL(15,4) DEFAULT 0,
        sort_order INT DEFAULT 0
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS bom (
        id VARCHAR(100) PRIMARY KEY, bomid VARCHAR(50) UNIQUE NOT NULL,
        product VARCHAR(255) NOT NULL, product_code VARCHAR(100),
        customer VARCHAR(255),
        project VARCHAR(255), fiber_cnt VARCHAR(50),
        buffer_qty VARCHAR(50), fiber_qty VARCHAR(50),
        price_id VARCHAR(100), master_bom_id VARCHAR(100),
        usd_rate_snapshot DECIMAL(20,4) DEFAULT 0,
        status VARCHAR(50) DEFAULT 'draft',
        submitted_by VARCHAR(100), submitted_dt VARCHAR(50),
        approved_by VARCHAR(100), approval_date VARCHAR(50), approval_note TEXT,
        approved_by_l1 VARCHAR(100), approval_date_l1 VARCHAR(50), approval_note_l1 TEXT,
        approved_by_l2 VARCHAR(100), approval_date_l2 VARCHAR(50), approval_note_l2 TEXT,
        approved_by_l3 VARCHAR(100), approval_date_l3 VARCHAR(50), approval_note_l3 TEXT,
        created_by VARCHAR(100), created_dt VARCHAR(50),
        modified_by VARCHAR(100), modified_dt VARCHAR(50)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS bom_groups (
        id VARCHAR(100) PRIMARY KEY, bom_id VARCHAR(100) NOT NULL,
        machine_line VARCHAR(100), machine_id VARCHAR(100), kap_id VARCHAR(100),
        speed DECIMAL(10,4) DEFAULT 1, kap_pct DECIMAL(10,4) DEFAULT 100,
        dl_lot DECIMAL(10,4) DEFAULT 1, foh_lot DECIMAL(10,4) DEFAULT 1,
        sort_order INT DEFAULT 0,
        FOREIGN KEY (bom_id) REFERENCES bom(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS bom_lines (
        id INT AUTO_INCREMENT PRIMARY KEY, group_id VARCHAR(100) NOT NULL,
        item_code VARCHAR(100), item_name VARCHAR(255), uom VARCHAR(50),
        qty DECIMAL(15,4) DEFAULT 0, scrap DECIMAL(10,4) DEFAULT 0,
        scrap_fix DECIMAL(15,4) DEFAULT 0,
        factor DECIMAL(10,4) DEFAULT 1, total_qty DECIMAL(15,4) DEFAULT 0,
        currency VARCHAR(20) DEFAULT 'USD', price DECIMAL(20,6) DEFAULT 0,
        landed DECIMAL(10,4) DEFAULT 0, hedging DECIMAL(10,4) DEFAULT 0,
        total_amt DECIMAL(20,6) DEFAULT 0, total_idr DECIMAL(20,4) DEFAULT 0,
        exchange_rate DECIMAL(20,6) DEFAULT 0,
        sort_order INT DEFAULT 0
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS bom_dlfoh (
        id INT AUTO_INCREMENT PRIMARY KEY, group_id VARCHAR(100) NOT NULL,
        cat VARCHAR(100), type VARCHAR(50),
        idx DECIMAL(15,6) DEFAULT 0, index_manual TINYINT DEFAULT 0,
        setup DECIMAL(10,4) DEFAULT 0, factor DECIMAL(10,4) DEFAULT 1,
        total_hour DECIMAL(15,6) DEFAULT 0, total_cost DECIMAL(20,4) DEFAULT 0,
        sort_order INT DEFAULT 0,
        INDEX idx_bom_dlfoh_group (group_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      // Tabel harga pembelian (purchase price list) — header
      `CREATE TABLE IF NOT EXISTS prices (
        id VARCHAR(100) PRIMARY KEY,
        created_by VARCHAR(100), created_dt VARCHAR(50),
        modified_by VARCHAR(100), modified_dt VARCHAR(50)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      // Detail baris harga per item dalam satu price list
      `CREATE TABLE IF NOT EXISTS price_lines (
        id INT AUTO_INCREMENT PRIMARY KEY,
        price_id VARCHAR(100) NOT NULL,
        item_code VARCHAR(100), item_name VARCHAR(255),
        qty DECIMAL(15,4) DEFAULT 0,
        currency VARCHAR(20) DEFAULT 'USD',
        price DECIMAL(20,6) DEFAULT 0,
        hedging DECIMAL(10,4) DEFAULT 0,
        landed DECIMAL(10,4) DEFAULT 0,
        modified_by VARCHAR(100), modified_dt VARCHAR(50),
        FOREIGN KEY (price_id) REFERENCES prices(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS sequences (
        name VARCHAR(50) PRIMARY KEY, value INT DEFAULT 0
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      // Snapshot exchange rate saat BOM dibuat/diupdate — multi-currency support
      `CREATE TABLE IF NOT EXISTS bom_rate_snapshots (
        id INT AUTO_INCREMENT PRIMARY KEY,
        bom_id VARCHAR(100) NOT NULL,
        currency VARCHAR(20) NOT NULL,
        rate DECIMAL(20,6) DEFAULT 0,
        snapped_dt VARCHAR(50),
        UNIQUE KEY uk_bom_currency (bom_id, currency),
        FOREIGN KEY (bom_id) REFERENCES bom(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      // Machine lines per FG item — urutan proses mesin untuk setiap produk FG
      `CREATE TABLE IF NOT EXISTS item_fg_machines (
        id INT AUTO_INCREMENT PRIMARY KEY,
        item_code VARCHAR(100) NOT NULL,
        machine_line VARCHAR(100) NOT NULL DEFAULT '',
        sort_order INT DEFAULT 0,
        INDEX idx_item_fg_machines_code (item_code)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      // Routing DL-FOH di level BOM (snapshot dari kapasitas.notes saat BOM dibuat)
      `CREATE TABLE IF NOT EXISTS bom_routing (
        id INT AUTO_INCREMENT PRIMARY KEY,
        bom_id VARCHAR(100) NOT NULL,
        cat VARCHAR(100) DEFAULT '',
        type VARCHAR(50) DEFAULT '',
        process_time DECIMAL(15,6) DEFAULT 0,
        setup_time DECIMAL(10,4) DEFAULT 0,
        factor DECIMAL(10,4) DEFAULT 1,
        total_hour DECIMAL(15,6) DEFAULT 0,
        total_cost DECIMAL(20,4) DEFAULT 0,
        sort_order INT DEFAULT 0,
        FOREIGN KEY (bom_id) REFERENCES bom(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      // Template kombinasi machine line — mendefinisikan urutan proses per jenis produk
      `CREATE TABLE IF NOT EXISTS machine_line_templates (
        id VARCHAR(100) PRIMARY KEY,
        template_id VARCHAR(50) UNIQUE NOT NULL,
        template_name VARCHAR(255) NOT NULL,
        created_by VARCHAR(100), created_dt VARCHAR(50),
        modified_by VARCHAR(100), modified_dt VARCHAR(50)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      // Baris machine line dalam satu template
      `CREATE TABLE IF NOT EXISTS machine_line_template_lines (
        id INT AUTO_INCREMENT PRIMARY KEY,
        template_id VARCHAR(100) NOT NULL,
        machine_line VARCHAR(100) NOT NULL,
        sort_order INT DEFAULT 0,
        INDEX idx_mlt_lines_tpl (template_id),
        FOREIGN KEY (template_id) REFERENCES machine_line_templates(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      // Lines kapasitas per machine line — pengganti JSON di kolom notes
      `CREATE TABLE IF NOT EXISTS kap_lines (
        id INT AUTO_INCREMENT PRIMARY KEY,
        kap_id VARCHAR(100) NOT NULL,
        machine_line VARCHAR(100) NOT NULL DEFAULT '',
        process_time DECIMAL(15,6) DEFAULT 0,
        setup_time DECIMAL(10,4) DEFAULT 0,
        sort_order INT DEFAULT 0,
        INDEX idx_kap_lines_kap (kap_id),
        FOREIGN KEY (kap_id) REFERENCES kapasitas(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      // Header dokumen COGS Summary
      `CREATE TABLE IF NOT EXISTS cogs_summary (
        id VARCHAR(100) PRIMARY KEY,
        cogsid VARCHAR(50) UNIQUE NOT NULL,
        name VARCHAR(255) NOT NULL,
        date VARCHAR(50),
        note TEXT,
        total_cogs_idr DECIMAL(20,4) DEFAULT 0,
        total_cogs_usd DECIMAL(20,6) DEFAULT 0,
        created_by VARCHAR(100), created_dt VARCHAR(50),
        modified_by VARCHAR(100), modified_dt VARCHAR(50)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      // Baris BOM dalam dokumen COGS Summary
      `CREATE TABLE IF NOT EXISTS cogs_summary_lines (
        id INT AUTO_INCREMENT PRIMARY KEY,
        cogs_id VARCHAR(100) NOT NULL,
        bom_id VARCHAR(100),
        bom_number VARCHAR(50),
        product VARCHAR(255),
        project VARCHAR(255),
        est_qty DECIMAL(15,4) DEFAULT 0,
        jenis_fiber VARCHAR(100),
        fiber_usd DECIMAL(20,6) DEFAULT 0,
        rm_others DECIMAL(20,6) DEFAULT 0,
        usd_rate DECIMAL(20,4) DEFAULT 0,
        total_idr DECIMAL(20,4) DEFAULT 0,
        dl_idr DECIMAL(20,4) DEFAULT 0,
        fohf_idr DECIMAL(20,4) DEFAULT 0,
        fohv_idr DECIMAL(20,4) DEFAULT 0,
        cogs_idr DECIMAL(20,4) DEFAULT 0,
        cogs_usd DECIMAL(20,6) DEFAULT 0,
        note VARCHAR(255),
        sort_order INT DEFAULT 0,
        FOREIGN KEY (cogs_id) REFERENCES cogs_summary(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      // Hak akses per role per form — level 0=none,1=view,2=edit,3=approve
      `CREATE TABLE IF NOT EXISTS role_permissions (
        id INT AUTO_INCREMENT PRIMARY KEY,
        role VARCHAR(100) NOT NULL,
        page VARCHAR(100) NOT NULL,
        access_level TINYINT DEFAULT 1,
        UNIQUE KEY uk_role_page (role, page)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      // Konfigurasi role yang bisa dibuat/dihapus oleh admin
      // is_system=1 berarti role bawaan (tidak bisa dihapus)
      `CREATE TABLE IF NOT EXISTS roles_config (
        role VARCHAR(100) PRIMARY KEY,
        label VARCHAR(100) NOT NULL,
        can_approve TINYINT(1) DEFAULT 0,
        can_edit TINYINT(1) DEFAULT 0,
        is_system TINYINT(1) DEFAULT 0,
        created_dt VARCHAR(50)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    ];

    for (const sql of tables) {
      await conn.execute(sql);
    }

    // ── Migration: safely add missing columns ──
    // Uses INFORMATION_SCHEMA — one query per table, works on all MariaDB/MySQL versions
    console.log('   Running migrations...');
    const toAdd = [
      { table:'bom_lines',       col:'usd_rate',          def:'DECIMAL(20,4) DEFAULT 0' },
      { table:'bom',             col:'usd_rate_snapshot', def:'DECIMAL(20,4) DEFAULT 0' },
      { table:'bom',             col:'product_code',      def:"VARCHAR(100) DEFAULT ''" },
      { table:'items',           col:'is_fg',             def:'TINYINT(1) NOT NULL DEFAULT 0' },
      // Fiber spec columns on items — loose tube count, fibers-per-tube, computed total
      { table:'items',           col:'loose_tube_qty',    def:'INT DEFAULT 0' },
      { table:'items',           col:'fiber_qty',         def:'INT DEFAULT 0' },
      { table:'items',           col:'total_fiber_qty',   def:'INT DEFAULT 0' },
      // item_name & uom now stored directly on item_prices (no more JOIN to items)
      { table:'item_prices',     col:'item_name',         def:"VARCHAR(255) DEFAULT ''" },
      { table:'item_prices',     col:'uom',               def:"VARCHAR(50) DEFAULT ''"  },
      // Fiber spec columns on item_prices — loose tube count, fibers-per-tube, computed total
      { table:'item_prices',     col:'loose_tube_qty',    def:'INT DEFAULT 0' },
      { table:'item_prices',     col:'fiber_per_tube_qty',def:'INT DEFAULT 0' },
      { table:'item_prices',     col:'total_fiber_qty',   def:'INT DEFAULT 0' },
      { table:'masterbom',       col:'product_code',      def:"VARCHAR(100) DEFAULT ''" },
      // item_code di tabel bom — FG item untuk referensi routing
      { table:'bom',             col:'item_code',         def:"VARCHAR(100) DEFAULT ''" },
      // master_route_id di tabel bom — link ke kapasitas.kapid yang dipakai sebagai Master Route
      { table:'bom',             col:'master_route_id',   def:"VARCHAR(100) DEFAULT ''" },
      // Machine Line pada DL-FOH category
      { table:'dlfoh',           col:'machine_line',      def:"VARCHAR(100) DEFAULT ''" },
      // Setup/Proses pada DL-FOH category
      { table:'dlfoh',           col:'setup_proses',      def:"VARCHAR(50) DEFAULT ''" },
      { table:'dlfoh',           col:'rate_process',      def:"DECIMAL(20,4) DEFAULT 0" },
      { table:'dlfoh',           col:'rate_setup',        def:"DECIMAL(20,4) DEFAULT 0" },
      // No Spec di masterbom header
      { table:'masterbom',       col:'no_spec',           def:"VARCHAR(255) DEFAULT ''" },
      // Scrap Fix (nilai tetap) di masterbom_lines dan bom_lines
      { table:'masterbom_lines', col:'scrap_fix',         def:'DECIMAL(15,4) DEFAULT 0' },
      { table:'bom_lines',       col:'scrap_fix',         def:'DECIMAL(15,4) DEFAULT 0' },
      // Keterangan/deskripsi tambahan untuk item price
      { table:'item_prices',     col:'keterangan',        def:"TEXT DEFAULT ''" },
      // Tipe material: 'fiber' untuk bahan serat optik, 'other' untuk material lainnya
      { table:'item_prices',     col:'material_type',     def:"VARCHAR(20) DEFAULT 'other'" },
      // Konversi UOM (opsional, hanya item tertentu): harga di COGS = price / qty_conversion, UOM tampil = uom_conversion
      { table:'item_prices',     col:'qty_conversion',    def:'DECIMAL(20,6) DEFAULT 0' },
      { table:'item_prices',     col:'uom_conversion',    def:"VARCHAR(50) DEFAULT ''" },
      // Soft-delete untuk roles_config — row tetap ada agar INSERT IGNORE di seed tidak re-insert
      { table:'roles_config',    col:'deleted',           def:'TINYINT(1) DEFAULT 0' },
      // Izin hapus data terpisah dari edit — role dengan can_delete=1 bisa delete meski can_edit=0
      { table:'roles_config',    col:'can_delete',        def:'TINYINT(1) DEFAULT 0' },
      // Template ID pada masterbom dan kapasitas — link ke machine_line_templates
      { table:'masterbom',       col:'template_id',       def:"VARCHAR(100) DEFAULT ''" },
      { table:'kapasitas',       col:'template_id',       def:"VARCHAR(100) DEFAULT ''" },
      // Deskripsi bebas untuk masterbom
      { table:'masterbom',       col:'description',       def:"TEXT" },
      // Link Item FG langsung ke master BOM dan master Route
      { table:'items',           col:'master_bom_id',     def:"VARCHAR(100) DEFAULT ''" },
      { table:'items',           col:'master_route_id',   def:"VARCHAR(100) DEFAULT ''" },
      // Link Item FG ke machine line template
      { table:'items',           col:'template_id',       def:"VARCHAR(100) DEFAULT ''" },
      // Audit trail pada exrates: siapa dan kapan terakhir modifikasi
      { table:'exrates',         col:'modified_by',       def:"VARCHAR(100) DEFAULT ''" },
      { table:'exrates',         col:'modified_dt',       def:"VARCHAR(50) DEFAULT ''"  },
    ];

    // ── Drop tabel yang sudah tidak terpakai ──
    const tablesToDrop = ['fg_routes', 'masterbom_dlfoh'];
    for (const tbl of tablesToDrop) {
      const [[{ cnt }]] = await conn.execute(
        `SELECT COUNT(*) AS cnt FROM INFORMATION_SCHEMA.TABLES
         WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?`, [cfg.database, tbl]
      );
      if (cnt > 0) {
        await conn.execute(`DROP TABLE IF EXISTS ${tbl}`);
        console.log(`   - Dropped unused table: ${tbl}`);
      }
    }

    // ── Drop kolom yang sudah tidak terpakai ──
    const colsToDrop = [
      { table: 'masterbom',       col: 'customer'        },
      { table: 'masterbom_lines', col: 'modified_by'     },
      { table: 'masterbom_lines', col: 'modified_dt'     },
      { table: 'bom_lines',       col: 'modified_by'     },
      { table: 'bom_lines',       col: 'modified_dt'     },
      { table: 'price_lines',     col: 'uom'             },
      { table: 'item_prices',     col: 'effective_date'  }, // dihapus: auto-fill now(), tidak dipakai
      { table: 'dlfoh',           col: 'desc'            }, // dihapus: kolom description dihilangkan
    ];
    const [dropCols] = await conn.execute(
      `SELECT TABLE_NAME, COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = ?
         AND TABLE_NAME   IN ('masterbom','masterbom_lines','bom_lines','price_lines','item_prices','dlfoh')
         AND COLUMN_NAME  IN ('customer','modified_by','modified_dt','uom','effective_date','desc')`,
      [cfg.database]
    );
    const dropSet = new Set(dropCols.map(r => `${r.TABLE_NAME.toLowerCase()}.${r.COLUMN_NAME.toLowerCase()}`));
    for (const { table, col } of colsToDrop) {
      if (dropSet.has(`${table}.${col}`)) {
        // Backtick untuk kolom reserved word seperti `desc`
        await conn.execute(`ALTER TABLE ${table} DROP COLUMN \`${col}\``);
        console.log(`   - Dropped unused column: ${table}.${col}`);
      }
    }

    // Batch check all columns at once — include all tables and columns being migrated
    const [existing] = await conn.execute(
      `SELECT TABLE_NAME, COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = ?
         AND TABLE_NAME IN ('masterbom_lines','bom_lines','bom','items','item_prices','masterbom','dlfoh','kapasitas','roles_config','exrates')
         AND COLUMN_NAME IN ('modified_by','modified_dt','usd_rate_snapshot','is_fg','loose_tube_qty','fiber_qty','fiber_per_tube_qty','total_fiber_qty','item_name','uom','product_code','item_code','machine_line','usd_rate','no_spec','scrap_fix','master_route_id','setup_proses','setup','rate_process','rate_setup','keterangan','material_type','deleted','can_delete','template_id','master_bom_id','description','qty_conversion','uom_conversion')`, // qty_conversion & uom_conversion WAJIB ada di sini, kalau tidak kolom yang sudah ada dianggap belum ada → ER_DUP_FIELDNAME
      [cfg.database]
    );
    const existSet = new Set(existing.map(r => `${r.TABLE_NAME.toLowerCase()}.${r.COLUMN_NAME.toLowerCase()}`));


    for (const {table, col, def} of toAdd) {
      if (!existSet.has(table.toLowerCase() + '.' + col.toLowerCase())) {
        await conn.execute(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
        console.log(`   + Added ${table}.${col}`);
      }
    }

    // ── Rename bom_lines.usd_rate → exchange_rate (rate per-line, bukan hanya USD) ──
    // Cek apakah kolom lama masih ada dan kolom baru belum ada
    const [[{ hasOld }]] = await conn.execute(
      `SELECT COUNT(*) AS hasOld FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'bom_lines' AND COLUMN_NAME = 'usd_rate'`,
      [cfg.database]
    );
    const [[{ hasNew }]] = await conn.execute(
      `SELECT COUNT(*) AS hasNew FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'bom_lines' AND COLUMN_NAME = 'exchange_rate'`,
      [cfg.database]
    );
    if (hasOld && !hasNew) {
      await conn.execute(`ALTER TABLE bom_lines CHANGE COLUMN usd_rate exchange_rate DECIMAL(20,4) DEFAULT 0`);
      console.log('   + Renamed bom_lines.usd_rate → exchange_rate');
    } else if (!hasNew) {
      await conn.execute(`ALTER TABLE bom_lines ADD COLUMN exchange_rate DECIMAL(20,4) DEFAULT 0`);
      console.log('   + Added bom_lines.exchange_rate');
    }

    // ── Data migration: isi rate_process & rate_setup dari rate lama jika masih 0 ──
    await conn.execute(
      `UPDATE dlfoh SET rate_process = rate WHERE (rate_process IS NULL OR rate_process = 0) AND rate > 0`
    );
    await conn.execute(
      `UPDATE dlfoh SET rate_setup = rate WHERE (rate_setup IS NULL OR rate_setup = 0) AND rate > 0`
    );
    console.log('   ✅ DL-FOH rate_process & rate_setup migrated from rate');

    // ── Migration: tambahkan index yang hilang jika belum ada ──
    // InnoDB tidak buat index otomatis untuk kolom non-FK — cek INFORMATION_SCHEMA dulu
    const indexesToAdd = [
      { table: 'masterbom_lines',  index: 'idx_masterbom_lines_group',  col: 'group_id' },
      { table: 'bom_lines',        index: 'idx_bom_lines_group',        col: 'group_id' },
      { table: 'bom_dlfoh',        index: 'idx_bom_dlfoh_group',        col: 'group_id' },
      { table: 'item_price_logs',  index: 'idx_item_price_logs_code',   col: 'item_code' },
      // Index untuk kolom lookup di tabel bom — dipakai saat filter BOM by master BOM/route
      { table: 'bom',              index: 'idx_bom_master_bom_id',      col: 'master_bom_id' },
      { table: 'bom',              index: 'idx_bom_master_route_id',    col: 'master_route_id' },
    ];
    const [existingIndexes] = await conn.execute(
      `SELECT TABLE_NAME, INDEX_NAME FROM INFORMATION_SCHEMA.STATISTICS
       WHERE TABLE_SCHEMA = ? AND INDEX_NAME IN (${indexesToAdd.map(() => '?').join(',')})`,
      [cfg.database, ...indexesToAdd.map(i => i.index)]
    );
    const existingIdxSet = new Set(existingIndexes.map(r => `${r.TABLE_NAME}.${r.INDEX_NAME}`));
    for (const { table, index, col } of indexesToAdd) {
      if (!existingIdxSet.has(`${table}.${index}`)) {
        await conn.execute(`ALTER TABLE ${table} ADD INDEX ${index} (${col})`);
        console.log(`   + Added index ${table}.${index}`);
      }
    }

    // ── Seed roles_config dengan role bawaan sistem ──
    const systemRoles = [
      ['admin',            'Administrator',          0, 1, 1],
      ['editor',           'Editor',                 0, 1, 1],
      ['finance_director', 'Finance Director',       1, 0, 1],
      ['sales_director',   'Sales & Mktg Director',  1, 0, 1],
      ['vp_director',      'VP Director',            1, 0, 1],
      ['approver',         'Approver (Legacy)',       1, 0, 1],
      ['viewer',           'Viewer',                 0, 0, 1],
    ];
    for (const [role, label, can_approve, can_edit, is_system] of systemRoles) {
      await conn.execute(
        `INSERT IGNORE INTO roles_config (role, label, can_approve, can_edit, is_system, created_dt)
         VALUES (?,?,?,?,?,?)`,
        [role, label, can_approve, can_edit, is_system, new Date().toLocaleString('id-ID',{hour12:false})]
      );
    }
    console.log('   ✅ Roles config seeded');

    // ── Migration: kapasitas.notes (JSON) → kap_lines table ──
    // Jalankan sekali: hanya row yang belum punya kap_lines dan punya JSON di notes
    const [kapRows] = await conn.execute(
      `SELECT k.id, k.notes FROM kapasitas k
       LEFT JOIN kap_lines kl ON kl.kap_id = k.id
       WHERE kl.id IS NULL AND k.notes IS NOT NULL AND k.notes != '' AND k.notes != '[]'`
    );
    for (const row of kapRows) {
      let lines = [];
      try { lines = JSON.parse(row.notes); } catch { continue; }
      if (!Array.isArray(lines) || lines.length === 0) continue;
      for (let i = 0; i < lines.length; i++) {
        const l = lines[i];
        await conn.execute(
          `INSERT INTO kap_lines (kap_id, machine_line, process_time, setup_time, sort_order)
           VALUES (?, ?, ?, ?, ?)`,
          [row.id, l.machine_line || '', l.process_time || 0, l.setup_time || 0, i]
        );
      }
      console.log(`   ✅ Migrated kap_lines for kapasitas.id=${row.id}`);
    }

    // ── Seed sequences ──
    for (const name of ['item','price','kap','masterbom','bom','cogs','template']) {
      await conn.execute(`INSERT IGNORE INTO sequences (name,value) VALUES (?,0)`, [name]);
    }

    // ── Seed default users ──
    const [[{c}]] = await conn.execute(`SELECT COUNT(*) as c FROM users`);
    if (c === 0) {
      const now = () => new Date().toLocaleString('id-ID',{hour12:false}).replace(',','');
      for (const [id,u,pass,nama,role] of [
        ['u1','admin',   'admin123', 'Administrator',        'admin'],
        ['u2','editor',  'edit123',  'Editor User',          'editor'],
        ['u3','viewer',  'view123',  'Viewer User',          'viewer'],
        ['u4','finance', 'fin123',   'Finance Director',     'finance_director'],
        ['u5','sales',   'sales123', 'Sales & Mktg Director','sales_director'],
        ['u6','vp',      'vp123',    'VP Director',          'vp_director'],
      ]) {
        await conn.execute(
          `INSERT IGNORE INTO users (id,username,password,nama,role,custom_pages,created_dt,updated_dt)
           VALUES (?,?,?,?,?,'[]',?,?)`,
          [id,u,pass,nama,role,now(),now()]
        );
      }
      console.log('   ✅ Default users seeded');
    }

    console.log('✅ MySQL schema ready');
  } finally {
    conn.release();
  }
}

// Atomic sequence increment — transaksi mencegah race condition saat dua request bersamaan
async function nextSeq(name) {
  const p    = await getPool();
  const conn = await p.getConnection();
  try {
    await conn.beginTransaction();
    await conn.execute(`UPDATE sequences SET value = value + 1 WHERE name = ?`, [name]);
    const [[row]] = await conn.execute(`SELECT value FROM sequences WHERE name = ?`, [name]);
    await conn.commit();
    return row?.value || 1;
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

module.exports = { query, getPool, initSchema, nextSeq };
