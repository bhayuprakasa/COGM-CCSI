// routes/bom_excel.js
// Parser file Excel BoM (.xls / .xlsx) -> struktur Master BOM.
// Satu file boleh berisi banyak sheet BoM (mis. Subduct 40-33, 40-34, ...); tiap sheet jadi satu Master BOM.
// Layout dibaca berdasarkan label/judul (bukan nomor baris), jadi tahan terhadap beda jumlah baris antar file.
'use strict';
const XLSX = require('xlsx');

const num = v => {
  // Sel Excel sudah bertipe angka; teks ("0,05" / "5%") dijaga-jaga agar tidak jadi NaN
  if (typeof v === 'number') return isFinite(v) ? v : 0;
  let t = String(v ?? '').trim().replace(/\s/g, '');
  if (!t) return 0;
  const pct = t.endsWith('%');
  if (pct) t = t.slice(0, -1);
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  const n = parseFloat(t);
  return isFinite(n) ? (pct ? n / 100 : n) : 0;
};
const str = v => (v == null ? '' : String(v).trim());
// 2.0 -> "2" (untuk buffer_qty / fiber_qty yang disimpan sebagai teks)
const numStr = v => (str(v) === '' ? '' : String(num(v)));

// Parse satu sheet (array of rows) -> objek hasil. Return null jika sheet bukan sheet BoM.
function parseSheet(rows, kind) {
  // 1) Cari header tabel "Material Name | Material Code | ..." (maks 25 baris pertama)
  let hIdx = -1;
  const col = {};
  for (let i = 0; i < Math.min(rows.length, 25); i++) {
    const r = rows[i].map(c => str(c).toLowerCase());
    if (r[0] === 'material name' && r.includes('material code')) {
      hIdx = i;
      r.forEach((c, ci) => { if (c) col[c] = ci; });
      break;
    }
  }
  if (hIdx < 0) return null;

  const out = { description: '', buffer_qty: '', fiber_qty: '', fiber_cnt: '', groups: [],
                zero: 0, noCode: [], warns: [], errors: [] };
  const cCode = col['material code'];
  const cUnit = col['unit'] ?? col['uom'];
  const cScrap = col['scrap amount'], cQty = col['qty'], cFac = col['factor'];
  const cTot = col['total qty'], cFix = col['fixed scrap'];
  if (cQty === undefined || cFac === undefined) {
    out.errors.push('Kolom Qty / Factor tidak ditemukan');
    return out;
  }

  // 2) Info produk dari baris di atas header: nilai = sel terisi pertama setelah label
  const firstVal = r => { for (let k = 1; k < r.length; k++) if (str(r[k]) !== '') return r[k]; return ''; };
  for (let i = 0; i < hIdx; i++) {
    const lbl = str(rows[i][0]).toLowerCase();
    if (lbl === 'product name') out.description = str(firstVal(rows[i]));
    else if (lbl === 'loose tube qty') out.buffer_qty = numStr(firstVal(rows[i]));
    else if (lbl.replace(/\s/g, '').startsWith('fiber/tube')) out.fiber_qty = numStr(firstVal(rows[i]));
    // Customer / Project / Est. Qty sengaja tidak dibaca (tidak diimpor)
  }
  if (!out.description) { out.errors.push('"Product name" tidak ditemukan'); return out; }

  // 3) Baca baris material. Baris sebelum judul pertama = FIBER (kabel) / PIPE LINE (duct)
  const groups = [{ machine_line: kind === 'cable' ? 'FIBER' : 'PIPE LINE', lines: [] }];
  let cur = groups[0], mismatch = 0;
  for (let i = hIdx + 1; i < rows.length; i++) {
    const r = rows[i];
    const name = str(r[0]), code = str(r[cCode]);
    if (!name && !code) continue;
    const noNums = str(cUnit !== undefined ? r[cUnit] : '') === '' && str(r[cQty]) === '';
    if (name && !code) {
      const outside = name.replace(/\(.*?\)/g, '');   // bagian dalam kurung diabaikan
      // Judul dikenali dari nama machine line umum (huruf besar/kecil bebas, sel Unit/Qty boleh terisi),
      // mis. "Buffering (Tube 2.2mm)". Tanpa ini item Buffering ikut masuk ke grup sebelumnya (Colouring).
      const isKnownLine = /^\s*(colou?ring|buffering|loose\s*tube|stranding|sz\s*stranding|rigid\s*strander|jacketing|sheathing|armou?ring|pipe\s*line)\b/i.test(outside);
      // Selain itu: judul = huruf besar semua dan baris tanpa angka (Unit & Qty kosong)
      const isUpperTitle = noNums && /[A-Za-z]/.test(outside) && outside === outside.toUpperCase();
      if (isKnownLine || isUpperTitle) {
        // "(Tube 1.9mm)" -> "[Tube 1.9mm]" agar konsisten dengan nama machine line lama
        cur = { machine_line: name.replace(/\(/g, '[').replace(/\)/g, ']').replace(/\s+/g, ' ').trim(), lines: [] };
        groups.push(cur);
      } else out.noCode.push(name);      // sub-judul tanpa kode, mis. "Plastic Filler 1.9 mm"
      continue;
    }
    if (!code) { out.noCode.push(name); continue; }   // mis. alternatif tipe fiber tanpa kode

    const factor = num(r[cFac]);
    const fileTotal = cTot !== undefined ? num(r[cTot]) : 0;
    if (factor === 0 || (cTot !== undefined && fileTotal === 0)) { out.zero++; continue; } // nilai 0 tidak dimasukkan
    const qty = num(r[cQty]);
    // Scrap Excel = pecahan (0.05); sistem menyimpan persen (5). Dibulatkan 6 desimal agar tidak jadi 5.000000000000001
    // Beberapa sheet (mis. Microduct) header "Scrap Amount" bergeser 1 kolom dari datanya: bila selnya kosong,
    // pakai kolom tepat sebelum Qty (selama bukan kolom Fixed Scrap).
    let scrapRaw = cScrap !== undefined ? r[cScrap] : '';
    if (str(scrapRaw) === '' && cScrap !== undefined && cQty - 1 > cScrap && cQty - 1 !== cFix) scrapRaw = r[cQty - 1];
    const scrap = Math.round(num(scrapRaw) * 100 * 1e6) / 1e6;
    const scrapFix = cFix !== undefined ? num(r[cFix]) : 0;
    const total = qty * factor * (1 + scrap / 100) + scrapFix;   // rumus sama dengan form Master BOM
    if (cTot !== undefined && Math.abs(total - fileTotal) > 1e-3 * Math.max(1, fileTotal)) mismatch++;
    cur.lines.push({ item_code: code, item_name: name, uom: cUnit !== undefined ? str(r[cUnit]) : '',
                     qty, scrap, scrap_fix: scrapFix, factor, total_qty: total });
  }
  if (mismatch) out.warns.push(`${mismatch} baris: Total Qty di file berbeda dari hitungan sistem (dipakai hitungan sistem)`);

  // 4) Validasi tipe menu vs isi sheet
  const hasCableSec = groups.some(g => /^(COLOURING|BUFFERING|STRANDING)/.test(g.machine_line));
  if (kind === 'cable' && out.buffer_qty === '' && out.fiber_qty === '') {
    out.errors.push('Bukan format BoM Kabel (Loose Tube Qty / Fiber per Tube tidak ditemukan) — coba menu BoM Duct');
    return out;
  }
  if (kind === 'duct' && hasCableSec) {
    out.errors.push('Terdeteksi COLOURING/BUFFERING/STRANDING (BoM Kabel) — gunakan menu BoM Kabel');
    return out;
  }

  // 5) Kabel: item fiber (group FIBER) digabung ke COLOURING sebagai baris pertama
  const fiber = groups[0].machine_line === 'FIBER' ? groups[0] : null;
  if (kind === 'cable' && fiber && fiber.lines.length) out.fiber_cnt = fiber.lines[0].item_code;
  const colour = groups.find(g => /^COLOURING/.test(g.machine_line));
  if (fiber && colour && fiber !== colour) { colour.lines = fiber.lines.concat(colour.lines); groups.splice(0, 1); }
  out.groups = groups.filter(g => g.lines.length).map(g => ({
    machine_line: g.machine_line, machine_id: '', kap_id: '', speed: 1, kapPct: 100, dlLot: 1, fohLot: 1,
    lines: g.lines, dlfohLines: [],
  }));
  if (!out.groups.length) out.errors.push('Tidak ada baris material yang valid');
  return out;
}

// Parse seluruh workbook -> array hasil (satu per sheet BoM). Sheet lain (Price List, Item, DL-FOH) diabaikan.
function parseWorkbook(buffer, kind) {
  const wb = XLSX.read(buffer, { type: 'buffer' });
  const results = [];
  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name];
    // header:1 -> array of arrays; defval:'' -> sel kosong tetap ada agar indeks kolom konsisten
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' });
    if (rows.length > 300) continue;            // sheet besar (Price List) bukan sheet BoM
    const res = parseSheet(rows, kind);
    if (res) { res.sheet = name; results.push(res); }
  }
  return results;
}

module.exports = { parseWorkbook };
