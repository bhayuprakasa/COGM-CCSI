'use strict';
const express = require('express');
const cors    = require('cors');
const path    = require('path');
const fs      = require('fs');
const os      = require('os');

const app  = express();
const PORT = process.env.PORT || 3001;

app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Log semua DELETE request ke console untuk debug
app.use((req, _res, next) => {
  if (req.method === 'DELETE') console.log(`[DELETE] ${req.path} — token: ${(req.headers['x-token']||'').slice(0,8)}...`);
  next();
});

// ── Health — MUST be before static & wildcard ──
app.get('/api/health', async (req, res) => {
  try {
    const { query } = require('./db/database');
    const counts = {};
    for (const t of ['items','mesin','bom','masterbom','users']) {
      try { const [r] = await query(`SELECT COUNT(*) as c FROM ${t}`); counts[t] = r.c; }
      catch(e) { counts[t] = '?'; }
    }
    res.json({ status:'ok', time:new Date().toLocaleString('id-ID'), version:'2.0.1', build: '2026-11-24', db:counts });
  } catch(e) {
    res.json({ status:'error', error:e.message });
  }
});

// ── API Routes ──
app.use('/api', require('./routes/master'));
app.use('/api', require('./routes/bom'));
app.use('/api', require('./routes/item_prices'));
app.use('/api', require('./routes/cogs'));

// ── API 404 fallback — pastikan semua /api/* yang tidak match return JSON, bukan HTML ──
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'API endpoint tidak ditemukan: ' + req.method + ' ' + req.path });
});

// ── API error handler — tangkap runtime error di route dan return JSON ──
// eslint-disable-next-line no-unused-vars
app.use('/api', (err, req, res, _next) => {
  console.error('API Error:', err);
  res.status(500).json({ error: err.message || 'Internal server error' });
});

// ── Static frontend ──
const PUBLIC = path.join(__dirname, 'public');
// index.html selalu fresh — jangan cache di browser supaya fix langsung berlaku
app.get('/', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.sendFile(path.join(PUBLIC, 'index.html'));
});
app.get('/index.html', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.sendFile(path.join(PUBLIC, 'index.html'));
});
app.use(express.static(PUBLIC));

// ── Fallback ──
app.get('*', (req, res) => {
  const idx = path.join(PUBLIC, 'index.html');
  if (fs.existsSync(idx)) res.sendFile(idx);
  else res.status(404).send('Salin bom-system.html ke public/index.html');
});

function getLocalIP() {
  const nets = os.networkInterfaces();
  for (const n of Object.keys(nets))
    for (const net of nets[n])
      if (net.family === 'IPv4' && !net.internal) return net.address;
  return 'localhost';
}

// ── Init DB then start ──
const { initSchema } = require('./db/database');
initSchema().then(() => {
  const server = app.listen(PORT, '0.0.0.0', () => {
    const ip = getLocalIP();
    console.log('\n╔══════════════════════════════════════════╗');
    console.log(  '║   COGS Manufacturing BOM System v2       ║');
    console.log(  '╠══════════════════════════════════════════╣');
    console.log(`║  Local  : http://localhost:${PORT}           ║`);
    console.log(`║  Network: http://${ip}:${PORT}`.padEnd(44)+'║');
    console.log(  '╠══════════════════════════════════════════╣');
    console.log(  '║  Database : MySQL ✅                     ║');
    console.log(  '║  Test     : /api/health                  ║');
    console.log(  '╚══════════════════════════════════════════╝\n');
  });
  server.on('error', e => {
    if (e.code === 'EADDRINUSE') {
      console.error(`\n❌ Port ${PORT} sudah dipakai!`);
      console.error(`   netstat -ano | findstr :${PORT}  →  taskkill /PID <PID> /F\n`);
      process.exit(1);
    }
    throw e;
  });
}).catch(err => {
  console.error('\n❌ Server gagal start!\n');
  console.error('   Error code   :', err.code || '—');
  console.error('   Error message:', err.message);
  console.error('   Error detail :', err.sqlMessage || err.stack?.split('\n')[0] || '—');
  console.error('');
  if (err.code === 'ECONNREFUSED') {
    console.error('   ➡ Pastikan XAMPP MySQL sudah START');
    console.error('   Buka XAMPP Control Panel → klik START di baris MySQL');
  } else if (err.code === 'ER_BAD_DB_ERROR') {
    console.error('   ➡ Database "cogs_db" belum dibuat di phpMyAdmin');
  } else if (err.code === 'ER_ACCESS_DENIED_ERROR') {
    console.error('   ➡ Username/password salah di config.json');
    console.error('   XAMPP default: user=root, password=kosong');
  } else if (err.code === 'ER_DUP_FIELDNAME') {
    console.error('   ➡ Kolom duplikat saat migrasi — ini seharusnya tertangani otomatis');
    console.error('   Coba hapus database cogs_db di phpMyAdmin lalu buat ulang');
  } else {
    console.error('   ➡ Periksa file config.json dan pastikan MySQL berjalan');
  }
  console.error('');
  process.exit(1);
});
