import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type {
  DbPoRecord,
  GoodsReceiptRecord,
  LogisticRecord,
  MasterSowItem,
  ProcurementRecord,
  SpkRecord,
} from '../../lib/types';
import { formatDateShort, formatRupiah } from './format';

export const COMPANY_LOGO_PATH = '/assets/aistudio/clx_launcher_icon_7f548a42.jpeg';

function formatDocDateSlash(isoOrStr: string): string {
  if (!isoOrStr) return '-';
  const d = new Date(isoOrStr);
  if (Number.isNaN(d.getTime())) return isoOrStr;
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

async function loadLogoDataUrl(): Promise<string | null> {
  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Logo load failed'));
      img.src = COMPANY_LOGO_PATH;
    });
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || 256;
    canvas.height = img.naturalHeight || 256;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0);
    return canvas.toDataURL('image/jpeg', 0.92);
  } catch {
    return null;
  }
}

async function renderCompanyHeader(
  doc: jsPDF,
  documentTitle: string,
  documentNumber: string,
  documentDate: string
): Promise<number> {
  const logoData = await loadLogoDataUrl();

  // Industrial Blue top accent bar
  doc.setFillColor(15, 76, 129);
  doc.rect(0, 0, 210, 8, 'F');

  if (logoData) {
    doc.addImage(logoData, 'JPEG', 14, 14, 18, 18);
  }

  const textStartX = logoData ? 36 : 14;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('PT. Connectivity Leads eXcellence', textStartX, 20);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text('Jakarta Office: Jl. M. Ali 2 No. 19 RT 007 RW 004, Tanah Baru, Beji, Kota Depok, Jawa Barat', textStartX, 25);
  doc.text('Email: clx.central@gmail.com | Services: EV Charging & Battery Swapping Infrastructure', textStartX, 29.5);

  // Right-aligned document badge box
  doc.setFillColor(239, 245, 251);
  doc.setDrawColor(215, 227, 240);
  doc.roundedRect(132, 13, 64, 21, 2, 2, 'FD');

  doc.setTextColor(15, 76, 129);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(documentTitle, 164, 19.5, { align: 'center' });

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(8.5);
  doc.text(documentNumber, 164, 25.5, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(71, 85, 105);
  doc.text(`Tanggal: ${formatDateShort(documentDate)}`, 164, 30.5, { align: 'center' });

  doc.setDrawColor(226, 232, 240);
  doc.line(14, 38, 196, 38);

  return 44;
}

function renderSignatures(doc: jsPDF, finalY: number, leftTitle: string, rightTitle: string) {
  const y = Math.min(finalY + 14, 245);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(51, 65, 85);

  doc.text(leftTitle, 38, y, { align: 'center' });
  doc.text(rightTitle, 162, y, { align: 'center' });

  doc.setDrawColor(148, 163, 184);
  doc.line(16, y + 22, 60, y + 22);
  doc.line(140, y + 22, 184, y + 22);

  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text('Tanda Tangan & Stempel', 38, y + 27, { align: 'center' });
  doc.text('Tanda Tangan & Persetujuan', 162, y + 27, { align: 'center' });

  // Footer
  doc.setFontSize(7.5);
  doc.text(
    `Dicetak melalui CLX SCM E2E Monitoring System · ${new Date().toLocaleString('id-ID')}`,
    14,
    287
  );
}

export async function generateSpkPdf(
  spk: SpkRecord,
  sowRows: MasterSowItem[] = []
): Promise<void> {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const logoData = await loadLogoDataUrl();

  // Header: PT. Connectivity Leads eXcellence
  if (logoData) {
    doc.addImage(logoData, 'JPEG', 14, 10, 18, 18);
  }
  const textX = logoData ? 36 : 14;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42);
  doc.text('PT. Connectivity Leads eXcellence', textX, 16);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(
    'Jakarta Office: Jl. M. Ali 2 No. 19 RT 007 RW 004, Tanah Baru, Beji, Kota Depok, Jawa Barat',
    textX,
    21
  );
  doc.text(
    'Email: clx.central@gmail.com | Services: EV Charging & Battery Swapping Infrastructure',
    textX,
    25.5
  );

  // Header blue divider rule
  doc.setDrawColor(30, 64, 175);
  doc.setLineWidth(0.6);
  doc.line(14, 31, 196, 31);
  doc.setLineWidth(0.2);

  // Subtle outer box around SPK title & status badge matching template
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(14, 34, 182, 23, 1.5, 1.5, 'FD');

  // Title Left
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(15, 76, 129);
  doc.text('SURAT PERINTAH KERJA (SPK)', 18, 41.5);

  doc.setFontSize(8.2);
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.text('No. Dokumen: ', 18, 48.5);
  const noPrefixW = doc.getTextWidth('No. Dokumen: ');
  doc.setTextColor(15, 76, 129);
  doc.text(spk.noSpk, 18 + noPrefixW, 48.5);
  const noValW = doc.getTextWidth(spk.noSpk);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(51, 65, 85);
  doc.text(`  |  Tanggal: Jakarta, ${formatDocDateSlash(spk.tglSpk)}`, 18 + noPrefixW + noValW, 48.5);

  // Status & Category Box Right
  const isApproved = spk.approvalCso === 'Approved';
  const isRejected = spk.approvalCso === 'Rejected';
  if (isApproved) {
    doc.setFillColor(240, 253, 244);
    doc.setDrawColor(22, 163, 74);
  } else if (isRejected) {
    doc.setFillColor(254, 242, 242);
    doc.setDrawColor(220, 38, 38);
  } else {
    doc.setFillColor(255, 251, 235);
    doc.setDrawColor(217, 119, 6);
  }
  doc.roundedRect(128, 35.5, 66, 20, 1.2, 1.2, 'FD');

  const sowLabel = (spk.jenisSow || (spk.tipeSpk === 'Cons' ? 'INSTALASI EVC' : 'SURVEY')).toUpperCase();
  const kategoriLabel =
    spk.tipeSpk === 'Cons' ? `KATEGORI: ${spk.metodeSpk.toUpperCase()}` : 'KATEGORI: SURVEY';

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.1);
  doc.setTextColor(15, 76, 129);
  doc.text(`SPK PROJECT • ${sowLabel}`, 161, 40, { align: 'center' });

  doc.setFontSize(7.1);
  doc.setTextColor(30, 58, 138);
  doc.text(kategoriLabel, 161, 44.2, { align: 'center' });

  doc.setFontSize(6.8);
  doc.setTextColor(71, 85, 105);
  doc.text('STATUS DOKUMEN', 161, 48.6, { align: 'center' });

  doc.setFontSize(7.6);
  doc.setTextColor(
    isApproved ? 21 : isRejected ? 185 : 180,
    isApproved ? 128 : isRejected ? 28 : 83,
    isApproved ? 61 : isRejected ? 28 : 9
  );
  doc.text(`${spk.approvalCso.toUpperCase()} BY CSO`, 161, 53, { align: 'center' });

  // Metadata 4x4 Table
  const pekerjaanLabel =
    spk.tipeSpk === 'Cons' ? `Construction (${spk.metodeSpk})` : 'Survey';
  const mitraDisplay = spk.kontakMitra ? `${spk.mitra} (${spk.kontakMitra})` : spk.mitra;
  const kontakClxRaw =
    spk.kontakClx || 'Wikantiyoso S. (0878-8855-0300)\nHartono (0818-0690-9317)';
  const kontakClxFormatted = `: ${kontakClxRaw.split('\n').join('\n  ')}`;

  autoTable(doc, {
    startY: 60,
    theme: 'grid',
    styles: {
      fontSize: 8.2,
      cellPadding: 2.3,
      lineColor: [203, 213, 225],
      lineWidth: 0.25,
      textColor: [15, 23, 42],
    },
    columnStyles: {
      0: { cellWidth: 28, fontStyle: 'bold', fillColor: [248, 250, 252], textColor: [51, 65, 85] },
      1: { cellWidth: 62 },
      2: { cellWidth: 28, fontStyle: 'bold', fillColor: [248, 250, 252], textColor: [51, 65, 85] },
      3: { cellWidth: 64 },
    },
    body: [
      ['Proyek', `: ${spk.proyek || '-'}`, 'No. Work Order', `: ${spk.noWoCustomer || '-'}`],
      ['Pekerjaan', `: ${pekerjaanLabel}`, 'Mitra / PIC', `: ${mitraDisplay}`],
      ['Wilayah / Lokasi', `: ${spk.wilayah || '-'}`, 'Jenis SOW', `: ${spk.jenisSow || '-'}`],
      ['Jumlah Site', ': 1 Site (Terlampir di bawah)', 'Kontak CLX', kontakClxFormatted],
    ],
    didParseCell(data) {
      if ((data.row.index === 0 || data.row.index === 1 || data.row.index === 2 || data.row.index === 3) && (data.column.index === 1 || data.column.index === 3)) {
        if (data.row.index <= 2) data.cell.styles.fontStyle = 'bold';
      }
    },
  });

  let nextY =
    ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 95) + 7;

  // Section 1: RUANG LINGKUP PEKERJAAN (SCOPE OF WORK)
  doc.setFillColor(15, 76, 129);
  doc.rect(14, nextY - 3.8, 1.4, 4.8, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 76, 129);
  doc.text('1. RUANG LINGKUP PEKERJAAN (SCOPE OF WORK)', 17.5, nextY);

  const sowTableBody =
    sowRows.length > 0
      ? sowRows.map((item, idx) => [
          item.no || idx + 1,
          item.deskripsiPekerjaan,
          item.targetPenyelesaian,
        ])
      : [
          [
            1,
            spk.catatan || `Pelaksanaan pekerjaan ${spk.jenisSow || spk.tipeSpk} sesuai BOQ & standar CLX`,
            'Sesuai jadwal proyek',
          ],
        ];

  autoTable(doc, {
    startY: nextY + 3,
    theme: 'grid',
    headStyles: {
      fillColor: [30, 58, 95],
      textColor: 255,
      fontSize: 8,
      fontStyle: 'bold',
      halign: 'center',
    },
    styles: {
      fontSize: 8,
      cellPadding: 2.6,
      lineColor: [203, 213, 225],
      lineWidth: 0.25,
      textColor: [15, 23, 42],
      valign: 'middle',
    },
    columnStyles: {
      0: { cellWidth: 12, halign: 'center' },
      1: { cellWidth: 124 },
      2: { cellWidth: 46, halign: 'center', fontStyle: 'bold' },
    },
    head: [['NO', 'URAIAN PEKERJAAN (SOW)', 'TARGET\nPENYELESAIAN']],
    body: sowTableBody,
  });

  nextY =
    ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 190) + 7;

  if (nextY > 235) {
    doc.addPage();
    nextY = 20;
  }

  // Section 2: DAFTAR LOKASI PEKERJAAN (SITE LIST)
  doc.setFillColor(15, 76, 129);
  doc.rect(14, nextY - 3.8, 1.4, 4.8, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 76, 129);
  doc.text('2. DAFTAR LOKASI PEKERJAAN (SITE LIST)', 17.5, nextY);

  const hasValidMaps = Boolean(spk.linkMaps && /^https?:\/\//i.test(spk.linkMaps));

  autoTable(doc, {
    startY: nextY + 3,
    theme: 'grid',
    headStyles: {
      fillColor: [30, 58, 95],
      textColor: 255,
      fontSize: 7.5,
      fontStyle: 'bold',
      halign: 'center',
    },
    styles: {
      fontSize: 7.8,
      cellPadding: 2.5,
      lineColor: [203, 213, 225],
      lineWidth: 0.25,
      textColor: [15, 23, 42],
      valign: 'middle',
    },
    columnStyles: {
      0: { cellWidth: 10, halign: 'center' },
      1: { cellWidth: 44, fontStyle: 'bold' },
      2: { cellWidth: 24, halign: 'center' },
      3: { cellWidth: 34, halign: 'center' },
      4: { cellWidth: 24, halign: 'center' },
      5: { cellWidth: 26, halign: 'center' },
      6: { cellWidth: 20, halign: 'center', textColor: [15, 76, 129], fontStyle: 'bold' },
    },
    head: [['NO', 'SITE NAME', 'CHARGER', 'WO NUMBER', 'PROVINCE', 'PIC + CONTACT', 'MAPS']],
    body: [
      [
        '1',
        spk.namaLokasi || spk.siteId,
        spk.tipeCharger || '-',
        spk.noWoCustomer || '-',
        spk.wilayah || '-',
        spk.picSite || '-',
        hasValidMaps ? 'Buka Peta' : '-',
      ],
    ],
    didDrawCell(data) {
      if (data.section === 'body' && data.column.index === 6 && hasValidMaps && spk.linkMaps) {
        doc.link(data.cell.x, data.cell.y, data.cell.width, data.cell.height, {
          url: spk.linkMaps,
        });
      }
    },
  });

  nextY =
    ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 230) + 10;

  // Catatan Pelaksanaan & Signatures block (keep together on page 2 if near bottom)
  if (nextY > 215) {
    doc.addPage();
    nextY = 18;
  }

  const catatanNote =
    'Catatan Pelaksanaan: Pelaksana wajib mematuhi standar keselamatan kerja (K3), melampirkan dokumentasi foto progres & BAST setelah pekerjaan selesai, serta berkoordinasi dengan tim Vendor Management & Project PT. Connectivity Leads eXcellence.' +
    (spk.catatan ? ` Catatan khusus: ${spk.catatan}` : '');

  doc.setFillColor(239, 246, 255);
  doc.setDrawColor(191, 219, 254);
  const noteLines = doc.splitTextToSize(catatanNote, 174) as string[];
  const boxH = Math.max(12, noteLines.length * 4.2 + 5);
  doc.roundedRect(14, nextY, 182, boxH, 1.5, 1.5, 'FD');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(30, 58, 138);
  doc.text(noteLines, 18, nextY + 5.5);

  const sigStartY = nextY + boxH + 6;
  autoTable(doc, {
    startY: sigStartY,
    theme: 'grid',
    styles: {
      fontSize: 8,
      cellPadding: 3,
      lineColor: [203, 213, 225],
      lineWidth: 0.25,
      halign: 'center',
      textColor: [15, 23, 42],
    },
    headStyles: {
      fillColor: [248, 250, 252],
      textColor: [30, 58, 95],
      fontStyle: 'bold',
    },
    columnStyles: {
      0: { cellWidth: 60.6 },
      1: { cellWidth: 60.7 },
      2: { cellWidth: 60.7 },
    },
    head: [['PELAKSANA PEKERJAAN', 'DIPERIKSA OLEH', 'DISETUJUI OLEH']],
    body: [
      [
        'Mitra / Kontraktor',
        'PT. Connectivity Leads eXcellence',
        'PT. Connectivity Leads eXcellence',
      ],
      ['\n\n\n', '\n\n\n', '\n\n\n'],
      [
        `${spk.mitra}\nTelp: ${spk.kontakMitra || '-'}`,
        'Vendor Management\nVendor Management',
        'Chief Services Officer\nChief Services Officer (CSO)',
      ],
    ],
    didParseCell(data) {
      if (data.section === 'body' && data.row.index === 0) {
        data.cell.styles.textColor = [100, 116, 139];
        data.cell.styles.fontSize = 7.5;
      }
      if (data.section === 'body' && data.row.index === 2) {
        data.cell.styles.fontStyle = 'bold';
        data.cell.styles.fontSize = 8;
      }
    },
  });

  // Page Footers
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.line(14, 281, 196, 281);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `PT. Connectivity Leads eXcellence  |  SPK Ref: ${spk.noSpk}  |  Kategori: ${spk.metodeSpk}  |  Status: ${spk.approvalCso.toUpperCase()} BY CSO`,
      14,
      286
    );
    doc.text(`Halaman ${p} dari ${totalPages}`, 196, 286, { align: 'right' });
  }

  const safeFilename = spk.noSpk.replace(/[^a-zA-Z0-9_-]/g, '_');
  doc.save(`${safeFilename}.pdf`);
}

