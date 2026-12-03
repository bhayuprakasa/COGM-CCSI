// routes/cogs.js — CRUD endpoint untuk COGS Summary
'use strict';
const express = require('express');
const router  = express.Router();
const { query } = require('../db/database');
const { requireAuth, requireEdit } = require('../db/auth');

const now = () => new Date().toLocaleString('id-ID', { hour12: false }).replace(',', '');
const who = r => r.user?.nama || 'System';
// ID unik: COGSyyyymmdd-random
const newId = () => {
  const d = new Date();
  const pad = n => String(n).padStart(2, '0');
  return `COGS${d.getFullYear()}${pad(d.getMonth()+1)}${pad(d.getDate())}-${Math.random().toString(36).slice(2,8).toUpperCase()}`;
};

// ── GET /api/cogs — semua COGS Summary + baris-barisnya ──
router.get('/cogs', requireAuth, async (req, res) => {
  try {
    const headers = await query(
      `SELECT * FROM cogs_summary ORDER BY created_dt DESC`
    );
    if (!headers.length) return res.json([]);

    const ids = headers.map(h => h.id);
    const lines = await query(
      `SELECT * FROM cogs_summary_lines WHERE cogs_id IN (${ids.map(() => '?').join(',')}) ORDER BY cogs_id, sort_order`,
      ids
    );

    // Kelompokkan baris ke header masing-masing
    const lineMap = {};
    lines.forEach(l => {
      if (!lineMap[l.cogs_id]) lineMap[l.cogs_id] = [];
      lineMap[l.cogs_id].push(l);
    });

    const result = headers.map(h => ({
      ...h,
      rows: (lineMap[h.id] || []).map(l => ({
        bom_id:        l.bom_id,
        bom_number:    l.bom_number,
        product:       l.product,
        customer:      l.customer,
        project:       l.project,
        est_qty:       parseFloat(l.est_qty) || 0,
        jenis_fiber:   l.jenis_fiber,
        fiber_usd:     parseFloat(l.fiber_usd) || 0,
        rm_others:     parseFloat(l.rm_others) || 0,
        usd_rate:      parseFloat(l.usd_rate) || 0,
        total_idr:     parseFloat(l.total_idr) || 0,
        dl_idr:        parseFloat(l.dl_idr) || 0,
        fohf_idr:      parseFloat(l.fohf_idr) || 0,
        fohv_idr:      parseFloat(l.fohv_idr) || 0,
        cogs_idr:      parseFloat(l.cogs_idr) || 0,
        cogs_usd:      parseFloat(l.cogs_usd) || 0,
        note:          l.note || '',
        sort_order:    l.sort_order || 0,
      })),
    }));
    res.json(result);
  } catch (e) {
    console.error('GET /cogs error:', e);
    res.status(500).json({ error: e.message });
  }
});

// ── POST /api/cogs — buat COGS Summary baru ──
router.post('/cogs', requireAuth, requireEdit, async (req, res) => {
  try {
    const { name, date, note, rows = [] } = req.body;
    if (!name) return res.status(400).json({ error: 'name wajib diisi' });

    const id    = newId();
    const cogsid = id;  // alias untuk kolom cogsid
    const ts    = now();
    const user  = who(req);

    // Hitung total dari rows
    const totalIdr = rows.reduce((s, r) => s + (parseFloat(r.cogsIDR || r.cogs_idr) || 0), 0);
    const totalUsd = rows.reduce((s, r) => s + (parseFloat(r.cogsUSD || r.cogs_usd) || 0), 0);

    await query(
      `INSERT INTO cogs_summary (id, cogsid, name, date, note, total_cogs_idr, total_cogs_usd, created_by, created_dt, modified_by, modified_dt)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [id, cogsid, name, date || '', note || '', totalIdr, totalUsd, user, ts, user, ts]
    );

    // Insert baris
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      await query(
        `INSERT INTO cogs_summary_lines
         (cogs_id, bom_id, bom_number, product, customer, project, est_qty, jenis_fiber,
          fiber_usd, rm_others, usd_rate, total_idr, dl_idr, fohf_idr, fohv_idr, cogs_idr, cogs_usd, note, sort_order)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          id,
          r.bomId     || r.bom_id     || null,
          r.bomNumber || r.bom_number || null,
          r.product   || '',
          r.customer  || '',
          r.project   || '',
          parseFloat(r.estQty    || r.est_qty)   || 0,
          r.jenisFiber|| r.jenis_fiber || '',
          parseFloat(r.fiberUSD  || r.fiber_usd) || 0,
          parseFloat(r.rmOthers  || r.rm_others) || 0,
          parseFloat(r.usdRate   || r.usd_rate)  || 0,
          parseFloat(r.totalIDR  || r.total_idr) || 0,
          parseFloat(r.dlIDR     || r.dl_idr)    || 0,
          parseFloat(r.fohfIDR   || r.fohf_idr)  || 0,
          parseFloat(r.fohvIDR   || r.fohv_idr)  || 0,
          parseFloat(r.cogsIDR   || r.cogs_idr)  || 0,
          parseFloat(r.cogsUSD   || r.cogs_usd)  || 0,
          r.note || '',
          i,
        ]
      );
    }

    const [saved] = await query(`SELECT * FROM cogs_summary WHERE id = ?`, [id]);
    const savedLines = await query(`SELECT * FROM cogs_summary_lines WHERE cogs_id = ? ORDER BY sort_order`, [id]);
    res.status(201).json({ ...saved, rows: savedLines });
  } catch (e) {
    console.error('POST /cogs error:', e);
    res.status(500).json({ error: e.message });
  }
});

