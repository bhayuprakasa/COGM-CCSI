// routes/master.js
'use strict';
const express = require('express');
const router  = express.Router();
const { query, nextSeq } = require('../db/database');
const { requireAuth, requireEdit, requireDelete, login, logout } = require('../db/auth');

const now = () => new Date().toLocaleString('id-ID',{hour12:false}).replace(',','');
const who = r => r.user?.nama || 'System';

// ── AUTH ──
router.post('/auth/login', async (req,res) => {
  try {
    const {username,password} = req.body;
    const token = await login(username, password);
    if (!token) return res.status(401).json({error:'Username atau password salah.'});
    const [user] = await query(`SELECT id,username,nama,role,custom_pages FROM users WHERE username=?`,[username]);
    res.json({token, user});
  } catch(e) {
    // Pesan error yang lebih ramah untuk koneksi DB yang gagal
    const isDBErr = e.message && (e.message.includes('ECONNREFUSED') || e.message.includes('connect'));
    res.status(500).json({ error: isDBErr ? 'Server database tidak dapat dihubungi. Pastikan MySQL sudah berjalan.' : e.message });
  }
});

router.post('/auth/logout', requireAuth, (req,res) => {
  logout(req.headers['x-token']); res.json({ok:true});
});

router.get('/auth/me', requireAuth, (req,res) => {
  const {id,username,nama,role,custom_pages} = req.user;
  res.json({id,username,nama,role,custom_pages});
});

// ── USERS ──
router.get('/users', requireAuth, async (req,res) => {
  try { res.json(await query(`SELECT id,username,nama,role,custom_pages FROM users ORDER BY id`)); }
  catch(e) { res.status(500).json({error:e.message}); }
});

router.post('/users', requireEdit, async (req,res) => {
  try {
    const {username,nama,password,role,custom_pages} = req.body;
    if(!username||!nama||!password) return res.status(400).json({error:'Username, nama, password wajib.'});
    const id='u'+Date.now();
    await query(`INSERT INTO users (id,username,password,nama,role,custom_pages,created_dt,updated_dt) VALUES (?,?,?,?,?,?,?,?)`,
      [id,username,password,nama,role||'viewer',JSON.stringify(custom_pages||[]),now(),now()]);
    res.json({id,username,nama,role});
  } catch(e) { res.status(500).json({error:e.message}); }
});

router.put('/users/:id', requireEdit, async (req,res) => {
  try {
    const {nama,password,role,custom_pages} = req.body;
    if(password) {
      await query(`UPDATE users SET nama=?,password=?,role=?,custom_pages=?,updated_dt=? WHERE id=?`,
        [nama,password,role,JSON.stringify(custom_pages||[]),now(),req.params.id]);
    } else {
      await query(`UPDATE users SET nama=?,role=?,custom_pages=?,updated_dt=? WHERE id=?`,
        [nama,role,JSON.stringify(custom_pages||[]),now(),req.params.id]);
    }
    res.json({ok:true});
  } catch(e) { res.status(500).json({error:e.message}); }
});

router.delete('/users/:id', requireEdit, async (req,res) => {
  try {
    const r = await query(`DELETE FROM users WHERE id=?`,[req.params.id]);
    if(r.affectedRows===0) return res.status(404).json({error:'User tidak ditemukan: '+req.params.id});
    res.json({ok:true});
  } catch(e) { res.status(500).json({error:e.message}); }
});

// ── ITEMS ──

// Cek apakah item sudah digunakan di transaksi manapun
async function isItemUsed(code) {
  const checks = await Promise.all([
    query(`SELECT 1 FROM masterbom_lines WHERE item_code=? LIMIT 1`, [code]),
    query(`SELECT 1 FROM bom_lines       WHERE item_code=? LIMIT 1`, [code]),
    query(`SELECT 1 FROM item_prices     WHERE item_code=? LIMIT 1`, [code]),
    query(`SELECT 1 FROM kapasitas       WHERE item_code=? LIMIT 1`, [code]),
    query(`SELECT 1 FROM price_lines     WHERE item_code=? LIMIT 1`, [code]),
  ]);
  return checks.some(r => r.length > 0);
}

// Endpoint khusus untuk dropdown Master BOM — hanya FG (is_fg=1)
router.get('/items/fg', requireAuth, async (req,res) => {
  try {
    const items = await query(`SELECT id,code,name,uom,loose_tube_qty,fiber_qty,total_fiber_qty FROM items WHERE is_fg=1 ORDER BY code`);
    res.json(items);
  }
  catch(e) { res.status(500).json({error:e.message}); }
});

router.get('/items', requireAuth, async (req,res) => {
  try {
    // Sertakan flag in_use: 1 jika item sudah dipakai di transaksi apapun
    const items = await query(`
      SELECT i.*,
        CASE WHEN
          EXISTS(SELECT 1 FROM masterbom_lines WHERE item_code = i.code) OR
          EXISTS(SELECT 1 FROM bom_lines       WHERE item_code = i.code) OR
          EXISTS(SELECT 1 FROM item_prices     WHERE item_code = i.code) OR
          EXISTS(SELECT 1 FROM kapasitas       WHERE item_code = i.code) OR
          EXISTS(SELECT 1 FROM price_lines     WHERE item_code = i.code)
        THEN 1 ELSE 0 END AS in_use
      FROM items i ORDER BY i.code`);
    res.json(items);
  }
  catch(e) { res.status(500).json({error:e.message}); }
});