export async function generatePoPdf(
  po: DbPoRecord,
  lineItems: ProcurementRecord[]
): Promise<void> {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const startY = await renderCompanyHeader(doc, 'PURCHASE ORDER (PO)', po.noPo, po.tglPo);

  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text(`Kepada Vendor: ${po.vendor}`, 14, startY);
  doc.text(`Referensi SPK: ${po.noSpk} | Site ID: ${po.siteId}`, 14, startY + 5);
  doc.text(`Lokasi Project: ${po.namaLokasi}`, 14, startY + 10);
  doc.text(`Kategori: ${po.kategoriKebutuhan} | Termin: ${po.termin}`, 14, startY + 15);

  autoTable(doc, {
    startY: startY + 21,
    theme: 'grid',
    headStyles: { fillColor: [15, 76, 129], textColor: 255, fontSize: 8.5 },
    styles: { fontSize: 8.5, cellPadding: 2.5 },
    head: [['No', 'Kode', 'Nama Material / Jasa', 'UoM', 'Qty', 'Harga Satuan', 'Total Harga']],
    body: lineItems.map((item, idx) => [
      idx + 1,
      item.kodeMaterial,
      `${item.namaMaterial}\n${item.spec}`,
      item.uom,
      item.qty,
      formatRupiah(item.hargaSatuan),
      formatRupiah(item.totalHarga),
    ]),
  });

  const tableEndY =
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 150;

  autoTable(doc, {
    startY: tableEndY + 4,
    margin: { left: 115 },
    theme: 'plain',
    styles: { fontSize: 9, cellPadding: 2 },
    body: [
      ['Subtotal PO', formatRupiah(po.totalNilaiPo)],
      ['PPN 11%', formatRupiah(po.ppn11)],
      ['Grand Total (Inc. PPN)', formatRupiah(po.grandTotal)],
    ],
    didParseCell(data) {
      if (data.row.index === 2) {
        data.cell.styles.fontStyle = 'bold';
        data.cell.styles.textColor = [15, 76, 129];
      }
      if (data.column.index === 1) {
        data.cell.styles.halign = 'right';
      }
    },
  });

  const summaryEndY =
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 185;
  renderSignatures(doc, summaryEndY, 'Procurement / SCM Div', 'Approval CFO CLX');
  doc.save(`${po.noPo}.pdf`);
}

