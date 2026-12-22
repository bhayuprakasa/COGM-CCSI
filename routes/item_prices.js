// routes/item_prices.js — Item Price (harga per item) + Price Log history
'use strict';
const express = require('express');
const router  = express.Router();
const { query } = require('../db/database');
const { requireAuth, requireEdit } = require('../db/auth');

const now = () => new Date().toLocaleString('id-ID',{hour12:false}).replace(',','');
const who = req => req.user ? req.user.nama : 'System';

// ── GET all item prices — item_name & uom tersimpan langsung di item_prices ──
router.get('/item-prices', requireAuth, async (req,res) => {
  try {
    const prices = await query(`SELECT ip.*, ip.uom as item_uom FROM item_prices ip
      ORDER BY ip.item_code`);
    res.json(prices);
  } catch(e) { res.status(500).json({error:e.message}); }
});

// ── GET price for specific item ──
router.get('/item-prices/:itemCode', requireAuth, async (req,res) => {
  try {
    const [price] = await query(`SELECT ip.*, ip.uom as item_uom FROM item_prices ip
      WHERE ip.item_code=?`, [req.params.itemCode]);
    if(!price) return res.json(null);
    // Also get price history
    const logs = await query(`SELECT * FROM item_price_logs WHERE item_code=? ORDER BY id DESC LIMIT 50`,
      [req.params.itemCode]);
    res.json({...price, logs});
  } catch(e) { res.status(500).json({error:e.message}); }
});

// ── GET price history for item ──
router.get('/item-prices/:itemCode/logs', requireAuth, async (req,res) => {
  try {
    const logs = await query(`SELECT * FROM item_price_logs WHERE item_code=? ORDER BY id DESC`,
      [req.params.itemCode]);
    res.json(logs);
  } catch(e) { res.status(500).json({error:e.message}); }
});

// ── POST create item price (insert only — tidak boleh duplikat) ──
router.post('/item-prices', requireEdit, async (req,res) => {
  try {
    const {item_code, item_name, uom, currency, price, hedging, landed, note,
           loose_tube_qty, fiber_per_tube_qty, keterangan, material_type,
           qty_conversion, uom_conversion} = req.body;
    if(!item_code) return res.status(400).json({error:'Item Code wajib.'});

    // Tolak jika item_code sudah ada — gunakan PUT untuk update
    const [existing] = await query(`SELECT id FROM item_prices WHERE item_code=?`, [item_code]);
    if(existing) return res.status(409).json({error:'Item Code "'+item_code+'" sudah ada. Gunakan Edit untuk mengubah data.'});

    // total_fiber_qty dihitung server-side dari perkalian loose_tube_qty × fiber_per_tube_qty
    const looseTube    = parseInt(loose_tube_qty)||0;
    const fiberPerTube = parseInt(fiber_per_tube_qty)||0;
    const totalFiber   = looseTube * fiberPerTube;

    // Validasi material_type — hanya 'fiber' atau 'other' yang diizinkan
    const matType = ['fiber','other'].includes(material_type) ? material_type : 'other';

    // Insert new price — termasuk item_name, uom, fiber spec, keterangan, dan material_type
    await query(`INSERT INTO item_prices
      (item_code,item_name,uom,currency,price,hedging,landed,
       loose_tube_qty,fiber_per_tube_qty,total_fiber_qty,keterangan,material_type,
       qty_conversion,uom_conversion,
       created_by,created_dt,modified_by,modified_dt)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [item_code, item_name||'', uom||'', currency||'USD', parseFloat(price)||0, parseFloat(hedging)||0,
       parseFloat(landed)||0,
       looseTube, fiberPerTube, totalFiber, keterangan||'', matType,
       parseFloat(qty_conversion)||0, (uom_conversion||'').trim(),
       who(req), now(), who(req), now()]);

    // Log first entry
    await query(`INSERT INTO item_price_logs
      (item_code,old_price,new_price,old_currency,new_currency,old_hedging,new_hedging,
       old_landed,new_landed,changed_by,changed_dt,note)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [item_code, 0, parseFloat(price)||0, '', currency||'USD', 0, parseFloat(hedging)||0,
       0, parseFloat(landed)||0, who(req), now(), note||'Harga awal']);

    res.json({ok:true, action:'created'});
  } catch(e) { res.status(500).json({error:e.message}); }
});