router.post('/items', requireEdit, async (req,res) => {
  try {
    const {code,name,uom,is_fg,loose_tube_qty,fiber_qty} = req.body;
    if(!code||!name||!uom) return res.status(400).json({error:'Code, name, UOM wajib.'});
    const exists = await query(`SELECT id FROM items WHERE code=?`,[code]);
    if(exists.length) return res.status(400).json({error:'Item Code sudah ada.'});
    const seq = await nextSeq('item');
    const id = 'ITM-'+String(seq).padStart(4,'0');
    const fgVal = is_fg ? 1 : 0; // 1=Finish Good, 0=Raw Material/komponen
    const ltQty  = parseInt(loose_tube_qty) || 0;
    const fQty   = parseInt(fiber_qty)      || 0;
    const totFib = ltQty * fQty; // total_fiber_qty = loose_tube_qty × fiber_qty
    await query(`INSERT INTO items (id,code,name,uom,is_fg,loose_tube_qty,fiber_qty,total_fiber_qty,created_by,created_dt,modified_by,modified_dt) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [id,code,name,uom,fgVal,ltQty,fQty,totFib,who(req),now(),who(req),now()]);
    res.json({id,code,name,uom,is_fg:fgVal,loose_tube_qty:ltQty,fiber_qty:fQty,total_fiber_qty:totFib});
  } catch(e) { res.status(500).json({error:e.message}); }
});

router.put('/items/:id', requireEdit, async (req,res) => {
  try {
    // Ambil code item untuk dicek penggunaannya
    const [item] = await query(`SELECT code FROM items WHERE id=?`, [req.params.id]);
    if (!item) return res.status(404).json({error:'Item tidak ditemukan: '+req.params.id});

    // Tolak jika item sudah pernah dipakai di transaksi
    if (await isItemUsed(item.code))
      return res.status(400).json({error:'Item sudah digunakan dalam transaksi, data tidak dapat diubah.'});

    const {name,uom,is_fg,loose_tube_qty,fiber_qty} = req.body;
    const fgVal  = is_fg ? 1 : 0;
    const ltQty  = parseInt(loose_tube_qty) || 0;
    const fQty   = parseInt(fiber_qty)      || 0;
    const totFib = ltQty * fQty; // auto-compute total_fiber_qty
    await query(`UPDATE items SET name=?,uom=?,is_fg=?,loose_tube_qty=?,fiber_qty=?,total_fiber_qty=?,modified_by=?,modified_dt=? WHERE id=?`,
      [name,uom,fgVal,ltQty,fQty,totFib,who(req),now(),req.params.id]);
    res.json({ok:true});
  } catch(e) { res.status(500).json({error:e.message}); }
});

router.delete('/items/:id', requireEdit, async (req,res) => {
  try {
    // Ambil code item untuk dicek penggunaannya
    const [item] = await query(`SELECT code FROM items WHERE id=?`, [req.params.id]);
    if (!item) return res.status(404).json({error:'Item tidak ditemukan: '+req.params.id});

    // Tolak jika item sudah pernah dipakai di transaksi
    if (await isItemUsed(item.code))
      return res.status(400).json({error:'Item sudah digunakan dalam transaksi, tidak dapat dihapus.'});

    const r = await query(`DELETE FROM items WHERE id=?`,[req.params.id]);
    if(r.affectedRows===0) return res.status(404).json({error:'Item tidak ditemukan: '+req.params.id});
    res.json({ok:true});
  } catch(e) { res.status(500).json({error:e.message}); }
});

// ── EXCHANGE RATES ──
router.get('/exrates', requireAuth, async (req,res) => {
  try {
    const exrates = await query(`SELECT * FROM exrates ORDER BY currency_id`);
    const lines   = await query(`SELECT * FROM exrate_lines ORDER BY exrate_id,tanggal DESC`);
    res.json(exrates.map(e=>({...e, lines:lines.filter(l=>l.exrate_id===e.id)})));
  } catch(e) { res.status(500).json({error:e.message}); }
});

router.post('/exrates', requireEdit, async (req,res) => {
  try {
    const {currency_id,lines} = req.body;
    if(!currency_id) return res.status(400).json({error:'Currency ID wajib.'});
    const id='EXR-'+currency_id;
    const ex=await query(`SELECT id FROM exrates WHERE id=?`,[id]);
    if(ex.length) return res.status(400).json({error:'Currency ID sudah ada.'});
    await query(`INSERT INTO exrates (id,currency_id,created_dt,updated_dt,modified_by,modified_dt) VALUES (?,?,?,?,?,?)`,[id,currency_id,now(),now(),who(req),now()]);
    await insertExrateLines(id, lines||[]);
    res.json({id,currency_id});
  } catch(e) { res.status(500).json({error:e.message}); }
});

router.put('/exrates/:id', requireEdit, async (req,res) => {
  try {
    await query(`UPDATE exrates SET updated_dt=?,modified_by=?,modified_dt=? WHERE id=?`,[now(),who(req),now(),req.params.id]);
    const existing = await query(`SELECT tanggal FROM exrate_lines WHERE exrate_id=?`,[req.params.id]);
    const existingDates = new Set(existing.map(r=>r.tanggal));
    let added = 0, updated = 0;
    for (const l of (req.body.lines||[])) {
      const tanggal = l.tanggal||'';
      const rate = l.rate||0;
      const conv = l.rate_conversion||0;
      if (existingDates.has(tanggal)) {
        // UPDATE baris yang sudah ada berdasarkan tanggal
        await query(`UPDATE exrate_lines SET rate=?,rate_conversion=? WHERE exrate_id=? AND tanggal=?`,
          [rate, conv, req.params.id, tanggal]);
        updated++;
      } else {
        // INSERT baris baru
        await query(`INSERT INTO exrate_lines (exrate_id,tanggal,rate,rate_conversion) VALUES (?,?,?,?)`,
          [req.params.id, tanggal, rate, conv]);
        added++;
      }
    }
    res.json({ok:true, added, updated});
  } catch(e) { res.status(500).json({error:e.message}); }
});

router.delete('/exrates/:id', requireEdit, async (req,res) => {
  try {
    // Tolak jika currency dari exrate ini sudah pernah di-snapshot di BOM
    const [ex] = await query(`SELECT currency_id FROM exrates WHERE id=?`, [req.params.id]);
    if (ex) {
      const [used] = await query(`SELECT 1 FROM bom_rate_snapshots WHERE currency=? LIMIT 1`, [ex.currency_id]);
      if (used) return res.status(400).json({error:'Exchange rate sudah digunakan dalam BOM, tidak dapat dihapus.'});
    }

    const r = await query(`DELETE FROM exrates WHERE id=?`,[req.params.id]);
    if(r.affectedRows===0) return res.status(404).json({error:'Exrate tidak ditemukan: '+req.params.id});
    res.json({ok:true});
  } catch(e) { res.status(500).json({error:e.message}); }
});

async function insertExrateLines(exrateId, lines) {
  if (!lines.length) return;
  // Bulk INSERT semua baris sekaligus — 1 query, bukan N query
  const vals   = lines.map(() => '(?,?,?,?)').join(',');
  const params = lines.flatMap(l => [exrateId, l.tanggal||'', l.rate||0, l.rate_conversion||1]);
  await query(`INSERT INTO exrate_lines (exrate_id,tanggal,rate,rate_conversion) VALUES ${vals}`, params);
}

// ── DL-FOH ──
router.get('/dlfoh', requireAuth, async (req,res) => {
  try { res.json(await query(`SELECT * FROM dlfoh ORDER BY catid`)); }
  catch(e) { res.status(500).json({error:e.message}); }
});

router.post('/dlfoh', requireEdit, async (req,res) => {
  try {
    const {catid,type,rate,rate_process,rate_setup,machine_line} = req.body;
    // Normalize setup_proses ke Title Case agar konsisten dengan filter frontend
    const _rawSp=(req.body.setup_proses||'').trim();
    const setup_proses=_rawSp.toLowerCase()==='proses'?'Proses':_rawSp.toLowerCase()==='setup'?'Setup':_rawSp;
    if(!catid) return res.status(400).json({error:'Category ID wajib.'});
    const ex=await query(`SELECT id FROM dlfoh WHERE catid=?`,[catid]);
    if(ex.length) return res.status(400).json({error:'Category ID sudah ada.'});
    const id='DLFOH-'+catid;
    await query(`INSERT INTO dlfoh (id,catid,type,rate,rate_process,rate_setup,machine_line,setup_proses,created_by,created_dt,modified_by,modified_dt) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [id,catid,type||'',rate||0,rate_process||0,rate_setup||0,machine_line||'',setup_proses,who(req),now(),who(req),now()]);
    res.json({id,catid});
  } catch(e) { res.status(500).json({error:e.message}); }
});

