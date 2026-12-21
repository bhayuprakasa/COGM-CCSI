#!/usr/bin/env python3
"""
Import Master BOM dari file Excel BoM (format "BILL OF MATERIAL") ke data/cogm.json.

Usage:
  python3 scripts/import_masterbom_excel.py <file1.xls> [file2.xlsx ...]            # dry-run (tidak menulis)
  python3 scripts/import_masterbom_excel.py --write <file1.xls> [file2.xlsx ...]    # tulis ke cogm.json
Lalu jalankan `node scripts/migrate.js` untuk push ke MySQL.

Dependensi: openpyxl (.xlsx), xlrd (.xls)  ->  pip install openpyxl xlrd

Format sheet yang dikenali (dicari otomatis, bukan posisi baris tetap):
  - Sel A berisi "BILL OF MATERIAL"           -> penanda sheet BoM
  - "Product name"   -> disimpan ke field description (field product sudah ditiadakan)
  - "Loose Tube Qty" -> buffer_qty,  "Fiber /Tube" -> fiber_qty
  - Baris header tabel: Material name | Material Code | Unit | Scrap Amount | Qty | Factor | Total Qty
  - Baris judul HURUF BESAR (COLOURING, BUFFERING (Tube 1.9mm), ...) = awal machine line (group)
  - Baris sebelum judul pertama (fiber natural) = FIBER, digabung ke group COLOURING
Aturan:
  - Customer & project TIDAK diimpor.
  - Baris tanpa kode material (judul sub-bagian / alternatif fiber) dilewati.
  - Baris dengan factor atau total qty = 0 dilewati.
  - Item yang belum ada di master item hanya diberi peringatan (tidak dibuat otomatis).
"""
import sys, os, json, re, random, time
from datetime import datetime

COGM_JSON = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "cogm.json")


# ── Helper kecil ─────────────────────────────────────────────────────────────
def now_str():
    return datetime.now().strftime("%d/%m/%Y %H.%M.%S")

def num(v, default=0.0):
    """Konversi ke float; kosong/teks non-angka -> default."""
    try:
        return float(v) if v not in (None, "") else default
    except (ValueError, TypeError):
        return default

def txt(v):
    """Konversi sel ke string rapi (float bulat 1.0 -> '1')."""
    if v is None:
        return ""
    if isinstance(v, float) and v == int(v):
        return str(int(v))
    return str(v).strip()

def fmt_qty(v):
    """Angka untuk buffer_qty/fiber_qty: 2.0 -> '2'."""
    return txt(v)


# ── Baca workbook (.xls via xlrd, .xlsx via openpyxl) -> {nama_sheet: [[sel,...],...]} ──
def read_sheets(path):
    ext = os.path.splitext(path)[1].lower()
    sheets = {}
    if ext == ".xls":
        import xlrd
        wb = xlrd.open_workbook(path)
        for ws in wb.sheets():
            # Sheet besar (Price List dsb.) tidak perlu dibaca penuh; BoM selalu kecil.
            if ws.nrows <= 300:
                sheets[ws.name] = [ws.row_values(r) for r in range(ws.nrows)]
    else:
        import openpyxl
        wb = openpyxl.load_workbook(path, data_only=True, read_only=True)
        for ws in wb.worksheets:
            if (ws.max_row or 0) <= 300:
                sheets[ws.title] = [list(r) for r in ws.iter_rows(values_only=True)]
    return sheets


def find_bom_sheet(sheets):
    """Cari sheet yang sel A-nya memuat 'BILL OF MATERIAL' di 5 baris pertama."""
    for name, rows in sheets.items():
        for r in rows[:5]:
            if r and txt(r[0]).upper() == "BILL OF MATERIAL":
                return name, rows
    return None, None


