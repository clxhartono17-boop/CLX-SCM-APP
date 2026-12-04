# CLX SCM E2E Monitoring

Aplikasi monitoring rantai pasok end-to-end (SPK → Procurement/PO → Approval CFO → Logistik/DO → Goods Receipt → Stok) dengan Google Sheets sebagai database.

## Menjalankan

```bash
cp .env.example .env     # isi kredensial Google Sheets dan JWT_SECRET
npm install
npm run dev              # http://localhost:3000
npm test                 # unit test (lib/)
npm run lint             # type-check
npm run build            # build production (Vite + api/index.mjs untuk Vercel)
```

## Environment

| Variabel | Fungsi |
|---|---|
| `GOOGLE_SHEET_ID`, `GOOGLE_CLIENT_EMAIL`, `GOOGLE_PRIVATE_KEY` | Akses service account ke Google Sheet |
| `JWT_SECRET` | Secret sesi login (min. 16 karakter, wajib di production) |
| `SHEETS_CACHE_TTL_MS` | Cache baca Sheets, default 10000, `0` = nonaktif |
| `ENFORCE_APPROVAL_GATES` | `false` untuk mematikan gerbang approval (PO butuh SPK disetujui COO; GR butuh PO disetujui CFO) |

## Traceability

- Menu **Traceability**: pilih No. SPK untuk melihat tahapan SPK → PO → Approval CFO → DO → GR, sisa qty per item, temuan yang perlu tindak lanjut, dan jejak audit.
- Setiap perubahan data (buat/ubah/approve/adjust stok/user) dicatat otomatis ke tab **Audit Log** (dibuat otomatis di Google Sheet): waktu, user, role, aksi, entitas, ID, ringkasan, detail.

## Aturan integritas yang ditegakkan server

- No. SPK / PO / DO / GR / Vendor unik; duplikat ditolak (409).
- Qty GR tidak boleh melebihi sisa qty PO; pengeluaran stok tidak boleh melebihi stok.
- Status PO/GR/pengiriman divalidasi terhadap nilai yang diizinkan.
- Teks yang diawali `= + - @` ditulis sebagai teks (anti formula injection).
- Login dibatasi 8 percobaan / 10 menit per IP+akun.

## Catatan deployment

Rate limiter dan cache bersifat per-instance (Vercel serverless). Untuk beban tinggi gunakan store terpusat (Redis/Upstash).
