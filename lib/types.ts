export type YesNo = 'YA' | 'TIDAK';

export interface UserPermissions {
  scm: boolean;
  ga: boolean;
  procurement: boolean;
  vm: boolean;
  logistic: boolean;
  approvalCOO?: boolean;
  approvalCFO?: boolean;
  configuration?: boolean;
}

export interface AuthUser {
  no: number;
  email: string;
  userName: string;
  role: string;
  active?: boolean;
  permissions: UserPermissions;
}

export interface OtorisasiRecord extends AuthUser {
  password?: string;
}

export interface QuerySite {
  siteId: string;
  epcName: string;
  chargingType: string;
  projectStatus: string;
  locationName: string;
  address: string;
  googleMapUrl?: string;
  province: string;
  city: string;
  bdPic: string;
  ssWoNumber: string;
  consWoNumber: string;
}

export interface MasterSowItem {
  kodePekerjaan: string;
  no: number;
  deskripsiPekerjaan: string;
  targetPenyelesaian: string;
}

export interface MasterItem {
  materialCode: string;
  materialName: string;
  spec: string;
  uom: string;
  type: string;
  price: number;
  category: 'Material Project' | 'GA';
}

export interface MasterDropdown {
  mitra: string[];
  noTlpn: string[];
  chargerType: string[];
  epcName: string[];
  masterSow: string[];
  expedition: string[];
  projectName: string[];
  termin: string[];
}

export interface VendorRecord {
  idVendor: string;
  namaVendor: string;
  kategori: string;
  pic: string;
  noTelp: string;
  email: string;
  statusKontrak: 'Aktif' | 'Akan Berakhir' | 'Non-Aktif';
  tglBerakhirKontrak: string;
  totalSpkAktif: number;
  totalNilaiPo: number;
  ratingSla: number;
  catatan: string;
}

export type TipeSpk = 'Survey' | 'Cons';
export type MetodeSpk = 'Turnkey' | 'CLX' | 'Mandiri' | 'N/A';
export type ApprovalStatus = 'Pending' | 'Approved' | 'Rejected';

export interface SpkRecord {
  noSpk: string;
  tglSpk: string;
  tipeSpk: TipeSpk;
  siteId: string;
  noWoCustomer: string;
  namaLokasi: string;
  tipeCharger: string;
  epcName: string;
  mitra: string;
  nilaiSpk: number;
  approvalCso: ApprovalStatus;
  statusSpk: 'Draft' | 'Aktif' | 'Active' | 'Selesai' | 'Dibatalkan';
  catatan: string;
  linkPdf: string;
  metodeSpk: MetodeSpk;
  proyek?: string;
  wilayah?: string;
  jenisSow?: string;
  kontakMitra?: string;
  kontakClx?: string;
  picSite?: string;
  linkMaps?: string;
  idVendor?: string;
}

export type KategoriKebutuhan = 'Material Project' | 'GA';

export interface ProcurementRecord {
  id: string;
  noPo: string;
  tglPo: string;
  noSpk: string;
  siteId: string;
  namaLokasi: string;
  metodeSpk: MetodeSpk;
  vendor: string;
  kategoriKebutuhan: KategoriKebutuhan;
  kodeMaterial: string;
  namaMaterial: string;
  spec: string;
  uom: string;
  qty: number;
  hargaSatuan: number;
  totalHarga: number;
  termin: string;
  approvalCfo: ApprovalStatus;
  statusPengadaan: 'Draft' | 'Diajukan' | 'Disetujui' | 'Ditolak';
  catatan: string;
}

export interface DbPoRecord {
  noPo: string;
  tglPo: string;
  noSpk: string;
  siteId: string;
  namaLokasi: string;
  vendor: string;
  kategoriKebutuhan: KategoriKebutuhan;
  totalItem: number;
  totalNilaiPo: number;
  ppn11: number;
  grandTotal: number;
  termin: string;
  approvalCfo: ApprovalStatus;
  statusPo: 'Open' | 'Partial GR' | 'Closed' | 'Cancelled';
  linkPdfPo: string;
  catatan: string;
}