# ── Parser satu sheet BoM ────────────────────────────────────────────────────
def parse_bom(rows, known_items, warn):
    """Return dict master BOM (tanpa id/bomid) atau None bila format tidak dikenali."""
    head = {}          # field header: product name, tube qty, fiber/tube
    col = {}           # peta nama kolom -> indeks, diambil dari baris header tabel
    start = None
    for i, r in enumerate(rows):
        key = txt(r[0]).lower() if r else ""
        if key == "product name":      head["product"] = txt(r[1])
        elif key == "loose tube qty":  head["buffer_qty"] = fmt_qty(r[1])
        elif key.startswith("fiber /tube") or key.startswith("fiber/tube"):
            head["fiber_qty"] = fmt_qty(r[1])
        elif key == "material name":
            for ci, c in enumerate(r):
                col[txt(c).lower()] = ci
            start = i + 1
            break
    if start is None:
        warn("header tabel 'Material name' tidak ditemukan")
        return None
    need = ["material code", "unit", "scrap amount", "qty", "factor", "total qty"]
    miss = [n for n in need if n not in col]
    if miss:
        warn("kolom tidak ada: " + ", ".join(miss))
        return None

    groups = []
    cur = {"machine_line": "FIBER", "lines": []}   # baris sebelum judul pertama = FIBER
    groups.append(cur)
    skipped = {"tanpa_kode": [], "nol": []}

    for r in rows[start:]:
        r = list(r) + [""] * 10                    # pad agar akses indeks aman
        name = txt(r[0])
        code = txt(r[col["material code"]])
        if not name and not code:
            continue
        # Judul section: huruf besar, tanpa kode & tanpa angka di kolom lain
        if name and not code and not txt(r[col["unit"]]) and not txt(r[col["qty"]]):
            # Cek huruf besar hanya pada bagian di luar kurung: "BUFFERING (Tube 1.9mm)" tetap judul
            outside = re.sub(r"\(.*?\)", "", name)
            letters = re.sub(r"[^A-Za-z]", "", outside)
            if letters and outside == outside.upper():
                # "(Tube 1.9mm)" -> "[Tube 1.9mm]" agar konsisten dengan data lama
                label = re.sub(r"\s+", " ", name.replace("(", "[").replace(")", "]")).strip()
                cur = {"machine_line": label, "lines": []}
                groups.append(cur)
            else:
                skipped["tanpa_kode"].append(name)  # mis. "Plastic Filler 1.9 mm"
            continue
        if not code:
            skipped["tanpa_kode"].append(name)      # mis. alternatif tipe fiber
            continue

        factor = num(r[col["factor"]], 0)
        total  = num(r[col["total qty"]], 0)
        if factor == 0 or total == 0:               # aturan: nilai 0 tidak dimasukkan
            skipped["nol"].append(code)
            continue
        qty, scrap_frac = num(r[col["qty"]]), num(r[col["scrap amount"]])
        # Sanity check: total harusnya = qty * factor * (1 + scrap) (scrap di Excel = pecahan)
        if abs(qty * factor * (1 + scrap_frac) - total) > 1e-6 * max(1, total):
            warn(f"total qty {code} tidak sama qty*factor*(1+scrap) -> pakai nilai file")
        scrap = round(scrap_frac * 100, 6)   # sistem menyimpan scrap sebagai PERSEN (5 = 5%), bukan pecahan
        if code not in known_items:
            warn(f"item {code} belum ada di master item")
        cur["lines"].append({
            "item_code": code, "item_name": name, "uom": txt(r[col["unit"]]),
            "qty": qty, "scrap": scrap, "scrap_fix": 0, "factor": factor, "total_qty": total,
        })

    groups = [g for g in groups if g["lines"]]      # buang group kosong
    if not groups:
        warn("tidak ada baris material")
        return None
    # Default parameter mesin: tidak ada di file, dilengkapi manual lewat UI
    for g in groups:
        g.update({"machine_id": "", "kap_id": "", "speed": 1, "kapPct": 100,
                  "dlLot": 1, "fohLot": 1, "dlfohLines": []})
    fiber = next((g for g in groups if g["machine_line"] == "FIBER"), None)
    fiber_cnt = fiber["lines"][0]["item_code"] if fiber else ""   # simpan sebelum digabung
    # Aturan: fiber digabung ke group COLOURING (fiber jadi baris pertama), bukan group sendiri
    colour = next((g for g in groups if g["machine_line"].upper().startswith("COLOURING")), None)
    if fiber and colour:
        colour["lines"] = fiber["lines"] + colour["lines"]
        groups.remove(fiber)
    return {
        "product": "",                               # field product ditiadakan
        "description": head.get("product", ""),      # nama produk -> description
        "fiber_cnt": fiber_cnt,
        "buffer_qty": head.get("buffer_qty", ""),
        "fiber_qty": head.get("fiber_qty", ""),
        "groups": groups,
        "_skipped": skipped,
    }