export async function generateDoPdf(logistic: LogisticRecord): Promise<void> {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const startY = await renderCompanyHeader(
    doc,
    'DELIVERY ORDER (DO)',
    logistic.noDo,
    logistic.tglKirim || new Date().toISOString().slice(0, 10)
  );

  autoTable(doc, {
    startY,
    theme: 'grid',
    headStyles: { fillColor: [15, 76, 129], textColor: 255, fontSize: 9 },
    styles: { fontSize: 9, cellPadding: 3 },
    head: [['Informasi Pengiriman & Delivery Order', 'Detail']],
    body: [
      ['No. Delivery Order (DO)', logistic.noDo],
      ['No. SPK / No. PO', `${logistic.noSpk} / ${logistic.noPo || '-'}`],
      ['Metode SPK', `${logistic.metodeSpk} (${logistic.statusKewajibanKirim})`],
      ['Site ID & Lokasi Tujuan', `${logistic.siteId} — ${logistic.namaLokasi}`],
      ['Ekspedisi / Armada', logistic.ekspedisi || '-'],
      ['No. Resi / Tracking', logistic.noResi || '-'],
      ['Tanggal Kirim', formatDateShort(logistic.tglKirim)],
      ['Estimasi Tiba', formatDateShort(logistic.estimasiTiba)],
      ['Tanggal Tiba Aktual', formatDateShort(logistic.tglTibaAktual)],
      ['Status Pengiriman', logistic.statusPengiriman],
      ['Penerima di Site', logistic.penerimaDiSite || '-'],
      ['Catatan Pengiriman', logistic.catatan || '-'],
    ],
  });

  const lastY =
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 170;
  renderSignatures(doc, lastY, 'Tim Logistik / Ekspedisi', 'Penerima di Site');
  doc.save(`${logistic.noDo.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`);
}