// ── PUT update item price ──
router.put('/item-prices/:itemCode', requireEdit, async (req,res) => {
  try {
    const {item_name, uom, currency, price, hedging, landed, note,
           loose_tube_qty, fiber_per_tube_qty, new_item_code, keterangan, material_type,
           qty_conversion, uom_conversion} = req.body;
    let item_code = req.params.itemCode;

    // Rename item_code jika new_item_code berbeda dari yang sekarang
    if (new_item_code && new_item_code.trim() !== item_code) {
      const newCode = new_item_code.trim();
      const [conflict] = await query(`SELECT 1 FROM item_prices WHERE item_code=?`, [newCode]);
      if (conflict) return res.status(400).json({error:'Item Code "'+newCode+'" sudah digunakan.'});
      // Update referensi di logs dulu, baru rename di item_prices
      await query(`UPDATE item_price_logs SET item_code=? WHERE item_code=?`, [newCode, item_code]);
      await query(`UPDATE item_prices SET item_code=? WHERE item_code=?`, [newCode, item_code]);
      item_code = newCode; // lanjutkan update field lain dengan code baru
    }

    const [existing] = await query(`SELECT * FROM item_prices WHERE item_code=?`, [item_code]);
    if(!existing) return res.status(404).json({error:'Harga item tidak ditemukan.'});

    // Hanya log jika ada perubahan harga/currency (bukan sekadar update nama/uom)
    const newPrice    = price!=null    ? parseFloat(price)||0    : existing.price;
    const newCurrency = currency||existing.currency||'USD';
    const newHedging  = hedging!=null  ? parseFloat(hedging)||0  : existing.hedging;
    const newLanded   = landed!=null   ? parseFloat(landed)||0   : existing.landed;

    // Fiber spec — gunakan nilai lama jika tidak dikirim
    const newLooseTube    = loose_tube_qty!=null    ? parseInt(loose_tube_qty)||0    : (existing.loose_tube_qty||0);
    const newFiberPerTube = fiber_per_tube_qty!=null? parseInt(fiber_per_tube_qty)||0: (existing.fiber_per_tube_qty||0);
    const newTotalFiber   = newLooseTube * newFiberPerTube;

    const priceChanged = newPrice!==existing.price || newCurrency!==existing.currency ||
                         newHedging!==existing.hedging || newLanded!==existing.landed;
    if(priceChanged) {
      await query(`INSERT INTO item_price_logs
        (item_code,old_price,new_price,old_currency,new_currency,old_hedging,new_hedging,
         old_landed,new_landed,changed_by,changed_dt,note)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        [item_code,
         existing.price, newPrice,
         existing.currency, newCurrency,
         existing.hedging, newHedging,
         existing.landed, newLanded,
         who(req), now(), note||'']);
    }

    // Keterangan — gunakan nilai lama jika tidak dikirim
    const newKeterangan = keterangan!=null ? keterangan : (existing.keterangan||'');

    // material_type — validasi dan fallback ke nilai lama
    const newMatType = material_type!=null
      ? (['fiber','other'].includes(material_type) ? material_type : 'other')
      : (existing.material_type||'other');

    // Konversi UOM — gunakan nilai lama jika tidak dikirim; 0/kosong = tanpa konversi
    const newQtyConv = qty_conversion!=null ? (parseFloat(qty_conversion)||0) : (parseFloat(existing.qty_conversion)||0);
    const newUomConv = uom_conversion!=null ? String(uom_conversion).trim() : (existing.uom_conversion||'');

    // Update — termasuk fiber spec, keterangan, dan material_type
    await query(`UPDATE item_prices SET
      item_name=?, uom=?, currency=?, price=?, hedging=?, landed=?,
      loose_tube_qty=?, fiber_per_tube_qty=?, total_fiber_qty=?, keterangan=?, material_type=?,
      qty_conversion=?, uom_conversion=?,
      modified_by=?, modified_dt=? WHERE item_code=?`,
      [item_name!=null ? item_name : existing.item_name||'',
       uom!=null       ? uom       : existing.uom||'',
       newCurrency, newPrice, newHedging, newLanded,
       newLooseTube, newFiberPerTube, newTotalFiber, newKeterangan, newMatType,
       newQtyConv, newUomConv,
       who(req), now(), item_code]);

    res.json({ok:true});
  } catch(e) { res.status(500).json({error:e.message}); }
});

// ── DELETE item price ──
router.delete('/item-prices/:itemCode', requireEdit, async (req,res) => {
  try {
    await query(`DELETE FROM item_prices WHERE item_code=?`, [req.params.itemCode]);
    res.json({ok:true});
  } catch(e) { res.status(500).json({error:e.message}); }
});

// Template CSV statis per tipe upload — dikembalikan sebagai file download dari server
// agar tidak ada data:/blob: URI insecure warning di browser HTTP
const TEMPLATES = {
  itemprice: {
    filename: 'template_itemprice.csv',
    delimiter: ';', // Excel Indonesia default: titik koma, bukan koma
    rows: [
      // QtyConversion & UOMConversion opsional: kosongkan jika item tidak perlu konversi
      ['ItemCode','MaterialType','ItemName','UOM','Currency','Price','Hedging','Landed','Keterangan','QtyConversion','UOMConversion'],
      ['RMF 10160','fiber','Fiber Optic Single Mode','km','USD','120','3','3','','',''],
      ['RMO 10200','other','Loose Tube','km','USD','22','3','9','','',''],
      ['RMO 20200','other','Jelly Compound','drum','IDR','7900000','0','0','','200','kg'],
    ],
  },
  dlfoh: {
    filename: 'template_dlfoh.csv',
    delimiter: ';', // Titik koma agar Excel Indonesia tidak salah baca
    rows: [
      ['CategoryID','Type','RateProses','SetupProses','MachineLine'],
      ['DL-010','DL','95000','Proses','Colouring'],
      ['FOH-010','FFOH','185000','Proses','Stranding'],
      ['FOH-011','VFOH','75000','Setup','Jacketing'],
    ],
  },
  kap: {
    filename: 'template_kap.csv',
    delimiter: ';',
    rows: [
      // TemplateID = template_id dari Template Machine Line (wajib)
      // Deskripsi opsional (level route); SetupTime dalam jam (opsional per machine line)
      // Baris dengan TemplateID dan Deskripsi sama dikelompokkan jadi satu record
      ['Deskripsi','TemplateID','MachineLine','DurationProcess','SetupTime'],
      ['Rute ADSS 12F','TPL-0001','Colouring','2.500','0.500'],
      ['','TPL-0001','Buffering','1.000','0.250'],
      ['Rute ADSS 24F','TPL-0002','Stranding','3.250','0.000'],
    ],
  },
  masterbom: {
    filename: 'template_masterbom.csv',
    delimiter: ';', // Titik koma agar Excel Indonesia tidak salah baca kolom sebagai satu kolom
    rows: [
      // TemplateID & Description hanya relevan di baris RowType=BOM (header level per FG item)
      ['BOMCode','BOMName','FGItemCode','RowType','MachineID','RouteID','CapacityPerHour','OvenHeadPct','FiberPerTube','LooseTubes','WasteNum','WasteDen','Qty','WasteQty','ItemCode','ItemName','UOM','UOMQty','FiberQty','LooseTubeQty','DLFOHCode','DLFOHType','Pcs','Seq','TemplateID','Description'],
      ['MBOM-0001','Cable 12F','FG-001','BOM','','','','','','','','','','','','','','','','','','','','','TPL-0001','Cable Fiber 12F SM'],
    ],
  },
  // Template Machine Line: satu baris per template, machine lines dipisahkan "|"
  template: {
    filename: 'template_machine_line_template.csv',
    delimiter: ';',
    rows: [
      // Satu baris per template; MachineLine dipisahkan "|" sesuai urutan sort_order
      ['TemplateName','MachineLine'],
      ['Template SM 12F','Colouring|Buffering|Stranding|Jacketing'],
      ['Template SM 24F','Colouring|Buffering|Stranding|Jacketing'],
    ],
  },
  // Template Item FG: satu baris per item, machine lines dipisahkan "|"
  // TemplateID = id template machine line; MasterBomID = bomid masterbom; MasterRouteID = kapid kapasitas
  itemfg: {
    filename: 'template_itemfg.csv',
    delimiter: ';', // titik koma agar Excel Indonesia tidak salah baca
    rows: [
      ['ItemCode','ItemName','UOM','LooseTubeQty','FiberQty','MachineLine','TemplateID','MasterBomID','MasterRouteID'],
      ['FG-001','Cable Fiber SM 12F','MTR','12','12','Colouring|Buffering|Stranding|Jacketing','TPL-0001','MBOM-0001','KAP-0001'],
      ['FG-002','Cable Fiber SM 24F','MTR','24','12','Colouring|Buffering|Stranding|Jacketing','TPL-0001','MBOM-0002','KAP-0002'],
    ],
  },
};

router.get('/template/:type', requireAuth, (req,res) => {
  const tpl = TEMPLATES[req.params.type];
  if(!tpl) return res.status(404).json({error:'Template tidak ditemukan untuk tipe: '+req.params.type});
  const delim = tpl.delimiter || ','; // delimiter per tipe template
  const esc = v => '"' + String(v==null?'':v).replace(/"/g,'""') + '"';
  const csv = '﻿' + tpl.rows.map(r => r.map(esc).join(delim)).join('\r\n');
  res.setHeader('Content-Type','text/csv; charset=utf-8');
  res.setHeader('Content-Disposition','attachment; filename="'+tpl.filename+'"');
  res.send(csv);
});

// ── GET export item prices sebagai file CSV — download langsung dari server ──
// Menggunakan endpoint server-side agar tidak ada blob/data: URI insecure warning di browser HTTP
router.get('/item-prices/export', requireAuth, async (req,res) => {
  try {
    const prices = await query(`SELECT * FROM item_prices ORDER BY item_code`);
    const headers = ['ItemCode','ItemName','UOM','Currency','Price','Hedging','Landed',
                     'Keterangan','LooseTubeQty','FiberPerTubeQty','MaterialType','QtyConversion','UOMConversion'];
    const delim = ';'; // delimiter titik koma agar Excel Indonesia tidak salah baca
    const esc = v => '"' + String(v==null?'':v).replace(/"/g,'""') + '"';
    const rows = [headers.map(esc).join(delim)];
    prices.forEach(p => {
      rows.push([p.item_code,p.item_name,p.uom,p.currency,p.price,p.hedging,p.landed,
                 p.keterangan,p.loose_tube_qty,p.fiber_per_tube_qty,p.material_type||'other',
                 p.qty_conversion||'',p.uom_conversion||'']
        .map(esc).join(delim));
    });
    const csv = '﻿' + rows.join('\r\n'); // BOM UTF-8 untuk Excel
    const date = new Date().toISOString().slice(0,10);
    res.setHeader('Content-Type','text/csv; charset=utf-8');
    res.setHeader('Content-Disposition',`attachment; filename="item_price_export_${date}.csv"`);
    res.send(csv);
  } catch(e) { res.status(500).json({error:e.message}); }
});

// ── GET all price logs — item_name diambil dari item_prices ──
router.get('/price-logs', requireAuth, async (req,res) => {
  try {
    const logs = await query(`SELECT pl.*, ip.item_name FROM item_price_logs pl
      LEFT JOIN item_prices ip ON ip.item_code = pl.item_code
      ORDER BY pl.id DESC LIMIT 500`);
    res.json(logs);
  } catch(e) { res.status(500).json({error:e.message}); }
});

module.exports = router;
