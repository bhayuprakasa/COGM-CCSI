-- Koreksi scrap Master BOM hasil import lama: pecahan (0.05) -> persen (5).
-- Aman dijalankan ulang: hanya baris dengan 0 < scrap < 1 yang diubah (nilai yang sudah persen tidak tersentuh).
-- Cakupan: hanya MBOM-0001 & MBOM-0002 hasil import (created_by = 'import').
-- Total Qty TIDAK diubah (nilainya sudah benar); hanya kolom scrap.
-- LANGKAH: backup dulu (npm run backup) -> jalankan blok 1 (cek) -> blok 2 (ubah) -> blok 3 (verifikasi).

-- 1) CEK: baris yang akan diubah
SELECT m.bomid, g.machine_line, l.item_code, l.scrap AS scrap_lama, ROUND(l.scrap*100, 6) AS scrap_baru
FROM masterbom_lines l
JOIN masterbom_groups g ON g.id = l.group_id
JOIN masterbom m        ON m.id = g.masterbom_id
WHERE m.bomid IN ('MBOM-0001','MBOM-0002') AND m.created_by = 'import'
  AND l.scrap > 0 AND l.scrap < 1;

-- 2) UBAH
UPDATE masterbom_lines l
JOIN masterbom_groups g ON g.id = l.group_id
JOIN masterbom m        ON m.id = g.masterbom_id
SET l.scrap = ROUND(l.scrap*100, 6)
WHERE m.bomid IN ('MBOM-0001','MBOM-0002') AND m.created_by = 'import'
  AND l.scrap > 0 AND l.scrap < 1;

-- 3) VERIFIKASI: selisih harus ~0 untuk semua baris (qty*factor*(1+scrap/100) = total_qty)
SELECT m.bomid, l.item_code, l.scrap, l.total_qty,
       ROUND(l.qty*l.factor*(1+l.scrap/100) + l.scrap_fix - l.total_qty, 6) AS selisih
FROM masterbom_lines l
JOIN masterbom_groups g ON g.id = l.group_id
JOIN masterbom m        ON m.id = g.masterbom_id
WHERE m.bomid IN ('MBOM-0001','MBOM-0002') AND l.scrap > 0
HAVING ABS(selisih) > 0.001;   -- hasil kosong = semua cocok