# ── Main ─────────────────────────────────────────────────────────────────────
def main():
    args = sys.argv[1:]
    write = "--write" in args
    files = [a for a in args if not a.startswith("--")]
    if not files:
        print(__doc__)
        sys.exit(1)

    with open(COGM_JSON, "r", encoding="utf-8") as f:
        cogm = json.load(f)
    known_items = {x["code"] for x in cogm.get("items", [])}
    # Deteksi duplikat via description (atau product pada data lama)
    existing = {(m.get("description") or m.get("product") or "").strip().lower()
                for m in cogm.get("masterbom", [])}
    # Nomor urut berikutnya = yang terbesar antara counter dan bomid yang sudah ada
    seq = cogm.setdefault("sequences", {})
    used = [int(m["bomid"].split("-")[-1]) for m in cogm.get("masterbom", [])
            if re.match(r"MBOM-\d+$", m.get("bomid", ""))]
    next_seq = max([seq.get("masterbom", 0)] + used)

    added = []
    for path in files:
        base = os.path.basename(path)
        warns = []
        w = lambda m: warns.append(m)
        try:
            sheets = read_sheets(path)
            sname, rows = find_bom_sheet(sheets)
            if rows is None:
                print(f"❌ {base}: sheet 'BILL OF MATERIAL' tidak ditemukan"); continue
            mb = parse_bom(rows, known_items, w)
        except Exception as e:                       # satu file gagal tidak menghentikan file lain
            print(f"❌ {base}: {e}"); continue
        if mb is None:
            print(f"❌ {base} [{sname}]: dilewati ({'; '.join(warns)})"); continue

        key = mb["description"].strip().lower()
        if key in existing:
            print(f"⏭️  {base}: '{mb['description']}' sudah ada di Master BOM, dilewati"); continue
        existing.add(key)

        next_seq += 1
        bomid = f"MBOM-{next_seq:04d}"
        sk = mb.pop("_skipped")
        mb.update({"id": "MBOMDOC-" + bomid, "bomid": bomid, "product_code": "", "no_spec": "",
                   "template_id": "", "created_by": "import", "created_dt": now_str(),
                   "modified_by": "import", "modified_dt": now_str()})
        added.append(mb)
        print(f"✅ {base} [{sname}] -> {bomid} | {mb['description']} | "
              f"tube={mb['buffer_qty']} fiber/tube={mb['fiber_qty']}")
        for g in mb["groups"]:
            print(f"     {g['machine_line']}: {len(g['lines'])} item")
        if sk["nol"]:        print(f"     dilewati (nilai 0): {len(sk['nol'])} item")
        if sk["tanpa_kode"]: print(f"     dilewati (tanpa kode): {', '.join(sk['tanpa_kode'])}")
        for m in warns:      print(f"     ⚠️  {m}")

    if not added:
        print("\nTidak ada Master BOM baru."); return
    if not write:
        print(f"\n[DRY-RUN] {len(added)} Master BOM siap diimpor. Tambahkan --write untuk menyimpan.")
        return

    cogm.setdefault("masterbom", []).extend(added)
    seq["masterbom"] = next_seq
    tmp = COGM_JSON + ".tmp"                         # tulis ke file sementara lalu ganti (aman bila gagal)
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(cogm, f, ensure_ascii=False, indent=2, default=str)
    os.replace(tmp, COGM_JSON)
    print(f"\n✅ cogm.json diperbarui: masterbom +{len(added)}")
    print("Langkah berikutnya: node scripts/migrate.js   ← push ke MySQL")


if __name__ == "__main__":
    main()