router.put('/dlfoh/:id', requireEdit, async (req,res) => {
  try {
    const b = req.body;
    const sets = [], vals = [];
    // Hanya update field yang benar-benar dikirim — hindari overwrite dengan '' jika tidak ada di payload
    if(b.type         !== undefined){ sets.push('type=?');         vals.push(b.type||''); }
    if(b.rate         !== undefined){ sets.push('rate=?');         vals.push(b.rate||0); }
    if(b.rate_process !== undefined){ sets.push('rate_process=?'); vals.push(b.rate_process||0); }
    if(b.rate_setup   !== undefined){ sets.push('rate_setup=?');   vals.push(b.rate_setup||0); }
    if(b.machine_line !== undefined){ sets.push('machine_line=?'); vals.push(b.machine_line||''); }
    if(b.setup_proses !== undefined){ const _rsp=(b.setup_proses||'').trim();const _nsp=_rsp.toLowerCase()==='proses'?'Proses':_rsp.toLowerCase()==='setup'?'Setup':_rsp;sets.push('setup_proses=?');vals.push(_nsp); }
    if(!sets.length) return res.status(400).json({error:'Tidak ada field untuk diupdate.'});
    sets.push('modified_by=?'); vals.push(who(req));
    sets.push('modified_dt=?'); vals.push(now());
    vals.push(req.params.id);
    const upd = await query(`UPDATE dlfoh SET ${sets.join(',')} WHERE id=?`, vals);
    // Jika record tidak ditemukan (mungkin dibuat client-side tapi belum pernah di-POST),
    // lakukan INSERT agar import CSV yang kirim PUT tidak diam-diam gagal.
    if(upd.affectedRows === 0){
      const catid = b.catid || req.params.id.replace(/^DLFOH-/,'');
      await query(
        `INSERT INTO dlfoh (id,catid,type,rate,rate_process,rate_setup,machine_line,setup_proses,created_by,created_dt,modified_by,modified_dt) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        [req.params.id, catid, b.type||'', b.rate||0, b.rate_process||0, b.rate_setup||0,
         b.machine_line||'', b.setup_proses||'', who(req), now(), who(req), now()]
      );
    }
    res.json({ok:true});
  } catch(e) { res.status(500).json({error:e.message}); }
});

router.delete('/dlfoh/:id', requireEdit, async (req,res) => {
  try {
    // Tolak jika DL-FOH category sudah dipakai di BOM
    const [dl] = await query(`SELECT catid FROM dlfoh WHERE id=?`, [req.params.id]);
    if (dl) {
      const [used] = await query(`SELECT 1 FROM bom_dlfoh WHERE cat=? LIMIT 1`, [dl.catid]);
      if (used) return res.status(400).json({error:'DL-FOH category sudah digunakan dalam BOM, tidak dapat dihapus.'});
    }

    const r = await query(`DELETE FROM dlfoh WHERE id=?`,[req.params.id]);
    if(r.affectedRows===0) return res.status(404).json({error:'DLFOH tidak ditemukan: '+req.params.id});
    res.json({ok:true});
  } catch(e) { res.status(500).json({error:e.message}); }
});

// ── MESIN ──
router.get('/mesin', requireAuth, async (req,res) => {
  try { res.json(await query(`SELECT * FROM mesin ORDER BY machine_id`)); }
  catch(e) { res.status(500).json({error:e.message}); }
});

router.post('/mesin', requireEdit, async (req,res) => {
  try {
    const {machine_id,machine_name,machine_line}=req.body;
    if(!machine_id||!machine_name||!machine_line) return res.status(400).json({error:'Machine ID, Name, Line wajib.'});
    const mid=machine_id.toUpperCase();
    const ex=await query(`SELECT id FROM mesin WHERE machine_id=?`,[mid]);
    if(ex.length) return res.status(400).json({error:'Machine ID sudah ada.'});
    const id='MCH-'+mid;
    await query(`INSERT INTO mesin (id,machine_id,machine_name,machine_line,created_by,created_dt,modified_by,modified_dt) VALUES (?,?,?,?,?,?,?,?)`,
      [id,mid,machine_name,machine_line,who(req),now(),who(req),now()]);
    res.json({id,machine_id:mid});
  } catch(e) { res.status(500).json({error:e.message}); }
});

router.put('/mesin/:id', requireEdit, async (req,res) => {
  try {
    const {machine_name,machine_line}=req.body;
    await query(`UPDATE mesin SET machine_name=?,machine_line=?,modified_by=?,modified_dt=? WHERE id=?`,
      [machine_name,machine_line,who(req),now(),req.params.id]);
    res.json({ok:true});
  } catch(e) { res.status(500).json({error:e.message}); }
});

router.delete('/mesin/:id', requireEdit, async (req,res) => {
  try {
    // Tolak jika mesin sudah dipakai di BOM group, Master BOM group, atau kapasitas
    const [m] = await query(`SELECT machine_id FROM mesin WHERE id=?`, [req.params.id]);
    if (m) {
      const checks = await Promise.all([
        query(`SELECT 1 FROM bom_groups       WHERE machine_id=? LIMIT 1`, [m.machine_id]),
        query(`SELECT 1 FROM masterbom_groups WHERE machine_id=? LIMIT 1`, [m.machine_id]),
        query(`SELECT 1 FROM kapasitas        WHERE machine_id=? LIMIT 1`, [m.machine_id]),
      ]);
      if (checks.some(r => r.length > 0))
        return res.status(400).json({error:'Mesin sudah digunakan dalam BOM atau Kapasitas, tidak dapat dihapus.'});
    }

    const r = await query(`DELETE FROM mesin WHERE id=?`,[req.params.id]);
    if(r.affectedRows===0) return res.status(404).json({error:'Mesin tidak ditemukan: '+req.params.id});
    res.json({ok:true});
  } catch(e) { res.status(500).json({error:e.message}); }
});

// ── MACHINE LINE TEMPLATES ──

// GET semua template + lines
router.get('/machine-line-templates', requireAuth, async (req,res) => {
  try {
    const templates = await query(`SELECT * FROM machine_line_templates ORDER BY template_id`);
    const lines     = await query(`SELECT * FROM machine_line_template_lines ORDER BY template_id, sort_order`);
    // Grouping lines ke template masing-masing
    const lineMap = {};
    for (const l of lines) (lineMap[l.template_id] ??= []).push(l);
    res.json(templates.map(t => ({...t, lines: lineMap[t.id] || []})));
  } catch(e) { res.status(500).json({error:e.message}); }
});

// POST buat template baru — template_id auto-generate dari running number
router.post('/machine-line-templates', requireEdit, async (req,res) => {
  try {
    const {template_name, lines} = req.body;
    if (!template_name) return res.status(400).json({error:'Template Name wajib diisi.'});
    if (!Array.isArray(lines) || lines.length === 0)
      return res.status(400).json({error:'Minimal satu machine line wajib diisi.'});

    // Validasi duplikat: cek jika kombinasi & urutan machine line sudah ada di template lain
    const newKey = lines.map(l => (l.machine_line||'').trim()).filter(Boolean).join('|');
    const existing = await query(`
      SELECT t.template_id, t.template_name, l.machine_line
      FROM machine_line_templates t
      JOIN machine_line_template_lines l ON t.id = l.template_id
      ORDER BY t.id, l.sort_order
    `);
    const tplLines = {};
    for (const row of existing) {
      if (!tplLines[row.template_id]) tplLines[row.template_id] = {name: row.template_name||'', lines: []};
      tplLines[row.template_id].lines.push(row.machine_line);
    }
    for (const [tid, tpl] of Object.entries(tplLines)) {
      if (tpl.lines.join('|') === newKey)
        return res.status(400).json({error:`Kombinasi machine line sudah ada di ${tid} (${tpl.name}).`});
    }

    // template_id = id (running number), tidak perlu dikirim dari client
    const seq = await nextSeq('template');
    const id  = 'TPL-'+String(seq).padStart(4,'0');
    await query(
      `INSERT INTO machine_line_templates (id, template_id, template_name, created_by, created_dt, modified_by, modified_dt) VALUES (?,?,?,?,?,?,?)`,
      [id, id, template_name, who(req), now(), who(req), now()]
    );
    for (let i = 0; i < lines.length; i++) {
      const ml = (lines[i].machine_line || '').trim();
      if (!ml) continue;
      await query(`INSERT INTO machine_line_template_lines (template_id, machine_line, sort_order) VALUES (?,?,?)`,
        [id, ml, i]);
    }
    res.json({id, template_id: id, template_name});
  } catch(e) { res.status(500).json({error:e.message}); }
});

// PUT update template — izinkan ubah nama dan machine lines
router.put('/machine-line-templates/:id', requireEdit, async (req,res) => {
  try {
    const {template_name, lines} = req.body;
    if (!template_name) return res.status(400).json({error:'Template Name wajib.'});
    if (!Array.isArray(lines) || lines.length === 0)
      return res.status(400).json({error:'Minimal satu machine line wajib diisi.'});

    const [tpl] = await query(`SELECT id FROM machine_line_templates WHERE id=?`, [req.params.id]);
    if (!tpl) return res.status(404).json({error:'Template tidak ditemukan.'});

    // Validasi duplikat: cek jika kombinasi & urutan machine line sudah ada di template LAIN
    const newKey = lines.map(l => (l.machine_line||'').trim()).filter(Boolean).join('|');
    const existing = await query(`
      SELECT t.id, t.template_id, t.template_name, l.machine_line
      FROM machine_line_templates t
      JOIN machine_line_template_lines l ON t.id = l.template_id
      WHERE t.id != ?
      ORDER BY t.id, l.sort_order
    `, [req.params.id]);
    const tplLines = {};
    for (const row of existing) {
      if (!tplLines[row.template_id]) tplLines[row.template_id] = {name: row.template_name||'', lines: []};
      tplLines[row.template_id].lines.push(row.machine_line);
    }
    for (const [tid, tp] of Object.entries(tplLines)) {
      if (tp.lines.join('|') === newKey)
        return res.status(400).json({error:`Kombinasi machine line sudah ada di ${tid} (${tp.name}).`});
    }

    // Update nama template
    await query(
      `UPDATE machine_line_templates SET template_name=?, modified_by=?, modified_dt=? WHERE id=?`,
      [template_name, who(req), now(), req.params.id]
    );
    // Ganti machine lines (delete-then-insert)
    await query(`DELETE FROM machine_line_template_lines WHERE template_id=?`, [req.params.id]);
    for (let i = 0; i < lines.length; i++) {
      const ml = (lines[i].machine_line || '').trim();
      if (!ml) continue;
      await query(`INSERT INTO machine_line_template_lines (template_id, machine_line, sort_order) VALUES (?,?,?)`,
        [req.params.id, ml, i]);
    }
    res.json({ok:true});
  } catch(e) { res.status(500).json({error:e.message}); }
});

// DELETE template — tolak jika sudah digunakan
router.delete('/machine-line-templates/:id', requireDelete, async (req,res) => {
  try {
    const [tpl] = await query(`SELECT template_id FROM machine_line_templates WHERE id=?`, [req.params.id]);
    if (!tpl) return res.status(404).json({error:'Template tidak ditemukan.'});
    // Cek pemakaian di masterbom, kapasitas, items (filter by template_id spesifik ini)
    const used = await Promise.all([
      query(`SELECT 1 FROM masterbom  WHERE template_id=? LIMIT 1`, [req.params.id]),
      query(`SELECT 1 FROM kapasitas  WHERE template_id=? LIMIT 1`, [req.params.id]),
      query(`SELECT 1 FROM items      WHERE is_fg=1 AND template_id=? LIMIT 1`, [req.params.id]),
    ]);
    if (used[0].length || used[1].length)
      return res.status(400).json({error:'Template sudah digunakan, tidak dapat dihapus.'});
    await query(`DELETE FROM machine_line_templates WHERE id=?`, [req.params.id]);
    res.json({ok:true});
  } catch(e) { res.status(500).json({error:e.message}); }
});

// ── KAPASITAS ──

// Helper: load kap_lines untuk satu kap_id
async function getKapLines(kap_id) {
  return query(`SELECT id, machine_line, process_time, setup_time, sort_order FROM kap_lines WHERE kap_id=? ORDER BY sort_order, id`, [kap_id]);
}

// Helper: ganti kap_lines (delete-then-insert)
async function replaceKapLines(kap_id, lines) {
  await query(`DELETE FROM kap_lines WHERE kap_id=?`, [kap_id]);
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    await query(
      `INSERT INTO kap_lines (kap_id, machine_line, process_time, setup_time, sort_order) VALUES (?,?,?,?,?)`,
      [kap_id, l.machine_line || '', l.process_time || 0, l.setup_time || 0, i]
    );
  }
}

// GET semua kapasitas + kap_lines masing-masing
router.get('/kapasitas', requireAuth, async (req,res) => {
  try {
    const rows  = await query(`SELECT * FROM kapasitas ORDER BY kapid`);
    const lines = await query(`SELECT * FROM kap_lines ORDER BY kap_id, sort_order, id`);
    const lineMap = {};
    for (const l of lines) (lineMap[l.kap_id] ??= []).push(l);
    res.json(rows.map(r => ({...r, kap_lines: lineMap[r.id] || []})));
  } catch(e) { res.status(500).json({error:e.message}); }
});

router.post('/kapasitas', requireEdit, async (req,res) => {
  try {
    const d=req.body;
    if(!d.kapid) return res.status(400).json({error:'Kapasitas ID wajib.'});
    const ex=await query(`SELECT id FROM kapasitas WHERE kapid=?`,[d.kapid]);
    if(ex.length) return res.status(400).json({error:'Kapasitas ID sudah ada.'});
    const id='KAP-'+d.kapid;
    // notes dikosongkan — kap_lines adalah sumber data routing (notes lama JSON sudah dimigrasikan)
    await query(
      `INSERT INTO kapasitas (id,kapid,item_code,item_name,proses,machine_id,machine_name,tube,fiber,kecepatan,dl,efisiensi,notes,template_id,created_by,created_dt,modified_by,modified_dt) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [id,d.kapid,d.item_code||'',d.item_name||'',d.proses||'',d.machine_id||'',d.machine_name||'',d.tube||0,d.fiber||0,d.kecepatan||0,d.dl||0,d.efisiensi||0,d.notes||'',d.template_id||'',who(req),now(),who(req),now()]);
    await replaceKapLines(id, d.kap_lines || []);
    res.json({id,kapid:d.kapid});
  } catch(e) { res.status(500).json({error:e.message}); }
});

router.put('/kapasitas/:id', requireEdit, async (req,res) => {
  try {
    const d=req.body;
    // notes dikosongkan saat update — kap_lines adalah sumber data, notes lama JSON jadi stale
    await query(
      `UPDATE kapasitas SET item_code=?,item_name=?,proses=?,machine_id=?,machine_name=?,tube=?,fiber=?,kecepatan=?,dl=?,efisiensi=?,notes=?,template_id=?,modified_by=?,modified_dt=? WHERE id=?`,
      [d.item_code,d.item_name,d.proses,d.machine_id,d.machine_name,d.tube||0,d.fiber||0,d.kecepatan||0,d.dl||0,d.efisiensi||0,d.notes||'',d.template_id||'',who(req),now(),req.params.id]);
    await replaceKapLines(req.params.id, d.kap_lines || []);
    res.json({ok:true});
  } catch(e) { res.status(500).json({error:e.message}); }
});

router.delete('/kapasitas/:id', requireEdit, async (req,res) => {
  try {
    // Tolak jika kapasitas sudah dipakai di BOM group, Master BOM group, atau sebagai master route di BOM
    const [kap] = await query(`SELECT kapid FROM kapasitas WHERE id=?`, [req.params.id]);
    if (kap) {
      const checks = await Promise.all([
        query(`SELECT 1 FROM bom_groups       WHERE kap_id=? LIMIT 1`, [kap.kapid]),
        query(`SELECT 1 FROM masterbom_groups WHERE kap_id=? LIMIT 1`, [kap.kapid]),
        query(`SELECT 1 FROM bom              WHERE master_route_id=? LIMIT 1`, [kap.kapid]),
      ]);
      if (checks.some(r => r.length > 0))
        return res.status(400).json({error:'Kapasitas sudah digunakan dalam BOM, tidak dapat dihapus.'});
    }

    const r = await query(`DELETE FROM kapasitas WHERE id=?`,[req.params.id]);
    if(r.affectedRows===0) return res.status(404).json({error:'Kapasitas tidak ditemukan: '+req.params.id});
    res.json({ok:true});
  } catch(e) { res.status(500).json({error:e.message}); }
});

// ── SEQUENCES ──
// ── MASTER ITEM FG ──

// Helper: ambil machine lines dari template (untuk auto-sync)
async function getTemplateMachines(template_id) {
  if (!template_id) return [];
  const lines = await query(
    `SELECT machine_line, sort_order FROM machine_line_template_lines WHERE template_id=? ORDER BY sort_order`,
    [template_id]
  );
  return lines.map(l => ({machine_line: l.machine_line}));
}

// Helper: load machine lines untuk satu item_code
async function getFgMachines(item_code) {
  return query(`SELECT id,machine_line,sort_order FROM item_fg_machines WHERE item_code=? ORDER BY sort_order,id`, [item_code]);
}

// Helper: ganti machine lines (delete-then-insert)
async function replaceFgMachines(item_code, lines) {
  await query(`DELETE FROM item_fg_machines WHERE item_code=?`, [item_code]);
  for (let i = 0; i < lines.length; i++) {
    const ml = (lines[i].machine_line || '').trim();
    if (!ml) continue;
    await query(`INSERT INTO item_fg_machines (item_code,machine_line,sort_order) VALUES (?,?,?)`,
      [item_code, ml, i]);
  }
}

// GET semua FG item + machine lines masing-masing
router.get('/item-fg', requireAuth, async (req,res) => {
  try {
    const items = await query(`SELECT id,code,name,uom,loose_tube_qty,fiber_qty,total_fiber_qty,template_id,master_bom_id,master_route_id,created_by,created_dt,modified_by,modified_dt FROM items WHERE is_fg=1 ORDER BY code`);
    const machines = await query(`SELECT item_code,machine_line,sort_order FROM item_fg_machines ORDER BY sort_order,id`);
    const machineMap = {};
    for (const m of machines) (machineMap[m.item_code] ??= []).push(m);
    const result = items.map(it => ({...it, machines: machineMap[it.code] || []}));
    res.json(result);
  } catch(e) { res.status(500).json({error:e.message}); }
});

// POST buat FG item baru
router.post('/item-fg', requireEdit, async (req,res) => {
  try {
    const {code, name, uom, loose_tube_qty, fiber_qty, template_id, master_bom_id, master_route_id, machines} = req.body;
    if (!code || !name || !uom) return res.status(400).json({error:'Item Code, Item Name, dan UOM wajib.'});
    const exists = await query(`SELECT id FROM items WHERE code=?`, [code]);
    if (exists.length) return res.status(400).json({error:'Item Code sudah ada.'});
    const seq = await nextSeq('item');
    const id  = 'ITM-'+String(seq).padStart(4,'0');
    const lt  = parseInt(loose_tube_qty) || 0;
    const fq  = parseInt(fiber_qty)      || 0;
    const tf  = lt * fq;
    await query(
      `INSERT INTO items (id,code,name,uom,is_fg,loose_tube_qty,fiber_qty,total_fiber_qty,template_id,master_bom_id,master_route_id,created_by,created_dt,modified_by,modified_dt) VALUES (?,?,?,?,1,?,?,?,?,?,?,?,?,?,?)`,
      [id, code, name, uom, lt, fq, tf, template_id||'', master_bom_id||'', master_route_id||'', who(req), now(), who(req), now()]
    );
    // Sync machine lines dari template jika template_id diberikan
    const machinesToSave = machines && machines.length ? machines : await getTemplateMachines(template_id);
    await replaceFgMachines(code, machinesToSave);
    res.json({id, code, name, uom, loose_tube_qty:lt, fiber_qty:fq, total_fiber_qty:tf});
  } catch(e) { res.status(500).json({error:e.message}); }
});

// PUT update FG item
router.put('/item-fg/:id', requireEdit, async (req,res) => {
  try {
    const [item] = await query(`SELECT code FROM items WHERE id=? AND is_fg=1`, [req.params.id]);
    if (!item) return res.status(404).json({error:'Item FG tidak ditemukan.'});
    const {code: newCode, name, uom, loose_tube_qty, fiber_qty, template_id, master_bom_id, master_route_id, machines} = req.body;
    if (!name) return res.status(400).json({error:'Item Name wajib.'});
    if (!uom)  return res.status(400).json({error:'UOM wajib.'});

    // Rename code jika newCode berbeda dari yang sekarang
    let activeCode = item.code;
    if (newCode && newCode.trim() !== item.code) {
      const nc = newCode.trim();
      const [conflict] = await query(`SELECT 1 FROM items WHERE code=? AND id!=?`, [nc, req.params.id]);
      if (conflict) return res.status(400).json({error:'Item Code "'+nc+'" sudah digunakan.'});
      await query(`UPDATE item_fg_machines SET item_code=? WHERE item_code=?`, [nc, item.code]);
      await query(`UPDATE items SET code=? WHERE id=?`, [nc, req.params.id]);
      activeCode = nc;
    }

    const lt = parseInt(loose_tube_qty) || 0;
    const fq = parseInt(fiber_qty)      || 0;
    const tf = lt * fq;
    await query(
      `UPDATE items SET name=?,uom=?,loose_tube_qty=?,fiber_qty=?,total_fiber_qty=?,template_id=?,master_bom_id=?,master_route_id=?,modified_by=?,modified_dt=? WHERE id=?`,
      [name, uom, lt, fq, tf, template_id||'', master_bom_id||'', master_route_id||'', who(req), now(), req.params.id]
    );
    const machinesToSave = machines && machines.length ? machines : await getTemplateMachines(template_id);
    await replaceFgMachines(activeCode, machinesToSave);
    res.json({ok:true, code:activeCode});
  } catch(e) { res.status(500).json({error:e.message}); }
});

// DELETE FG item — tolak jika dipakai transaksi; gunakan requireDelete agar role "delete" bisa hapus meski can_edit=0
router.delete('/item-fg/:id', requireDelete, async (req,res) => {
  try {
    const [item] = await query(`SELECT code FROM items WHERE id=? AND is_fg=1`, [req.params.id]);
    if (!item) return res.status(404).json({error:'Item FG tidak ditemukan.'});
    if (await isItemUsed(item.code))
      return res.status(400).json({error:'Item sudah digunakan dalam transaksi, tidak dapat dihapus.'});
    await query(`DELETE FROM item_fg_machines WHERE item_code=?`, [item.code]);
    await query(`DELETE FROM items WHERE id=?`, [req.params.id]);
    res.json({ok:true});
  } catch(e) { res.status(500).json({error:e.message}); }
});

// ── SEQUENCES ──
router.get('/sequences', requireAuth, async (req,res) => {
  try {
    const rows = await query(`SELECT name, value FROM sequences`);
    const out  = {};
    rows.forEach(r => out[r.name] = r.value);
    res.json(out);
  } catch(e) { res.status(500).json({error:e.message}); }
});

// ── ROLES CONFIG ──
// GET /roles-config → semua role (sistem + custom)
router.get('/roles-config', requireAuth, async (req,res) => {
  try {
    const rows = await query(`SELECT role, label, can_approve, can_edit, can_delete, is_system FROM roles_config WHERE deleted=0 ORDER BY is_system DESC, role`);
    res.json(rows);
  } catch(e) { res.status(500).json({error:e.message}); }
});

// POST /roles-config → buat role baru (admin only)
router.post('/roles-config', requireEdit, async (req,res) => {
  try {
    if (req.user.role !== 'admin')
      return res.status(403).json({error:'Hanya Administrator yang dapat menambah role.'});
    const { role, label, can_approve, can_edit, can_delete } = req.body;
    if (!role || !label)
      return res.status(400).json({error:'Role slug dan label wajib diisi.'});
    // Validasi slug: hanya huruf kecil, angka, underscore
    if (!/^[a-z0-9_]{2,50}$/.test(role))
      return res.status(400).json({error:'Role slug hanya boleh huruf kecil, angka, underscore (2-50 karakter).'});
    // Cek duplikat
    const existing = await query(`SELECT role, deleted FROM roles_config WHERE role=?`, [role]);
    // Jika role pernah dihapus (soft-deleted), restore dengan reaktivasi
    if (existing.length && existing[0].deleted) {
      await query(`UPDATE roles_config SET label=?, can_approve=?, can_edit=?, can_delete=?, deleted=0 WHERE role=?`,
        [label.trim(), can_approve?1:0, can_edit?1:0, can_delete?1:0, role]);
      return res.json({ok:true, role, label, restored:true});
    }
    if (existing.length) return res.status(409).json({error:`Role "${role}" sudah ada.`});

    await query(
      `INSERT INTO roles_config (role, label, can_approve, can_edit, can_delete, is_system, created_dt) VALUES (?,?,?,?,?,0,?)`,
      [role, label.trim(), can_approve?1:0, can_edit?1:0, can_delete?1:0, now()]
    );
    res.json({ok:true, role, label});
  } catch(e) { res.status(500).json({error:e.message}); }
});

// PUT /roles-config/:role → update label/flags (admin only, boleh untuk semua role kecuali 'admin')
router.put('/roles-config/:role', requireEdit, async (req,res) => {
  try {
    if (req.user.role !== 'admin')
      return res.status(403).json({error:'Hanya Administrator yang dapat mengubah role.'});
    const { label, can_approve, can_edit, can_delete } = req.body;
    if (!label) return res.status(400).json({error:'Label wajib diisi.'});
    // Role 'admin' labelnya tidak boleh diubah
    if (req.params.role === 'admin')
      return res.status(400).json({error:'Role Administrator tidak dapat diubah.'});
    const r = await query(`UPDATE roles_config SET label=?, can_approve=?, can_edit=?, can_delete=? WHERE role=? AND deleted=0`,
      [label.trim(), can_approve?1:0, can_edit?1:0, can_delete?1:0, req.params.role]);
    if (r.affectedRows === 0) return res.status(404).json({error:'Role tidak ditemukan.'});
    res.json({ok:true});
  } catch(e) { res.status(500).json({error:e.message}); }
});

// DELETE /roles-config/:role → hapus role (admin only); role 'admin' tidak dapat dihapus
router.delete('/roles-config/:role', requireEdit, async (req,res) => {
  try {
    if (req.user.role !== 'admin')
      return res.status(403).json({error:'Hanya Administrator yang dapat menghapus role.'});
    // Role 'admin' tidak boleh dihapus dalam kondisi apapun
    if (req.params.role === 'admin')
      return res.status(400).json({error:'Role admin tidak dapat dihapus.'});
    const [rc] = await query(`SELECT is_system FROM roles_config WHERE role=? AND deleted=0`, [req.params.role]);
    if (!rc) return res.status(404).json({error:'Role tidak ditemukan.'});
    // Cek apakah masih ada user dengan role ini
    const users = await query(`SELECT COUNT(*) as cnt FROM users WHERE role=?`, [req.params.role]);
    if (users[0].cnt > 0)
      return res.status(400).json({error:`Tidak dapat menghapus role yang masih digunakan oleh ${users[0].cnt} user.`});
    // Soft-delete: row tetap ada agar INSERT IGNORE di seed tidak re-insert saat server restart
    await query(`UPDATE roles_config SET deleted=1 WHERE role=?`, [req.params.role]);
    await query(`DELETE FROM role_permissions WHERE role=?`, [req.params.role]);
    res.json({ok:true});
  } catch(e) { res.status(500).json({error:e.message}); }
});

// ── ROLE PERMISSIONS ──
// GET /role-permissions → semua baris sebagai array {role, page, access_level}
router.get('/role-permissions', requireAuth, async (req,res) => {
  try {
    const rows = await query(`SELECT role, page, access_level FROM role_permissions ORDER BY role, page`);
    res.json(rows);
  } catch(e) { res.status(500).json({error:e.message}); }
});

// POST /role-permissions → bulk upsert array [{role, page, access_level}]
// Hanya admin yang boleh mengubah konfigurasi akses
router.post('/role-permissions', requireEdit, async (req,res) => {
  try {
    if (req.user.role !== 'admin')
      return res.status(403).json({error:'Hanya Administrator yang dapat mengubah konfigurasi akses.'});
    const { permissions } = req.body;
    if (!Array.isArray(permissions)) return res.status(400).json({error:'permissions harus array.'});

    const VALID_PAGES = ['price','exrate','dlfoh','itemfg','kapasitas','masterbom','bom','history','cogs','roles','guide','template'];
    // Ambil semua role valid dari DB (sistem + custom)
    const dbRoles = await query(`SELECT role FROM roles_config WHERE deleted=0`);
    const VALID_ROLES = new Set(dbRoles.map(r => r.role));

    // Kumpulkan role yang terpengaruh dan entry valid
    const rolesToUpdate = new Set();
    const toInsert = [];
    for (const p of permissions) {
      if (!p.role || !VALID_ROLES.has(p.role)) continue;
      if (!VALID_PAGES.includes(p.page)) continue;
      const level = parseInt(p.access_level, 10);
      if (isNaN(level) || level < 0 || level > 3) continue;
      rolesToUpdate.add(p.role);
      if (level > 0) toInsert.push([p.role, p.page, level]); // skip access_level=0, tidak perlu disimpan
    }

    // Hapus semua entri lama untuk role yang di-update, lalu insert ulang hanya yang non-zero.
    // Strategi ini memastikan "belum dikonfigurasi" (tidak ada row) ≠ "dikonfigurasi semua ke 0"
    // sehingga fallback di frontend dapat membedakan keduanya dengan benar.
    for (const role of rolesToUpdate) {
      await query(`DELETE FROM role_permissions WHERE role=?`, [role]);
    }
    for (const [role, page, level] of toInsert) {
      await query(
        `INSERT INTO role_permissions (role, page, access_level) VALUES (?,?,?)`,
        [role, page, level]
      );
    }
    res.json({ok:true});
  } catch(e) { res.status(500).json({error:e.message}); }
});

module.exports = router;