export async function generateGrPdf(gr: GoodsReceiptRecord): Promise<void> {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const startY = await renderCompanyHeader(doc, 'GOODS RECEIPT (GR)', gr.noGr, gr.tglGr);

  autoTable(doc, {
    startY,
    theme: 'grid',
    headStyles: { fillColor: [15, 76, 129], textColor: 255, fontSize: 9 },
    styles: { fontSize: 9, cellPadding: 3 },
    head: [['Detail Berita Acara Penerimaan Barang', 'Keterangan']],
    body: [
      ['No. Goods Receipt', gr.noGr],
      ['Tanggal Penerimaan', formatDateShort(gr.tglGr)],
      ['No. PO / No. DO / No. SPK', `${gr.noPo} / ${gr.noDo} / ${gr.noSpk}`],
      ['Site ID & Lokasi', `${gr.siteId} — ${gr.namaLokasi}`],
      ['Kategori Stok Tujuan', gr.kategoriKebutuhan === 'Material Project' ? 'Stock Material Project' : 'Stock GA'],
      ['Kode & Nama Material', `${gr.kodeMaterial} — ${gr.namaMaterial}`],
      ['Qty PO vs Qty Diterima', `${gr.qtyDiterima} ${gr.uom} (dari PO ${gr.qtyPo} ${gr.uom})`],
      ['Status Penerimaan', gr.statusPenerimaan],
      ['Penerima (Logistik)', gr.penerimaLogistik],
      ['Catatan QC / Penerimaan', gr.catatan || '-'],
    ],
  });

  const lastY =
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 170;
  renderSignatures(doc, lastY, 'Penerima (Logistik)', 'Mengetahui (SCM Lead)');
  doc.save(`${gr.noGr}.pdf`);
}