// ── PUT /api/cogs/:id — update COGS Summary ──
router.put('/cogs/:id', requireAuth, requireEdit, async (req, res) => {
  try {
    const { id } = req.params;
    const { name, date, note, rows = [] } = req.body;
    if (!name) return res.status(400).json({ error: 'name wajib diisi' });

    const ts   = now();
    const user = who(req);

    const totalIdr = rows.reduce((s, r) => s + (parseFloat(r.cogsIDR || r.cogs_idr) || 0), 0);
    const totalUsd = rows.reduce((s, r) => s + (parseFloat(r.cogsUSD || r.cogs_usd) || 0), 0);

    await query(
      `UPDATE cogs_summary SET name=?, date=?, note=?, total_cogs_idr=?, total_cogs_usd=?, modified_by=?, modified_dt=? WHERE id=?`,
      [name, date || '', note || '', totalIdr, totalUsd, user, ts, id]
    );

    // Hapus baris lama lalu insert ulang
    await query(`DELETE FROM cogs_summary_lines WHERE cogs_id = ?`, [id]);

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      await query(
        `INSERT INTO cogs_summary_lines
         (cogs_id, bom_id, bom_number, product, customer, project, est_qty, jenis_fiber,
          fiber_usd, rm_others, usd_rate, total_idr, dl_idr, fohf_idr, fohv_idr, cogs_idr, cogs_usd, note, sort_order)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          id,
          r.bomId     || r.bom_id     || null,
          r.bomNumber || r.bom_number || null,
          r.product   || '',
          r.customer  || '',
          r.project   || '',
          parseFloat(r.estQty    || r.est_qty)   || 0,
          r.jenisFiber|| r.jenis_fiber || '',
          parseFloat(r.fiberUSD  || r.fiber_usd) || 0,
          parseFloat(r.rmOthers  || r.rm_others) || 0,
          parseFloat(r.usdRate   || r.usd_rate)  || 0,
          parseFloat(r.totalIDR  || r.total_idr) || 0,
          parseFloat(r.dlIDR     || r.dl_idr)    || 0,
          parseFloat(r.fohfIDR   || r.fohf_idr)  || 0,
          parseFloat(r.fohvIDR   || r.fohv_idr)  || 0,
          parseFloat(r.cogsIDR   || r.cogs_idr)  || 0,
          parseFloat(r.cogsUSD   || r.cogs_usd)  || 0,
          r.note || '',
          i,
        ]
      );
    }

    const [saved] = await query(`SELECT * FROM cogs_summary WHERE id = ?`, [id]);
    const savedLines = await query(`SELECT * FROM cogs_summary_lines WHERE cogs_id = ? ORDER BY sort_order`, [id]);
    res.json({ ...saved, rows: savedLines });
  } catch (e) {
    console.error('PUT /cogs/:id error:', e);
    res.status(500).json({ error: e.message });
  }
});

// ── DELETE /api/cogs/:id ──
router.delete('/cogs/:id', requireAuth, requireEdit, async (req, res) => {
  try {
    const { id } = req.params;
    // ON DELETE CASCADE di DB akan hapus baris otomatis
    await query(`DELETE FROM cogs_summary WHERE id = ?`, [id]);
    res.json({ ok: true });
  } catch (e) {
    console.error('DELETE /cogs/:id error:', e);
    res.status(500).json({ error: e.message });
  }
});

module.exports = router;