export type ReadinessStepStatus = 'Belum Mulai' | 'Proses' | 'Selesai' | 'Kendala';

export interface GaReadinessRecord {
  no: number;
  siteId: string;
  namaLokasi: string;
  kotaProvinsi: string;
  bdPic: string;
  statusIzinLandlord: ReadinessStepStatus;
  statusSik: ReadinessStepStatus;
  statusNidiSloBpujl: ReadinessStepStatus;
  kesiapanK3: ReadinessStepStatus;
  targetSelesai: string;
  statusKesiapanGa: 'Ready' | 'In Progress' | 'Hold';
  catatan: string;
}

export type DeliveryStatus =
  | 'Menunggu Pickup'
  | 'Dalam Pengiriman'
  | 'Tiba di Site'
  | 'Terlambat'
  | 'Tidak Perlu Kirim (Turnkey)';

export interface LogisticRecord {
  id: string;
  noDo: string;
  noSpk: string;
  noPo: string;
  siteId: string;
  namaLokasi: string;
  metodeSpk: MetodeSpk;
  statusKewajibanKirim: 'Wajib Kirim (Mandiri)' | 'Tidak Perlu Kirim (Turnkey)' | 'Survey';
  ekspedisi: string;
  tglKirim: string;
  estimasiTiba: string;
  tglTibaAktual: string;
  statusPengiriman: DeliveryStatus;
  penerimaDiSite: string;
  noResi: string;
  catatan: string;
}

export type GrStatus = 'Diterima Penuh' | 'Diterima Sebagian' | 'Pending QC' | 'Ditolak/Retur';

export interface GoodsReceiptRecord {
  id: string;
  noGr: string;
  tglGr: string;
  noPo: string;
  noDo: string;
  noSpk: string;
  siteId: string;
  namaLokasi: string;
  kategoriKebutuhan: KategoriKebutuhan;
  kodeMaterial: string;
  namaMaterial: string;
  uom: string;
  qtyPo: number;
  qtyDiterima: number;
  statusPenerimaan: GrStatus;
  penerimaLogistik: string;
  catatan: string;
}

export interface StockRecord {
  kodeMaterial: string;
  namaMaterial: string;
  spec: string;
  uom: string;
  kategori: KategoriKebutuhan;
  stokAwal: number;
  qtyMasuk: number;
  qtyKeluar: number;
  stokAkhir: number;
  minStok: number;
  hargaSatuan: number;
  nilaiStok: number;
  statusStok: 'Aman' | 'Perlu Restock' | 'Habis';
}

export interface StockOpnameRecord {
  idOpname: string;
  tglOpname: string;
  kategori: KategoriKebutuhan;
  kodeMaterial: string;
  namaMaterial: string;
  spec: string;
  uom: string;
  stokSistem: number;
  stokOpname: number;
  selisih: number;
  hargaSatuan: number;
  nilaiStokBaru: number;
  petugas: string;
  catatan: string;
}

export interface DashboardSummary {
  kpi: {
    totalSiteBaseline: number;
    totalSpkDiterbitkan: number;
    totalNilaiPoProcurement: number;
    tingkatKetepatanPengiriman: number;
  };
  e2eFlow: {
    woCustomer: number;
    spkDiterbitkan: number;
    pengadaanPo: number;
    pengirimanLogistik: number;
    penerimaanBarang: number;
  };
  charts: {
    statusSpk: Array<{ label: string; value: number; color: string }>;
    statusPengiriman: Array<{ label: string; value: number; color: string }>;
    metodeSpkCons: Array<{ label: string; value: number; color: string }>;
    nilaiStok: Array<{ label: string; value: number; color: string }>;
  };
}
