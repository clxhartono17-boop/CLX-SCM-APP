import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);
var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn, res) => function __init() {
  return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// lib/auth.ts
var auth_exports = {};
__export(auth_exports, {
  SESSION_COOKIE_NAME: () => SESSION_COOKIE_NAME,
  clearSessionCookie: () => clearSessionCookie,
  extractSessionFromRequest: () => extractSessionFromRequest,
  hashPasswordScrypt: () => hashPasswordScrypt,
  parseCookies: () => parseCookies,
  setSessionCookie: () => setSessionCookie,
  signSessionJwt: () => signSessionJwt,
  verifyPassword: () => verifyPassword,
  verifySameOriginMutation: () => verifySameOriginMutation,
  verifySessionJwt: () => verifySessionJwt
});
import crypto from "node:crypto";
function getJwtSecret() {
  const envSecret = process.env.JWT_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) return envSecret;
  const sheetSeed = `${process.env.GOOGLE_SHEET_ID ?? ""}:${process.env.GOOGLE_PRIVATE_KEY ?? ""}`.trim();
  if (sheetSeed.length > 10) {
    return crypto.createHash("sha256").update(`clx-scm-jwt:${sheetSeed}`).digest("hex");
  }
  return EPHEMERAL_SECRET;
}
function base64UrlEncode(input) {
  const buf = typeof input === "string" ? Buffer.from(input, "utf8") : input;
  return buf.toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
function base64UrlDecode(input) {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((input.length + 3) % 4);
  return Buffer.from(padded, "base64").toString("utf8");
}
function signSessionJwt(user, ttlSeconds = 60 * 60 * 12) {
  const header = base64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const now = Math.floor(Date.now() / 1e3);
  const payload = {
    sub: user.email,
    user,
    iat: now,
    exp: now + ttlSeconds
  };
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const data = `${header}.${encodedPayload}`;
  const signature = base64UrlEncode(
    crypto.createHmac("sha256", getJwtSecret()).update(data).digest()
  );
  return `${data}.${signature}`;
}
function verifySessionJwt(token) {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, encodedPayload, signature] = parts;
  const data = `${header}.${encodedPayload}`;
  const expectedSig = base64UrlEncode(
    crypto.createHmac("sha256", getJwtSecret()).update(data).digest()
  );
  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(base64UrlDecode(encodedPayload));
    if (!parsed || typeof parsed.exp !== "number" || parsed.exp < Math.floor(Date.now() / 1e3)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
function hashPasswordScrypt(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}
function verifyPassword(inputPassword, storedPassword) {
  if (!inputPassword || !storedPassword) return false;
  if (storedPassword.startsWith("scrypt$")) {
    const parts = storedPassword.split("$");
    if (parts.length !== 3) return false;
    const [, salt, storedHashHex] = parts;
    try {
      const derived = crypto.scryptSync(inputPassword, salt, 64);
      const storedBuf2 = Buffer.from(storedHashHex, "hex");
      return derived.length === storedBuf2.length && crypto.timingSafeEqual(derived, storedBuf2);
    } catch {
      return false;
    }
  }
  const inputBuf = Buffer.from(inputPassword, "utf8");
  const storedBuf = Buffer.from(storedPassword, "utf8");
  return inputBuf.length === storedBuf.length && crypto.timingSafeEqual(inputBuf, storedBuf);
}
function parseCookies(cookieHeader) {
  if (!cookieHeader) return {};
  const result = {};
  for (const part of cookieHeader.split(";")) {
    const eqIndex = part.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = decodeURIComponent(part.slice(0, eqIndex).trim());
    const val = decodeURIComponent(part.slice(eqIndex + 1).trim());
    result[key] = val;
  }
  return result;
}
function isHttpsRequest(req) {
  const proto = req.headers["x-forwarded-proto"];
  if (typeof proto === "string" && proto.split(",")[0].trim().toLowerCase() === "https") {
    return true;
  }
  const origin = req.headers.origin;
  if (typeof origin === "string" && origin.startsWith("https://")) {
    return true;
  }
  return Boolean(req.secure);
}
function setSessionCookie(req, res, token) {
  const https = isHttpsRequest(req);
  const maxAge = 60 * 60 * 12;
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    `Max-Age=${maxAge}`
  ];
  if (https) {
    parts.push("SameSite=None", "Secure", "Partitioned");
  } else {
    parts.push("SameSite=Lax");
  }
  res.setHeader("Set-Cookie", parts.join("; "));
}
function clearSessionCookie(req, res) {
  const https = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    "Path=/",
    "HttpOnly",
    "Max-Age=0"
  ];
  if (https) {
    parts.push("SameSite=None", "Secure", "Partitioned");
  } else {
    parts.push("SameSite=Lax");
  }
  res.setHeader("Set-Cookie", parts.join("; "));
}
function extractSessionFromRequest(req) {
  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME];
  if (cookieToken) {
    const verified = verifySessionJwt(cookieToken);
    if (verified) return verified;
  }
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith("Bearer ")) {
    const bearer = authHeader.slice(7).trim();
    return verifySessionJwt(bearer);
  }
  return null;
}
function verifySameOriginMutation(req) {
  const origin = req.headers.origin;
  if (!origin) {
    return Boolean(req.headers["x-requested-with"] || req.headers.authorization);
  }
  const forwardedHost = req.headers["x-forwarded-host"];
  const host = (typeof forwardedHost === "string" ? forwardedHost.split(",")[0] : req.headers.host)?.trim();
  if (!host) return false;
  try {
    const parsedOrigin = new URL(origin);
    return parsedOrigin.host === host;
  } catch {
    return false;
  }
}
var SESSION_COOKIE_NAME, EPHEMERAL_SECRET;
var init_auth = __esm({
  "lib/auth.ts"() {
    SESSION_COOKIE_NAME = "clx_scm_session";
    EPHEMERAL_SECRET = crypto.randomBytes(32).toString("hex");
  }
});

// lib/rbac.ts
function isAdminRole(user) {
  if (!user) return false;
  const roleLower = (user.role ?? "").toLowerCase();
  return roleLower.includes("super admin") || roleLower.includes("superadmin") || roleLower === "admin" || roleLower.includes("administrator");
}
function isManagementOrConfigRole(user) {
  if (!user) return false;
  if (isAdminRole(user)) return true;
  if (user.permissions.configuration) return true;
  const roleLower = (user.role ?? "").toLowerCase();
  return roleLower.includes("coo") || roleLower.includes("cfo") || roleLower.includes("head") || roleLower.includes("manager") || roleLower.includes("director") || roleLower.includes("direktur") || roleLower.includes("lead");
}
function canAccessModule(user, module) {
  if (!user) return false;
  if (isAdminRole(user)) return true;
  const p = user.permissions;
  const coo = canApproveCOO(user);
  const cfo = canApproveCFO(user);
  switch (module) {
    case "dashboard":
      return Boolean(p.scm || p.ga || p.procurement || p.vm || p.logistic || coo || cfo);
    case "vendors":
      return Boolean(p.scm || p.vm || p.procurement);
    case "spk":
      return Boolean(p.scm || p.vm || p.procurement || p.logistic || coo);
    case "procurement":
      return Boolean(p.scm || p.procurement || p.logistic || cfo);
    case "db-po":
      return Boolean(p.scm || p.procurement || p.logistic || cfo);
    case "ga-readiness":
      return Boolean(p.scm || p.ga);
    case "logistics":
      return Boolean(p.scm || p.logistic);
    case "goods-receipt":
      return Boolean(p.scm || p.logistic);
    case "stock":
      return Boolean(p.scm || p.logistic || p.ga);
    case "configuration":
      return isManagementOrConfigRole(user);
    default:
      return false;
  }
}
function canEditVendors(user) {
  if (!user) return false;
  return isAdminRole(user) || Boolean(user.permissions.scm || user.permissions.vm);
}
function canEditSpk(user) {
  if (!user) return false;
  return isAdminRole(user) || Boolean(user.permissions.scm || user.permissions.vm);
}
function canEditProcurement(user) {
  if (!user) return false;
  return isAdminRole(user) || Boolean(user.permissions.scm || user.permissions.procurement);
}
function canEditGeneral(user) {
  if (!user) return false;
  return isAdminRole(user) || Boolean(user.permissions.scm || user.permissions.ga);
}
function canEditLogistics(user) {
  if (!user) return false;
  return isAdminRole(user) || Boolean(user.permissions.scm || user.permissions.logistic);
}
function canAdjustStock(user, kategori) {
  if (!user) return false;
  if (isAdminRole(user) || user.permissions.scm || user.permissions.logistic) return true;
  if (user.permissions.ga) {
    return kategori === void 0 || kategori === "GA";
  }
  return false;
}
function canApproveCOO(user) {
  if (!user) return false;
  if (isAdminRole(user)) return true;
  if (user.permissions.approvalCOO) return true;
  const roleLower = (user.role ?? "").toLowerCase();
  return roleLower.includes("coo") || roleLower.includes("chief operating") || roleLower.includes("direktur") || roleLower.includes("director");
}
function canApproveCFO(user) {
  if (!user) return false;
  if (isAdminRole(user)) return true;
  if (user.permissions.approvalCFO) return true;
  const roleLower = (user.role ?? "").toLowerCase();
  return roleLower.includes("cfo") || roleLower.includes("chief financial") || roleLower.includes("finance");
}
function parseSheetFlag(value) {
  if (typeof value === "boolean") return value;
  const str = String(value ?? "").trim().toUpperCase();
  if (!str) return false;
  return TRUTHY_FLAGS.has(str);
}
function formatSheetFlag(flag) {
  return flag ? "YA" : "TIDAK";
}
function sanitizePermissions(input) {
  const result = {
    scm: Boolean(input.scm),
    ga: Boolean(input.ga),
    procurement: Boolean(input.procurement),
    vm: Boolean(input.vm),
    logistic: Boolean(input.logistic)
  };
  if (input.approvalCOO !== void 0) result.approvalCOO = Boolean(input.approvalCOO);
  if (input.approvalCFO !== void 0) result.approvalCFO = Boolean(input.approvalCFO);
  if (input.configuration !== void 0) result.configuration = Boolean(input.configuration);
  return result;
}
function applyRoleBaselinePermissions(role, parsed, rawFlagsEmpty) {
  const r = role.toLowerCase();
  const next = { ...parsed };
  if (r.includes("super admin") || r.includes("superadmin") || r === "admin" || r.includes("administrator")) {
    return {
      scm: true,
      ga: true,
      procurement: true,
      vm: true,
      logistic: true,
      approvalCOO: true,
      approvalCFO: true,
      configuration: true
    };
  }
  if (rawFlagsEmpty) {
    if (r.includes("coo") || r.includes("chief operating")) {
      next.scm = true;
      next.approvalCOO = true;
      next.configuration = true;
    }
    if (r.includes("cfo") || r.includes("chief financial")) {
      next.procurement = true;
      next.approvalCFO = true;
    }
    if (r.includes("scm")) next.scm = true;
    if (r.includes("procurement")) next.procurement = true;
    if (r.includes("vendor") || r === "vm" || r.includes("vm ")) next.vm = true;
    if (r.includes("logistic") || r.includes("logistik")) next.logistic = true;
    if (r.includes("general") || r === "ga" || r.includes("ga ")) next.ga = true;
  }
  return next;
}
var TRUTHY_FLAGS;
var init_rbac = __esm({
  "lib/rbac.ts"() {
    TRUTHY_FLAGS = /* @__PURE__ */ new Set([
      "YA",
      "Y",
      "YES",
      "TRUE",
      "1",
      "V",
      "\u2713",
      "\u2714",
      "\u2611",
      "OK",
      "AKTIF",
      "ACTIVE",
      "ALLOW",
      "ALLOWED",
      "GRANTED",
      "FULL",
      "EDIT",
      "READ",
      "READ/WRITE",
      "WRITE",
      "X",
      "ADA",
      "BISA"
    ]);
  }
});

// lib/scmRules.ts
function resolveSpkAutoFill(site, tipeSpk) {
  if (!site) {
    return {
      namaLokasi: "",
      tipeCharger: "",
      epcName: "",
      noWoCustomer: "",
      wilayah: "",
      picSite: "",
      linkMaps: "",
      metodeSpk: tipeSpk === "Survey" ? "N/A" : "CLX"
    };
  }
  return {
    namaLokasi: site.locationName,
    tipeCharger: site.chargingType,
    epcName: site.epcName,
    noWoCustomer: tipeSpk === "Survey" ? site.ssWoNumber : site.consWoNumber,
    wilayah: site.province || site.city || "",
    picSite: site.bdPic || "",
    linkMaps: site.googleMapUrl || "",
    metodeSpk: tipeSpk === "Survey" ? "N/A" : "CLX"
  };
}
function validateSpkRules(tipeSpk, metodeSpk) {
  if (tipeSpk === "Survey") {
    return { valid: true, normalizedMetode: "N/A" };
  }
  if (metodeSpk !== "Turnkey" && metodeSpk !== "CLX" && metodeSpk !== "Mandiri") {
    return {
      valid: false,
      normalizedMetode: metodeSpk,
      error: "Untuk Tipe SPK Cons, Kategori / Metode SPK wajib dipilih: CLX atau Turnkey."
    };
  }
  return { valid: true, normalizedMetode: metodeSpk };
}
function evaluateProcurementSpk(spk) {
  if (!spk) {
    return {
      mode: "survey_na",
      requiresProcurement: false,
      badgeText: "Pilih No. SPK terlebih dahulu"
    };
  }
  if (spk.tipeSpk === "Cons" && spk.metodeSpk === "Turnkey") {
    return {
      mode: "turnkey_exempt",
      requiresProcurement: false,
      badgeText: "Bebas Pengadaan (Turnkey)"
    };
  }
  if (spk.tipeSpk === "Cons" && (spk.metodeSpk === "CLX" || spk.metodeSpk === "Mandiri")) {
    return {
      mode: "mandiri_required",
      requiresProcurement: true,
      badgeText: `Wajib Pengadaan (${spk.metodeSpk})`
    };
  }
  return {
    mode: "survey_na",
    requiresProcurement: false,
    badgeText: "Survey (Non-Material)"
  };
}
function calculatePoLineTotal(qty, unitPrice) {
  const safeQty = Number.isFinite(qty) && qty > 0 ? qty : 0;
  const safePrice = Number.isFinite(unitPrice) && unitPrice >= 0 ? unitPrice : 0;
  return Math.round(safeQty * safePrice);
}
function calculatePoTaxSummary(totalNilaiPo) {
  const subtotal = Math.max(0, Math.round(totalNilaiPo));
  const ppn11 = Math.round(subtotal * 0.11);
  const grandTotal = subtotal + ppn11;
  return { subtotal, ppn11, grandTotal };
}
function aggregateDbPoRecords(procurements, existingMeta = /* @__PURE__ */ new Map()) {
  const groups = /* @__PURE__ */ new Map();
  for (const row of procurements) {
    if (!row.noPo) continue;
    const list = groups.get(row.noPo) ?? [];
    list.push(row);
    groups.set(row.noPo, list);
  }
  const results = [];
  for (const [noPo, items] of groups.entries()) {
    const first = items[0];
    const totalNilaiPo = items.reduce((acc, item) => acc + item.totalHarga, 0);
    const { ppn11, grandTotal } = calculatePoTaxSummary(totalNilaiPo);
    const meta = existingMeta.get(noPo);
    results.push({
      noPo,
      tglPo: first.tglPo,
      noSpk: first.noSpk,
      siteId: first.siteId,
      namaLokasi: first.namaLokasi,
      vendor: first.vendor,
      kategoriKebutuhan: first.kategoriKebutuhan,
      totalItem: items.length,
      totalNilaiPo,
      ppn11,
      grandTotal,
      termin: first.termin,
      approvalCfo: meta?.approvalCfo ?? first.approvalCfo,
      statusPo: meta?.statusPo ?? "Open",
      linkPdfPo: meta?.linkPdfPo ?? "",
      catatan: meta?.catatan ?? first.catatan ?? ""
    });
  }
  return results.sort((a, b) => b.tglPo.localeCompare(a.tglPo));
}
function evaluateLogisticsSpk(spk) {
  if (!spk) {
    return {
      canShip: false,
      statusKewajibanKirim: "Survey",
      badgeText: "Pilih No. SPK terlebih dahulu"
    };
  }
  if (spk.tipeSpk === "Cons" && spk.metodeSpk === "Turnkey") {
    return {
      canShip: false,
      statusKewajibanKirim: "Tidak Perlu Kirim (Turnkey)",
      badgeText: "Tidak Perlu Kirim (Turnkey)"
    };
  }
  if (spk.tipeSpk === "Cons" && (spk.metodeSpk === "CLX" || spk.metodeSpk === "Mandiri")) {
    return {
      canShip: true,
      statusKewajibanKirim: "Wajib Kirim (Mandiri)",
      badgeText: `Wajib Kirim (${spk.metodeSpk})`
    };
  }
  return {
    canShip: false,
    statusKewajibanKirim: "Survey",
    badgeText: "SPK Survey (Tanpa Pengiriman Material)"
  };
}
function calculateStockStatus(stokAkhir, minStok) {
  if (stokAkhir <= 0) return "Habis";
  if (stokAkhir <= minStok) return "Perlu Restock";
  return "Aman";
}
function applyGoodsReceiptToStock(gr, unitPrice, spec, stockProject, stockGa) {
  const shouldIncrement = (gr.statusPenerimaan === "Diterima Penuh" || gr.statusPenerimaan === "Diterima Sebagian") && gr.qtyDiterima > 0;
  if (!shouldIncrement) {
    return {
      targetTab: null,
      updatedProject: stockProject,
      updatedGa: stockGa
    };
  }
  const updateList = (list, category) => {
    const next = list.map((item) => ({ ...item }));
    const existing = next.find((item) => item.kodeMaterial === gr.kodeMaterial);
    if (existing) {
      existing.qtyMasuk += gr.qtyDiterima;
      existing.stokAkhir = Math.max(0, existing.stokAwal + existing.qtyMasuk - existing.qtyKeluar);
      existing.nilaiStok = existing.stokAkhir * existing.hargaSatuan;
      existing.statusStok = calculateStockStatus(existing.stokAkhir, existing.minStok);
    } else {
      const stokAkhir = gr.qtyDiterima;
      const minStok = 5;
      next.push({
        kodeMaterial: gr.kodeMaterial,
        namaMaterial: gr.namaMaterial,
        spec,
        uom: gr.uom,
        kategori: category,
        stokAwal: 0,
        qtyMasuk: gr.qtyDiterima,
        qtyKeluar: 0,
        stokAkhir,
        minStok,
        hargaSatuan: unitPrice,
        nilaiStok: stokAkhir * unitPrice,
        statusStok: calculateStockStatus(stokAkhir, minStok)
      });
    }
    return next;
  };
  if (gr.kategoriKebutuhan === "Material Project") {
    return {
      targetTab: "Stock Management",
      updatedProject: updateList(stockProject, "Material Project"),
      updatedGa: stockGa
    };
  }
  return {
    targetTab: "Stock GA",
    updatedProject: stockProject,
    updatedGa: updateList(stockGa, "GA")
  };
}
function computeVendorDynamicMetrics(vendors, spks, procurements) {
  return vendors.map((vendor) => {
    const activeSpkCount = spks.filter(
      (s) => s.mitra.toLowerCase() === vendor.namaVendor.toLowerCase() && (s.statusSpk === "Aktif" || s.statusSpk === "Active")
    ).length;
    const totalPoValue = procurements.filter((p) => p.vendor.toLowerCase() === vendor.namaVendor.toLowerCase()).reduce((sum, p) => sum + p.totalHarga, 0);
    return {
      ...vendor,
      totalSpkAktif: activeSpkCount,
      totalNilaiPo: totalPoValue
    };
  });
}
function computeDashboardSummary(params) {
  const { sites, spks, procurements, logistics, goodsReceipts, stockProject, stockGa } = params;
  const totalNilaiPoProcurement = procurements.reduce((sum, p) => sum + p.totalHarga, 0);
  const shippableDeliveries = logistics.filter(
    (l) => l.statusPengiriman !== "Tidak Perlu Kirim (Turnkey)"
  );
  const onTimeOrDelivered = shippableDeliveries.filter(
    (l) => l.statusPengiriman === "Tiba di Site"
  ).length;
  const tingkatKetepatanPengiriman = shippableDeliveries.length > 0 ? Math.round(onTimeOrDelivered / shippableDeliveries.length * 100) : 100;
  const woCount = sites.filter((s) => Boolean(s.ssWoNumber || s.consWoNumber)).length;
  const uniquePoCount = new Set(procurements.map((p) => p.noPo)).size;
  const statusSpkCounts = {
    Aktif: spks.filter((s) => s.statusSpk === "Aktif" || s.statusSpk === "Active").length,
    Selesai: spks.filter((s) => s.statusSpk === "Selesai").length,
    Draft: spks.filter((s) => s.statusSpk === "Draft").length,
    Dibatalkan: spks.filter((s) => s.statusSpk === "Dibatalkan").length
  };
  const deliveryStatusCounts = {
    "Tiba di Site": logistics.filter((l) => l.statusPengiriman === "Tiba di Site").length,
    "Dalam Pengiriman": logistics.filter((l) => l.statusPengiriman === "Dalam Pengiriman").length,
    "Menunggu Pickup": logistics.filter((l) => l.statusPengiriman === "Menunggu Pickup").length,
    Terlambat: logistics.filter((l) => l.statusPengiriman === "Terlambat").length,
    Turnkey: logistics.filter((l) => l.statusPengiriman === "Tidak Perlu Kirim (Turnkey)").length
  };
  const consSpks = spks.filter((s) => s.tipeSpk === "Cons");
  const turnkeyCount = consSpks.filter((s) => s.metodeSpk === "Turnkey").length;
  const mandiriCount = consSpks.filter(
    (s) => s.metodeSpk === "CLX" || s.metodeSpk === "Mandiri"
  ).length;
  const totalStokProjectValue = stockProject.reduce((sum, s) => sum + s.nilaiStok, 0);
  const totalStokGaValue = stockGa.reduce((sum, s) => sum + s.nilaiStok, 0);
  return {
    kpi: {
      totalSiteBaseline: sites.length,
      totalSpkDiterbitkan: spks.length,
      totalNilaiPoProcurement,
      tingkatKetepatanPengiriman
    },
    e2eFlow: {
      woCustomer: woCount,
      spkDiterbitkan: spks.length,
      pengadaanPo: uniquePoCount,
      pengirimanLogistik: logistics.length,
      penerimaanBarang: goodsReceipts.length
    },
    charts: {
      statusSpk: [
        { label: "Aktif", value: statusSpkCounts.Aktif, color: "#0F4C81" },
        { label: "Selesai", value: statusSpkCounts.Selesai, color: "#16A34A" },
        { label: "Draft", value: statusSpkCounts.Draft, color: "#D97706" },
        { label: "Dibatalkan", value: statusSpkCounts.Dibatalkan, color: "#DC2626" }
      ],
      statusPengiriman: [
        { label: "Tiba di Site", value: deliveryStatusCounts["Tiba di Site"], color: "#16A34A" },
        { label: "Dalam Pengiriman", value: deliveryStatusCounts["Dalam Pengiriman"], color: "#0F4C81" },
        { label: "Menunggu Pickup", value: deliveryStatusCounts["Menunggu Pickup"], color: "#D97706" },
        { label: "Terlambat", value: deliveryStatusCounts.Terlambat, color: "#DC2626" },
        { label: "Turnkey", value: deliveryStatusCounts.Turnkey, color: "#64748B" }
      ],
      metodeSpkCons: [
        { label: "Turnkey", value: turnkeyCount, color: "#0F4C81" },
        { label: "CLX / Mandiri", value: mandiriCount, color: "#0284C7" }
      ],
      nilaiStok: [
        { label: "Material Project", value: totalStokProjectValue, color: "#0F4C81" },
        { label: "Stock GA", value: totalStokGaValue, color: "#D97706" }
      ]
    }
  };
}
var init_scmRules = __esm({
  "lib/scmRules.ts"() {
  }
});

// lib/seedData.ts
function createInitialSeedStore() {
  const otorisasi = [
    {
      no: 1,
      email: "coo@clx-project.id",
      userName: "Hendra Wijaya (COO / Admin)",
      role: "Chief Operating Officer / Admin",
      permissions: {
        scm: true,
        ga: true,
        procurement: true,
        vm: true,
        logistic: true,
        approvalCOO: true,
        approvalCFO: false,
        configuration: true
      }
    },
    {
      no: 2,
      email: "scm@clx-project.id",
      userName: "Budi Santoso (SCM Dept)",
      role: "SCM Dept Head",
      permissions: {
        scm: true,
        ga: false,
        procurement: false,
        vm: false,
        logistic: false
      }
    },
    {
      no: 3,
      email: "ga@clx-project.id",
      userName: "Dewi Lestari (GA Dept)",
      role: "GA Dept",
      permissions: {
        scm: false,
        ga: true,
        procurement: false,
        vm: false,
        logistic: false
      }
    },
    {
      no: 4,
      email: "procurement@clx-project.id",
      userName: "Rizky Pratama (Procurement Dept)",
      role: "Procurement Dept",
      permissions: {
        scm: false,
        ga: false,
        procurement: true,
        vm: false,
        logistic: false
      }
    },
    {
      no: 5,
      email: "vm@clx-project.id",
      userName: "Sinta Wijaya (VM Dept)",
      role: "VM Dept",
      permissions: {
        scm: false,
        ga: false,
        procurement: false,
        vm: true,
        logistic: false
      }
    },
    {
      no: 6,
      email: "logistic@clx-project.id",
      userName: "Andi Kurniawan (Logistic Dept)",
      role: "Logistic Dept",
      permissions: {
        scm: false,
        ga: false,
        procurement: false,
        vm: false,
        logistic: true
      }
    }
  ];
  const querySites = [
    {
      siteId: "CLX-JKT-001",
      epcName: "PT Energi Nusantara EPC",
      chargingType: "DC Fast Charger 120kW",
      projectStatus: "Construction",
      locationName: "SPKLU Plaza Senayan Hub",
      address: "Jl. Asia Afrika No. 8, Gelora",
      province: "DKI Jakarta",
      city: "Jakarta Pusat",
      bdPic: "Rama Pratama",
      ssWoNumber: "WO-SS-26-001",
      consWoNumber: "WO-CONS-26-001"
    },
    {
      siteId: "CLX-JKT-002",
      epcName: "PT Graha Daya Konstruksi",
      chargingType: "DC Ultra Fast 180kW",
      projectStatus: "Procurement",
      locationName: "SPKLU Sudirman CBD Tower",
      address: "Jl. Jend. Sudirman Kav. 52-53",
      province: "DKI Jakarta",
      city: "Jakarta Selatan",
      bdPic: "Rama Pratama",
      ssWoNumber: "WO-SS-26-002",
      consWoNumber: "WO-CONS-26-002"
    },
    {
      siteId: "CLX-BDG-003",
      epcName: "PT Energi Nusantara EPC",
      chargingType: "AC Wallbox 22kW Dual",
      projectStatus: "Site Survey",
      locationName: "SPKLU Paris Van Java Mall",
      address: "Jl. Sukajadi No. 131-139",
      province: "Jawa Barat",
      city: "Bandung",
      bdPic: "Anisa Putri",
      ssWoNumber: "WO-SS-26-003",
      consWoNumber: "WO-CONS-26-003"
    },
    {
      siteId: "CLX-SBY-004",
      epcName: "PT Cakra Voltase Mandiri",
      chargingType: "DC Fast Charger 120kW",
      projectStatus: "Delivery",
      locationName: "SPKLU Tunjungan Plaza East",
      address: "Jl. Jenderal Basuki Rachmat No. 8-12",
      province: "Jawa Timur",
      city: "Surabaya",
      bdPic: "Dimas Aditya",
      ssWoNumber: "WO-SS-26-004",
      consWoNumber: "WO-CONS-26-004"
    },
    {
      siteId: "CLX-DPS-005",
      epcName: "PT Graha Daya Konstruksi",
      chargingType: "DC Fast Charger 60kW",
      projectStatus: "Ready to Install",
      locationName: "SPKLU Nusa Dua ITDC Gate",
      address: "Kawasan Pariwisata Nusa Dua Lot N2",
      province: "Bali",
      city: "Badung",
      bdPic: "Anisa Putri",
      ssWoNumber: "WO-SS-26-005",
      consWoNumber: "WO-CONS-26-005"
    },
    {
      siteId: "CLX-MDN-006",
      epcName: "PT Cakra Voltase Mandiri",
      chargingType: "AC Pole Charger 22kW",
      projectStatus: "Site Survey",
      locationName: "SPKLU Centre Point Medan",
      address: "Jl. Jawa No. 8, Gang Buntu",
      province: "Sumatera Utara",
      city: "Medan",
      bdPic: "Dimas Aditya",
      ssWoNumber: "WO-SS-26-006",
      consWoNumber: "WO-CONS-26-006"
    }
  ];
  const masterItems = [
    {
      materialCode: "MAT-CHG-120",
      materialName: "DC Fast Charger Unit 120kW Dual CCS2",
      spec: "120kW, IP54, Dual CCS2 Gun, OCPP 1.6J/2.0.1",
      uom: "Unit",
      type: "Charger Hardware",
      price: 245e6,
      category: "Material Project"
    },
    {
      materialCode: "MAT-CHG-022",
      materialName: "AC Commercial Charger 22kW Type-2",
      spec: "22kW 3-Phase, RFID + QRIS Pedestal",
      uom: "Unit",
      type: "Charger Hardware",
      price: 285e5,
      category: "Material Project"
    },
    {
      materialCode: "MAT-PNL-MDP",
      materialName: "Panel MDP & Cubicle Proteksi 250A",
      spec: "MCCB 250A, SPD Type 1+2, Metering Digital",
      uom: "Set",
      type: "Electrical Panel",
      price: 34e6,
      category: "Material Project"
    },
    {
      materialCode: "MAT-KBL-NYY",
      materialName: "Kabel Power NYY 4x95mm Supreme",
      spec: "Cu/PVC/PVC 0.6/1kV SNI SPLN",
      uom: "Meter",
      type: "Cabling",
      price: 115e4,
      category: "Material Project"
    },
    {
      materialCode: "MAT-GRD-001",
      materialName: "Grounding System & Copper Rod 3m",
      spec: "Resistansi < 2 Ohm, Busbar Tembaga",
      uom: "Set",
      type: "Safety & Earthing",
      price: 68e5,
      category: "Material Project"
    },
    {
      materialCode: "GA-K3-VEST",
      materialName: "Paket APD K3 Lapangan (Helm, Rompi, Sepatu)",
      spec: "Standar K3 Kelistrikan Tegangan Menengah",
      uom: "Paket",
      type: "K3 & Safety GA",
      price: 125e4,
      category: "GA"
    },
    {
      materialCode: "GA-SIGN-01",
      materialName: "Totem Signage & Marka Parkir EV Station",
      spec: "ACP Frame Galvanis + Stiker Reflektif 3M",
      uom: "Set",
      type: "Branding & Site GA",
      price: 85e5,
      category: "GA"
    },
    {
      materialCode: "GA-CCTV-02",
      materialName: "Smart IP Camera Outdoor + NVR 4CH",
      spec: "4MP Night Vision PoE, Cloud Backup",
      uom: "Paket",
      type: "Security GA",
      price: 475e4,
      category: "GA"
    }
  ];
  const masterDropdown = {
    mitra: [
      "PT Mitra Daya Konstruksi",
      "PT Elektrika Prima Nusantara",
      "PT Indo Charger Logistik",
      "PT Bangun Infrastruktur Hijau",
      "PT Garda Keselamatan Kerja"
    ],
    noTlpn: ["021-5550101", "021-5550202", "022-7780303", "031-8890404"],
    chargerType: [
      "DC Fast Charger 120kW",
      "DC Ultra Fast 180kW",
      "DC Fast Charger 60kW",
      "AC Wallbox 22kW Dual",
      "AC Pole Charger 22kW"
    ],
    epcName: [
      "PT Energi Nusantara EPC",
      "PT Graha Daya Konstruksi",
      "PT Cakra Voltase Mandiri"
    ],
    masterSow: [
      "Site Survey & Power Assessment",
      "Civil, MEP & Charger Installation",
      "Commissioning & SLO Certification"
    ],
    expedition: [
      "CLX Fleet Internal",
      "JNE Trucking (JTR)",
      "Sicepat Cargo",
      "Lalamove Heavy Box",
      "DHL Supply Chain ID"
    ],
    projectName: [
      "V-Green",
      "CLX SPKLU Phase 2 Jabodetabek",
      "CLX Highway Corridor Java-Bali",
      "CLX Commercial Mall Rollout"
    ],
    termin: ["CBD (Cash Before Delivery)", "DP 30% + Pelunasan 70%", "TOP 14 Hari", "TOP 30 Hari"]
  };
  const masterSow = [
    {
      kodePekerjaan: "Instalasi EVC",
      no: 1,
      deskripsiPekerjaan: "Pekerjaan Penggalian, pemasangan angkur, bekisting dan Pengecoran, Pondasi Charger dan Pengecatan (sesuai desain berikut material alam)",
      targetPenyelesaian: "1 hari setelah WO diterima dari CLX"
    },
    {
      kodePekerjaan: "Instalasi EVC",
      no: 2,
      deskripsiPekerjaan: "Pekerjaan pembersihan lokasi dan Pengececatan Lot Parkir (ukuran sesuai desain berikut material cat dan peluran lantai jika diperlukan)",
      targetPenyelesaian: "1 hari setelah WO diterima dari CLX"
    },
    {
      kodePekerjaan: "Instalasi EVC",
      no: 3,
      deskripsiPekerjaan: "Pekerjaan Pemasangan Panel Combiner, APAR (Berikut Pole dan bracket bila diperlukan)",
      targetPenyelesaian: "1 hari setelah item 1 dan 2 selesai"
    },
    {
      kodePekerjaan: "Instalasi EVC",
      no: 4,
      deskripsiPekerjaan: "Instalasi kabel power, kabel grounding dan pemasangan Stickrod grounding (Berikut material conduit dan accessories)",
      targetPenyelesaian: "1 hari setelah item 1 dan 2 selesai"
    },
    {
      kodePekerjaan: "Instalasi EVC",
      no: 5,
      deskripsiPekerjaan: "Instalasi EV Charging (berikut material accessories)",
      targetPenyelesaian: "1 hari, setelah pondasi berumur 3 hari"
    },
    {
      kodePekerjaan: "Instalasi EVC",
      no: 6,
      deskripsiPekerjaan: "Terminasi kabel power dan grounding di EV Charging (berikut pengukuran grounding)",
      targetPenyelesaian: "1 hari, setelah pondasi berumur 3 hari"
    },
    {
      kodePekerjaan: "Instalasi EVC",
      no: 7,
      deskripsiPekerjaan: "Pengecatan Parking Lot, Wheel Stopper dan Sticker EV Charger (DTF type)",
      targetPenyelesaian: "1 hari, setelah pondasi berumur 3 hari"
    },
    {
      kodePekerjaan: "Instalasi EVC",
      no: 8,
      deskripsiPekerjaan: "Commissioning dan GO LIVE",
      targetPenyelesaian: "1 hari, setelah PLN Tersambung"
    },
    {
      kodePekerjaan: "Instalasi BSS",
      no: 1,
      deskripsiPekerjaan: "Instalasi (Panel, Mesin Charging Battery, Grounding, & Cabling)",
      targetPenyelesaian: "Instalasi 1 (satu) hari"
    },
    {
      kodePekerjaan: "Instalasi BSS",
      no: 2,
      deskripsiPekerjaan: "Commissioning & Go Live",
      targetPenyelesaian: "Go Live 1 (satu) hari setelah PLN tersambung"
    },
    {
      kodePekerjaan: "Survey BSS",
      no: 1,
      deskripsiPekerjaan: "Survey Lokasi yang telah ditentukan",
      targetPenyelesaian: "Diselesaikan dalam 1 (Satu) Hari"
    },
    {
      kodePekerjaan: "Survey EVC",
      no: 1,
      deskripsiPekerjaan: "Survey Lokasi yang telah ditentukan",
      targetPenyelesaian: "Diselesaikan dalam 1 (Satu) Hari"
    },
    {
      kodePekerjaan: "WO PLN",
      no: 1,
      deskripsiPekerjaan: "Memproses Sertifikat NIDI, SLO & Jasa Penyambungan Baru (PSB) PLN",
      targetPenyelesaian: "10 hari kerja, setelah WO diterima dari CLX"
    }
  ];
  const vendors = [
    {
      idVendor: "VND-001",
      namaVendor: "PT Mitra Daya Konstruksi",
      kategori: "Kontraktor EPC & Sipil",
      pic: "Arif Rahman",
      noTelp: "021-5550101",
      email: "arif@mitradaya.co.id",
      statusKontrak: "Aktif",
      tglBerakhirKontrak: "2027-06-30",
      totalSpkAktif: 2,
      totalNilaiPo: 0,
      ratingSla: 4.8,
      catatan: "Mitra Turnkey & Mandiri wilayah Jabodetabek & Jabar"
    },
    {
      idVendor: "VND-002",
      namaVendor: "PT Elektrika Prima Nusantara",
      kategori: "Supplier Material Elektrikal & Charger",
      pic: "Teguh Prasetyo",
      noTelp: "021-5550202",
      email: "sales@elektrikaprima.co.id",
      statusKontrak: "Aktif",
      tglBerakhirKontrak: "2027-12-31",
      totalSpkAktif: 1,
      totalNilaiPo: 0,
      ratingSla: 4.9,
      catatan: "Distributor resmi DC Fast Charger & Panel MDP"
    },
    {
      idVendor: "VND-003",
      namaVendor: "PT Bangun Infrastruktur Hijau",
      kategori: "Kontraktor Turnkey Nasional",
      pic: "Surya Darma",
      noTelp: "031-8890404",
      email: "surya@bih-epc.co.id",
      statusKontrak: "Aktif",
      tglBerakhirKontrak: "2027-03-15",
      totalSpkAktif: 1,
      totalNilaiPo: 0,
      ratingSla: 4.6,
      catatan: "Spesialis konstruksi paket Turnkey Jawa Timur & Bali"
    },
    {
      idVendor: "VND-004",
      namaVendor: "PT Garda Keselamatan Kerja",
      kategori: "Supplier Perlengkapan GA & K3",
      pic: "Rina Kusuma",
      noTelp: "022-7780303",
      email: "rina@gardak3.co.id",
      statusKontrak: "Akan Berakhir",
      tglBerakhirKontrak: "2026-12-20",
      totalSpkAktif: 0,
      totalNilaiPo: 0,
      ratingSla: 4.5,
      catatan: "Penyedia APD, Signage EV, dan CCTV Site"
    }
  ];
  const spks = [
    {
      noSpk: "SPK-CLX-2611-001",
      tglSpk: "2026-11-02",
      tipeSpk: "Cons",
      siteId: "CLX-JKT-001",
      noWoCustomer: "WO-CONS-26-001",
      namaLokasi: "SPKLU Plaza Senayan Hub",
      tipeCharger: "DC Fast Charger 120kW",
      epcName: "PT Energi Nusantara EPC",
      mitra: "PT Mitra Daya Konstruksi",
      nilaiSpk: 145e6,
      approvalCso: "Approved",
      statusSpk: "Aktif",
      catatan: "Pekerjaan konstruksi sipil & instalasi CLX",
      linkPdf: "",
      metodeSpk: "CLX",
      proyek: "V-Green",
      wilayah: "DKI Jakarta",
      jenisSow: "Instalasi EVC",
      kontakMitra: "021-5550101",
      kontakClx: "Wikantiyoso S. (0878-8855-0300) / Hartono (0818-0690-9317)",
      picSite: "Rama Pratama",
      linkMaps: "https://maps.google.com/?q=-6.225,106.799"
    },
    {
      noSpk: "SPK-CLX-2611-002",
      tglSpk: "2026-11-05",
      tipeSpk: "Cons",
      siteId: "CLX-SBY-004",
      noWoCustomer: "WO-CONS-26-004",
      namaLokasi: "SPKLU Tunjungan Plaza East",
      tipeCharger: "DC Fast Charger 120kW",
      epcName: "PT Cakra Voltase Mandiri",
      mitra: "PT Bangun Infrastruktur Hijau",
      nilaiSpk: 41e7,
      approvalCso: "Approved",
      statusSpk: "Aktif",
      catatan: "Paket Turnkey penuh termasuk pengadaan material oleh mitra",
      linkPdf: "",
      metodeSpk: "Turnkey",
      proyek: "V-Green",
      wilayah: "Jawa Timur",
      jenisSow: "Instalasi EVC",
      kontakMitra: "031-8890404",
      kontakClx: "Wikantiyoso S. (0878-8855-0300) / Hartono (0818-0690-9317)",
      picSite: "Dimas Aditya",
      linkMaps: "https://maps.google.com/?q=-7.262,112.739"
    },
    {
      noSpk: "SPK-CLX-2611-003",
      tglSpk: "2026-11-10",
      tipeSpk: "Survey",
      siteId: "CLX-BDG-003",
      noWoCustomer: "WO-SS-26-003",
      namaLokasi: "SPKLU Paris Van Java Mall",
      tipeCharger: "AC Wallbox 22kW Dual",
      epcName: "PT Energi Nusantara EPC",
      mitra: "PT Mitra Daya Konstruksi",
      nilaiSpk: 125e5,
      approvalCso: "Pending",
      statusSpk: "Draft",
      catatan: "Survey teknis daya eksisting gedung PVJ",
      linkPdf: "",
      metodeSpk: "N/A",
      proyek: "V-Green",
      wilayah: "Jawa Barat",
      jenisSow: "Survey EVC",
      kontakMitra: "021-5550101",
      kontakClx: "Wikantiyoso S. (0878-8855-0300) / Hartono (0818-0690-9317)",
      picSite: "Anisa Putri",
      linkMaps: "https://maps.google.com/?q=-6.889,107.596"
    },
    {
      noSpk: "SPK-CLX-2611-004",
      tglSpk: "2026-11-12",
      tipeSpk: "Cons",
      siteId: "CLX-JKT-002",
      noWoCustomer: "WO-CONS-26-002",
      namaLokasi: "SPKLU Sudirman CBD Tower",
      tipeCharger: "DC Ultra Fast 180kW",
      epcName: "PT Graha Daya Konstruksi",
      mitra: "PT Elektrika Prima Nusantara",
      nilaiSpk: 175e6,
      approvalCso: "Approved",
      statusSpk: "Aktif",
      catatan: "Pekerjaan instalasi CLX, pengadaan material oleh SCM",
      linkPdf: "",
      metodeSpk: "CLX",
      proyek: "V-Green",
      wilayah: "DKI Jakarta",
      jenisSow: "Instalasi EVC",
      kontakMitra: "021-5550202",
      kontakClx: "Wikantiyoso S. (0878-8855-0300) / Hartono (0818-0690-9317)",
      picSite: "Rama Pratama",
      linkMaps: "https://maps.google.com/?q=-6.224,106.809"
    }
  ];
  const procurements = [
    {
      id: "PRC-001",
      noPo: "PO-CLX-2611-001",
      tglPo: "2026-11-04",
      noSpk: "SPK-CLX-2611-001",
      siteId: "CLX-JKT-001",
      namaLokasi: "SPKLU Plaza Senayan Hub",
      metodeSpk: "Mandiri",
      vendor: "PT Elektrika Prima Nusantara",
      kategoriKebutuhan: "Material Project",
      kodeMaterial: "MAT-CHG-120",
      namaMaterial: "DC Fast Charger Unit 120kW Dual CCS2",
      spec: "120kW, IP54, Dual CCS2 Gun, OCPP 1.6J/2.0.1",
      uom: "Unit",
      qty: 1,
      hargaSatuan: 245e6,
      totalHarga: 245e6,
      termin: "TOP 30 Hari",
      approvalCfo: "Approved",
      statusPengadaan: "Disetujui",
      catatan: "Pengadaan charger utama Senayan"
    },
    {
      id: "PRC-002",
      noPo: "PO-CLX-2611-001",
      tglPo: "2026-11-04",
      noSpk: "SPK-CLX-2611-001",
      siteId: "CLX-JKT-001",
      namaLokasi: "SPKLU Plaza Senayan Hub",
      metodeSpk: "Mandiri",
      vendor: "PT Elektrika Prima Nusantara",
      kategoriKebutuhan: "Material Project",
      kodeMaterial: "MAT-PNL-MDP",
      namaMaterial: "Panel MDP & Cubicle Proteksi 250A",
      spec: "MCCB 250A, SPD Type 1+2, Metering Digital",
      uom: "Set",
      qty: 1,
      hargaSatuan: 34e6,
      totalHarga: 34e6,
      termin: "TOP 30 Hari",
      approvalCfo: "Approved",
      statusPengadaan: "Disetujui",
      catatan: "Panel proteksi Senayan"
    },
    {
      id: "PRC-003",
      noPo: "PO-CLX-2611-002",
      tglPo: "2026-11-08",
      noSpk: "SPK-CLX-2611-001",
      siteId: "CLX-JKT-001",
      namaLokasi: "SPKLU Plaza Senayan Hub",
      metodeSpk: "Mandiri",
      vendor: "PT Garda Keselamatan Kerja",
      kategoriKebutuhan: "GA",
      kodeMaterial: "GA-SIGN-01",
      namaMaterial: "Totem Signage & Marka Parkir EV Station",
      spec: "ACP Frame Galvanis + Stiker Reflektif 3M",
      uom: "Set",
      qty: 2,
      hargaSatuan: 85e5,
      totalHarga: 17e6,
      termin: "TOP 14 Hari",
      approvalCfo: "Approved",
      statusPengadaan: "Disetujui",
      catatan: "Kebutuhan GA signage & branding site"
    },
    {
      id: "PRC-004",
      noPo: "PO-CLX-2611-003",
      tglPo: "2026-11-15",
      noSpk: "SPK-CLX-2611-004",
      siteId: "CLX-JKT-002",
      namaLokasi: "SPKLU Sudirman CBD Tower",
      metodeSpk: "Mandiri",
      vendor: "PT Elektrika Prima Nusantara",
      kategoriKebutuhan: "Material Project",
      kodeMaterial: "MAT-KBL-NYY",
      namaMaterial: "Kabel Power NYY 4x95mm Supreme",
      spec: "Cu/PVC/PVC 0.6/1kV SNI SPLN",
      uom: "Meter",
      qty: 40,
      hargaSatuan: 115e4,
      totalHarga: 46e6,
      termin: "DP 30% + Pelunasan 70%",
      approvalCfo: "Pending",
      statusPengadaan: "Diajukan",
      catatan: "Kabel feeder MDP ke dispenser Sudirman"
    }
  ];
  const dbPoMeta = {
    "PO-CLX-2611-001": { statusPo: "Closed", linkPdfPo: "" },
    "PO-CLX-2611-002": { statusPo: "Open", linkPdfPo: "" },
    "PO-CLX-2611-003": { statusPo: "Open", linkPdfPo: "" }
  };
  const gaReadiness = [
    {
      no: 1,
      siteId: "CLX-JKT-001",
      namaLokasi: "SPKLU Plaza Senayan Hub",
      kotaProvinsi: "Jakarta Pusat, DKI Jakarta",
      bdPic: "Rama Pratama",
      statusIzinLandlord: "Selesai",
      statusSik: "Selesai",
      statusNidiSloBpujl: "Proses",
      kesiapanK3: "Selesai",
      targetSelesai: "2026-11-28",
      statusKesiapanGa: "Ready",
      catatan: "SIK Mall terbit, SLO menunggu jadwal inspeksi LIT"
    },
    {
      no: 2,
      siteId: "CLX-JKT-002",
      namaLokasi: "SPKLU Sudirman CBD Tower",
      kotaProvinsi: "Jakarta Selatan, DKI Jakarta",
      bdPic: "Rama Pratama",
      statusIzinLandlord: "Selesai",
      statusSik: "Proses",
      statusNidiSloBpujl: "Belum Mulai",
      kesiapanK3: "Proses",
      targetSelesai: "2026-12-10",
      statusKesiapanGa: "In Progress",
      catatan: "Menunggu approval SIK jam kerja malam dari pengelola gedung"
    },
    {
      no: 3,
      siteId: "CLX-DPS-005",
      namaLokasi: "SPKLU Nusa Dua ITDC Gate",
      kotaProvinsi: "Badung, Bali",
      bdPic: "Anisa Putri",
      statusIzinLandlord: "Selesai",
      statusSik: "Selesai",
      statusNidiSloBpujl: "Selesai",
      kesiapanK3: "Selesai",
      targetSelesai: "2026-11-20",
      statusKesiapanGa: "Ready",
      catatan: "Seluruh perizinan dan K3 telah lengkap"
    }
  ];
  const logistics = [
    {
      id: "LOG-001",
      noDo: "DO-CLX-2611-001",
      noSpk: "SPK-CLX-2611-001",
      noPo: "PO-CLX-2611-001",
      siteId: "CLX-JKT-001",
      namaLokasi: "SPKLU Plaza Senayan Hub",
      metodeSpk: "Mandiri",
      statusKewajibanKirim: "Wajib Kirim (Mandiri)",
      ekspedisi: "CLX Fleet Internal",
      tglKirim: "2026-11-06",
      estimasiTiba: "2026-11-07",
      tglTibaAktual: "2026-11-07",
      statusPengiriman: "Tiba di Site",
      penerimaDiSite: "Agus Setiawan (Site Supervisor)",
      noResi: "CLX-FLT-88012",
      catatan: "Unit charger & panel tiba lengkap dengan segel aman"
    },
    {
      id: "LOG-002",
      noDo: "N/A (TURNKEY)",
      noSpk: "SPK-CLX-2611-002",
      noPo: "-",
      siteId: "CLX-SBY-004",
      namaLokasi: "SPKLU Tunjungan Plaza East",
      metodeSpk: "Turnkey",
      statusKewajibanKirim: "Tidak Perlu Kirim (Turnkey)",
      ekspedisi: "-",
      tglKirim: "-",
      estimasiTiba: "-",
      tglTibaAktual: "-",
      statusPengiriman: "Tidak Perlu Kirim (Turnkey)",
      penerimaDiSite: "Mitra Turnkey",
      noResi: "-",
      catatan: "Logistik material dikelola langsung oleh kontraktor Turnkey"
    },
    {
      id: "LOG-003",
      noDo: "DO-CLX-2611-002",
      noSpk: "SPK-CLX-2611-004",
      noPo: "PO-CLX-2611-003",
      siteId: "CLX-JKT-002",
      namaLokasi: "SPKLU Sudirman CBD Tower",
      metodeSpk: "Mandiri",
      statusKewajibanKirim: "Wajib Kirim (Mandiri)",
      ekspedisi: "Lalamove Heavy Box",
      tglKirim: "2026-11-18",
      estimasiTiba: "2026-11-19",
      tglTibaAktual: "",
      statusPengiriman: "Dalam Pengiriman",
      penerimaDiSite: "Rendra Pratama",
      noResi: "LLM-7749201",
      catatan: "Pengiriman kabel feeder 4x95mm ke area loading dock B2"
    }
  ];
  const goodsReceipts = [
    {
      id: "GR-001",
      noGr: "GR-CLX-2611-001",
      tglGr: "2026-11-07",
      noPo: "PO-CLX-2611-001",
      noDo: "DO-CLX-2611-001",
      noSpk: "SPK-CLX-2611-001",
      siteId: "CLX-JKT-001",
      namaLokasi: "SPKLU Plaza Senayan Hub",
      kategoriKebutuhan: "Material Project",
      kodeMaterial: "MAT-CHG-120",
      namaMaterial: "DC Fast Charger Unit 120kW Dual CCS2",
      uom: "Unit",
      qtyPo: 1,
      qtyDiterima: 1,
      statusPenerimaan: "Diterima Penuh",
      penerimaLogistik: "Budi Santoso",
      catatan: "Serial number terverifikasi & lolos QC fisik"
    },
    {
      id: "GR-002",
      noGr: "GR-CLX-2611-002",
      tglGr: "2026-11-09",
      noPo: "PO-CLX-2611-002",
      noDo: "DO-CLX-2611-001",
      noSpk: "SPK-CLX-2611-001",
      siteId: "CLX-JKT-001",
      namaLokasi: "SPKLU Plaza Senayan Hub",
      kategoriKebutuhan: "GA",
      kodeMaterial: "GA-SIGN-01",
      namaMaterial: "Totem Signage & Marka Parkir EV Station",
      uom: "Set",
      qtyPo: 2,
      qtyDiterima: 2,
      statusPenerimaan: "Diterima Penuh",
      penerimaLogistik: "Dewi Lestari",
      catatan: "Signage diterima gudang GA dalam kondisi baik"
    }
  ];
  const stockProject = [
    {
      kodeMaterial: "MAT-CHG-120",
      namaMaterial: "DC Fast Charger Unit 120kW Dual CCS2",
      spec: "120kW, IP54, Dual CCS2 Gun, OCPP 1.6J/2.0.1",
      uom: "Unit",
      kategori: "Material Project",
      stokAwal: 3,
      qtyMasuk: 1,
      qtyKeluar: 1,
      stokAkhir: 3,
      minStok: 2,
      hargaSatuan: 245e6,
      nilaiStok: 735e6,
      statusStok: "Aman"
    },
    {
      kodeMaterial: "MAT-CHG-022",
      namaMaterial: "AC Commercial Charger 22kW Type-2",
      spec: "22kW 3-Phase, RFID + QRIS Pedestal",
      uom: "Unit",
      kategori: "Material Project",
      stokAwal: 5,
      qtyMasuk: 0,
      qtyKeluar: 3,
      stokAkhir: 2,
      minStok: 4,
      hargaSatuan: 285e5,
      nilaiStok: 57e6,
      statusStok: "Perlu Restock"
    },
    {
      kodeMaterial: "MAT-PNL-MDP",
      namaMaterial: "Panel MDP & Cubicle Proteksi 250A",
      spec: "MCCB 250A, SPD Type 1+2, Metering Digital",
      uom: "Set",
      kategori: "Material Project",
      stokAwal: 2,
      qtyMasuk: 0,
      qtyKeluar: 2,
      stokAkhir: 0,
      minStok: 2,
      hargaSatuan: 34e6,
      nilaiStok: 0,
      statusStok: "Habis"
    }
  ];
  const stockGa = [
    {
      kodeMaterial: "GA-SIGN-01",
      namaMaterial: "Totem Signage & Marka Parkir EV Station",
      spec: "ACP Frame Galvanis + Stiker Reflektif 3M",
      uom: "Set",
      kategori: "GA",
      stokAwal: 4,
      qtyMasuk: 2,
      qtyKeluar: 1,
      stokAkhir: 5,
      minStok: 3,
      hargaSatuan: 85e5,
      nilaiStok: 425e5,
      statusStok: "Aman"
    },
    {
      kodeMaterial: "GA-K3-VEST",
      namaMaterial: "Paket APD K3 Lapangan (Helm, Rompi, Sepatu)",
      spec: "Standar K3 Kelistrikan Tegangan Menengah",
      uom: "Paket",
      kategori: "GA",
      stokAwal: 10,
      qtyMasuk: 0,
      qtyKeluar: 7,
      stokAkhir: 3,
      minStok: 5,
      hargaSatuan: 125e4,
      nilaiStok: 375e4,
      statusStok: "Perlu Restock"
    },
    {
      kodeMaterial: "GA-CCTV-02",
      namaMaterial: "Smart IP Camera Outdoor + NVR 4CH",
      spec: "4MP Night Vision PoE, Cloud Backup",
      uom: "Paket",
      kategori: "GA",
      stokAwal: 6,
      qtyMasuk: 0,
      qtyKeluar: 2,
      stokAkhir: 4,
      minStok: 2,
      hargaSatuan: 475e4,
      nilaiStok: 19e6,
      statusStok: "Aman"
    }
  ];
  return {
    otorisasi,
    querySites,
    masterItems,
    masterDropdown,
    masterSow,
    vendors,
    spks,
    procurements,
    dbPoMeta,
    gaReadiness,
    logistics,
    goodsReceipts,
    stockProject,
    stockGa
  };
}
var init_seedData = __esm({
  "lib/seedData.ts"() {
  }
});

// lib/googleSheets.ts
var googleSheets_exports = {};
__export(googleSheets_exports, {
  classifyGoogleSheetsError: () => classifyGoogleSheetsError,
  isGoogleSheetsConfigured: () => isGoogleSheetsConfigured,
  parseOtorisasiRows: () => parseOtorisasiRows,
  scmRepo: () => scmRepo
});
import { google } from "googleapis";
function getGoogleSheetsCredentials() {
  const stripQuotes = (s) => (s ?? "").trim().replace(/^["']|["']$/g, "").trim();
  let sheetId = stripQuotes(process.env.GOOGLE_SHEET_ID);
  const urlMatch = sheetId.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (urlMatch) {
    sheetId = urlMatch[1];
  }
  let clientEmail = stripQuotes(process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL);
  let rawPrivateKey = stripQuotes(process.env.GOOGLE_PRIVATE_KEY);
  if (rawPrivateKey.startsWith("{")) {
    try {
      const parsed = JSON.parse(rawPrivateKey);
      if (parsed.private_key) rawPrivateKey = parsed.private_key;
      if (!clientEmail && parsed.client_email) clientEmail = parsed.client_email;
    } catch {
    }
  }
  if (!sheetId || !clientEmail || !rawPrivateKey) {
    return null;
  }
  const privateKey = rawPrivateKey.replace(/\\r\\n/g, "\n").replace(/\\\\n/g, "\n").replace(/\\n/g, "\n").replace(/\r/g, "");
  return { sheetId, clientEmail, privateKey };
}
function classifyGoogleSheetsError(err) {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  const lower = msg.toLowerCase();
  if (lower.includes("api has not been used") || lower.includes("accessnotconfigured") || lower.includes("service_disabled") || lower.includes("has not been enabled")) {
    return 'Google Sheets API belum diaktifkan di project Google Cloud Anda. Aktifkan "Google Sheets API" di Google Cloud Console.';
  }
  if (lower.includes("permission") || lower.includes("403") || lower.includes("caller does not have")) {
    return "Akses ke Google Sheet ditolak (403). Pastikan Google Sheet sudah dibagikan (Share sebagai Editor) ke email Service Account.";
  }
  if (lower.includes("requested entity was not found") || lower.includes("404")) {
    return "Google Sheet tidak ditemukan (404). Periksa kembali nilai GOOGLE_SHEET_ID Anda.";
  }
  if (lower.includes("unable to parse range")) {
    return "Tab 'Otorisasi' tidak ditemukan di Google Sheet. Pastikan nama tab persis 'Otorisasi'.";
  }
  if (lower.includes("pem") || lower.includes("private key") || lower.includes("decoder") || lower.includes("unsupported") || lower.includes("invalid_grant")) {
    return "Format GOOGLE_PRIVATE_KEY atau GOOGLE_SERVICE_ACCOUNT_EMAIL tidak valid. Pastikan private key berformat PEM lengkap (-----BEGIN PRIVATE KEY-----).";
  }
  return `Koneksi Google Sheets gagal: ${msg.slice(0, 160)}`;
}
function isGoogleSheetsConfigured() {
  return getGoogleSheetsCredentials() !== null;
}
function getSheetsClient() {
  const creds = getGoogleSheetsCredentials();
  if (!creds) return null;
  if (cachedSheetsClient && cachedSheetsClient.sheetId === creds.sheetId) {
    return cachedSheetsClient;
  }
  const auth = new google.auth.JWT({
    email: creds.clientEmail,
    key: creds.privateKey,
    scopes: ["https://www.googleapis.com/auth/spreadsheets"]
  });
  const client = google.sheets({ version: "v4", auth });
  cachedSheetsClient = { client, sheetId: creds.sheetId };
  return cachedSheetsClient;
}
function parseNumber(val) {
  if (typeof val === "number") return Number.isFinite(val) ? val : 0;
  const cleaned = String(val ?? "").replace(/[^0-9.-]/g, "").trim();
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}
function parseSheetDate(val) {
  const s = String(val ?? "").trim();
  if (!s) return "";
  if (/^\d{4,6}$/.test(s)) {
    const serial = Number(s);
    if (serial > 2e4 && serial < 1e5) {
      const ms = Date.UTC(1899, 11, 30) + serial * 864e5;
      return new Date(ms).toISOString().slice(0, 10);
    }
  }
  return s;
}
function headerIndexMap(headers) {
  const map = /* @__PURE__ */ new Map();
  headers.forEach((h, i) => {
    map.set(h.trim().toLowerCase(), i);
  });
  return map;
}
function colVal(row, map, ...candidates) {
  for (const name of candidates) {
    const idx = map.get(name.toLowerCase());
    if (idx !== void 0 && row[idx] !== void 0) {
      return String(row[idx]).trim();
    }
  }
  return "";
}
async function readSheetValues(range) {
  const ctx = getSheetsClient();
  if (!ctx) return [];
  const res = await ctx.client.spreadsheets.values.get({
    spreadsheetId: ctx.sheetId,
    range,
    valueRenderOption: "UNFORMATTED_VALUE"
  });
  return (res.data.values ?? []).map((row) => row.map((cell) => String(cell ?? "")));
}
async function readSheetFormulas(range) {
  const ctx = getSheetsClient();
  if (!ctx) return [];
  const res = await ctx.client.spreadsheets.values.get({
    spreadsheetId: ctx.sheetId,
    range,
    valueRenderOption: "FORMULA"
  });
  return (res.data.values ?? []).map((row) => row.map((cell) => String(cell ?? "")));
}
async function appendSheetRow(tabRange, values) {
  const ctx = getSheetsClient();
  if (!ctx) return;
  await ctx.client.spreadsheets.values.append({
    spreadsheetId: ctx.sheetId,
    range: tabRange,
    valueInputOption: "USER_ENTERED",
    insertDataOption: "INSERT_ROWS",
    requestBody: { values: [values] }
  });
}
async function updateSheetRowSafe(tabName, rowNumber1Based, endColLetter, values) {
  const ctx = getSheetsClient();
  if (!ctx) return;
  const range = `'${tabName}'!A${rowNumber1Based}:${endColLetter}${rowNumber1Based}`;
  const existingFormulas = (await readSheetFormulas(range))[0] ?? [];
  const merged = values.map((val, idx) => {
    const currentFormula = existingFormulas[idx];
    if (typeof currentFormula === "string" && currentFormula.trim().startsWith("=")) {
      return currentFormula;
    }
    return val === null ? existingFormulas[idx] ?? "" : val;
  });
  await ctx.client.spreadsheets.values.update({
    spreadsheetId: ctx.sheetId,
    range,
    valueInputOption: "USER_ENTERED",
    requestBody: { values: [merged] }
  });
}
async function readSheetValuesOptional(range) {
  try {
    return await readSheetValues(range);
  } catch (err) {
    const msg = err instanceof Error ? err.message.toLowerCase() : String(err ?? "").toLowerCase();
    if (msg.includes("unable to parse range")) {
      return [];
    }
    throw err;
  }
}
function parseOtorisasiRows(rows, includePasswords = false) {
  if (rows.length < 2) return [];
  const normHeader = (h) => h.replace(/\s+/g, " ").replace(/\s*[\/-]\s*/g, "/").trim().toLowerCase();
  const row0 = rows[0] ?? [];
  const row1 = rows[1] ?? [];
  const row1Email = (row1[1] ?? "").trim();
  const row1HasSubheaders = !row1Email.includes("@") && row1.slice(5).some((cell) => {
    const c = cell.trim().toLowerCase();
    return c.includes("scm") || c.includes("procurement") || c.includes("logistic") || c === "ga" || c === "vm" || c.includes("general") || c.includes("div") || c.includes("approval") || c.includes("configuration");
  });
  const colCount = Math.max(row0.length, row1.length, 10);
  let lastMain = "";
  const headerRow = [];
  for (let idx = 0; idx < colCount; idx++) {
    const rawMain = (row0[idx] ?? "").trim();
    if (rawMain) {
      lastMain = rawMain;
    }
    if (row1HasSubheaders) {
      const sub = (row1[idx] ?? "").trim();
      const effectiveMain = rawMain || (idx >= 5 ? lastMain : "");
      if (sub && effectiveMain && !sub.toLowerCase().includes(effectiveMain.toLowerCase())) {
        headerRow.push(`${effectiveMain}/${sub}`);
      } else {
        headerRow.push(sub || rawMain);
      }
    } else {
      headerRow.push(rawMain);
    }
  }
  const headers = /* @__PURE__ */ new Map();
  headerRow.forEach((h, i) => {
    const normalized = normHeader(h);
    if (normalized) headers.set(normalized, i);
  });
  const getCell = (row, fallbackIdx, ...aliases) => {
    for (const alias of aliases) {
      const norm = normHeader(alias);
      const exactIdx = headers.get(norm);
      if (exactIdx !== void 0 && row[exactIdx] !== void 0) {
        return String(row[exactIdx]).trim();
      }
      for (const [hdrName, hdrIdx] of headers.entries()) {
        if (hdrName.endsWith(`/${norm}`) || hdrName === norm) {
          return String(row[hdrIdx] ?? "").trim();
        }
      }
    }
    if (fallbackIdx < 0) return "";
    return String(row[fallbackIdx] ?? "").trim();
  };
  const dataStartRow = row1HasSubheaders ? 2 : 1;
  return rows.slice(dataStartRow).filter((r) => {
    const email = getCell(r, 1, "Email", "E-mail");
    const userName = getCell(r, 2, "User Name", "Username", "Nama");
    return Boolean(email || userName);
  }).map((r, idx) => {
    const role = getCell(r, 3, "Role", "Jabatan");
    const rawScm = getCell(r, 5, "Hak Akses - SCM", "Hak Akses/SCM", "Hak Akses/SCM Div", "SCM", "SCM Dept");
    const rawGa = getCell(r, 6, "Hak Akses - GA", "Hak Akses/GA", "Hak Akses/General", "GA", "GA Dept", "General");
    const rawProcurement = getCell(r, 7, "Hak Akses - Procurement", "Hak Akses/Procurement", "Procurement", "Procurement Dept");
    const rawVm = getCell(r, 8, "Hak Akses - VM", "Hak Akses/VM", "VM", "VM Dept", "Vendor Management");
    const rawLogistic = getCell(r, 9, "Hak Akses - Logistic", "Hak Akses/Logistic", "Logistic", "Logistic Dept", "Logistik");
    const rawApprovalCoo = getCell(r, -1, "Hak Akses - Approval COO", "Hak Akses/Approval COO", "Approval COO");
    const rawApprovalCfo = getCell(r, -1, "Hak Akses - Approval CFO", "Hak Akses/Approval CFO", "Approval CFO");
    const rawConfig = getCell(r, -1, "Hak Akses - Configuration", "Hak Akses/Configuration", "Configuration");
    const rawFlagsEmpty = [rawScm, rawGa, rawProcurement, rawVm, rawLogistic].every((f) => f === "");
    const parsedPerms = {
      scm: parseSheetFlag(rawScm),
      ga: parseSheetFlag(rawGa),
      procurement: parseSheetFlag(rawProcurement),
      vm: parseSheetFlag(rawVm),
      logistic: parseSheetFlag(rawLogistic),
      ...rawApprovalCoo !== "" ? { approvalCOO: parseSheetFlag(rawApprovalCoo) } : {},
      ...rawApprovalCfo !== "" ? { approvalCFO: parseSheetFlag(rawApprovalCfo) } : {},
      ...rawConfig !== "" ? { configuration: parseSheetFlag(rawConfig) } : {}
    };
    return {
      no: parseNumber(getCell(r, 0, "No")) || idx + 1,
      email: getCell(r, 1, "Email", "E-mail"),
      userName: getCell(r, 2, "User Name", "Username", "Nama"),
      role,
      password: includePasswords ? getCell(r, 4, "Password", "Pass") : void 0,
      permissions: applyRoleBaselinePermissions(role, parsedPerms, rawFlagsEmpty)
    };
  });
}
var cachedSheetsClient, memoryStore, scmRepo;
var init_googleSheets = __esm({
  "lib/googleSheets.ts"() {
    init_rbac();
    init_scmRules();
    init_seedData();
    cachedSheetsClient = null;
    memoryStore = createInitialSeedStore();
    scmRepo = {
      isLiveSheets() {
        return isGoogleSheetsConfigured();
      },
      async getOtorisasiUsers(includePasswords = false) {
        if (!isGoogleSheetsConfigured()) {
          return memoryStore.otorisasi.map((u) => ({
            ...u,
            password: includePasswords ? u.password : void 0
          }));
        }
        const rows = await readSheetValues("Otorisasi!A1:Z50");
        return parseOtorisasiRows(rows, includePasswords);
      },
      async upsertOtorisasiUser(input) {
        if (!isGoogleSheetsConfigured()) {
          const idx = memoryStore.otorisasi.findIndex(
            (u) => u.email.toLowerCase() === input.email.toLowerCase()
          );
          if (idx >= 0) {
            const existing = memoryStore.otorisasi[idx];
            memoryStore.otorisasi[idx] = {
              ...existing,
              userName: input.userName,
              role: input.role,
              permissions: input.permissions,
              password: input.passwordHash ?? existing.password
            };
          } else {
            memoryStore.otorisasi.push({
              no: memoryStore.otorisasi.length + 1,
              email: input.email,
              userName: input.userName,
              role: input.role,
              password: input.passwordHash,
              permissions: input.permissions
            });
          }
          return {
            no: idx >= 0 ? memoryStore.otorisasi[idx].no : memoryStore.otorisasi.length,
            email: input.email,
            userName: input.userName,
            role: input.role,
            permissions: input.permissions
          };
        }
        const rows = await readSheetValues("Otorisasi!A1:Z50");
        const headers = rows.length > 0 ? headerIndexMap(rows[0]) : /* @__PURE__ */ new Map();
        let matchRowIndex = -1;
        for (let i = 1; i < rows.length; i++) {
          const emailCell = colVal(rows[i], headers, "Email", "E-mail") || String(rows[i][1] ?? "").trim();
          if (emailCell.toLowerCase() === input.email.toLowerCase()) {
            matchRowIndex = i + 1;
            break;
          }
        }
        const rowArray = [
          input.no || rows.length,
          input.email,
          input.userName,
          input.role,
          input.passwordHash ?? null,
          formatSheetFlag(input.permissions.scm),
          formatSheetFlag(input.permissions.ga),
          formatSheetFlag(input.permissions.procurement),
          formatSheetFlag(input.permissions.vm),
          formatSheetFlag(input.permissions.logistic)
        ];
        if (matchRowIndex > 1) {
          await updateSheetRowSafe("Otorisasi", matchRowIndex, "J", rowArray);
        } else {
          await appendSheetRow("Otorisasi!A1:J50", rowArray.map((v) => v ?? ""));
        }
        return {
          no: Number(rowArray[0]),
          email: input.email,
          userName: input.userName,
          role: input.role,
          permissions: input.permissions
        };
      },
      async getQuerySites() {
        if (!isGoogleSheetsConfigured()) {
          return memoryStore.querySites;
        }
        const [mainRows, axRows] = await Promise.all([
          readSheetValuesOptional("Query!A1:AR3676"),
          readSheetValuesOptional("Query!AX1:AX3676")
        ]);
        if (mainRows.length < 2) return [];
        const headers = headerIndexMap(mainRows[0]);
        const sites = [];
        for (let i = 1; i < mainRows.length; i++) {
          const r = mainRows[i];
          const axSiteId = (axRows[i]?.[0] ?? "").trim();
          const siteId = axSiteId || colVal(r, headers, "Site ID");
          if (!siteId) continue;
          sites.push({
            siteId,
            epcName: colVal(r, headers, "EPC Name"),
            chargingType: colVal(r, headers, "Charging Type"),
            projectStatus: colVal(r, headers, "Project Status"),
            locationName: colVal(r, headers, "Project / Location Name", "Location Name"),
            address: colVal(r, headers, "Address"),
            googleMapUrl: colVal(r, headers, "Google Map URL", "Google Maps URL", "Link Maps"),
            province: colVal(r, headers, "Province"),
            city: colVal(r, headers, "City"),
            bdPic: colVal(r, headers, "BD PIC"),
            ssWoNumber: colVal(r, headers, "SS WO number", "SS WO Number"),
            consWoNumber: colVal(r, headers, "Cons WO number", "Cons WO Number")
          });
        }
        return sites;
      },
      async getMasterSow() {
        if (!isGoogleSheetsConfigured()) {
          return memoryStore.masterSow;
        }
        const rows = await readSheetValuesOptional("'Master SOW'!A1:D200");
        if (rows.length < 2) return memoryStore.masterSow;
        const headers = headerIndexMap(rows[0]);
        return rows.slice(1).filter((r) => Boolean(colVal(r, headers, "Kode Pekerjaan"))).map((r, idx) => ({
          kodePekerjaan: colVal(r, headers, "Kode Pekerjaan"),
          no: parseNumber(colVal(r, headers, "No")) || idx + 1,
          deskripsiPekerjaan: colVal(r, headers, "Deskripsi Pekerjaan", "Uraian Pekerjaan"),
          targetPenyelesaian: colVal(r, headers, "Target Penyelesaian")
        }));
      },
      async getMasterItems() {
        if (!isGoogleSheetsConfigured()) {
          return memoryStore.masterItems;
        }
        const rows = await readSheetValuesOptional("'Master Item'!A1:G49");
        if (rows.length < 2) return [];
        const headers = headerIndexMap(rows[0]);
        return rows.slice(1).filter((r) => Boolean(colVal(r, headers, "Material Code"))).map((r) => {
          const rawCat = colVal(r, headers, "Category");
          const category = rawCat.toUpperCase() === "GA" ? "GA" : "Material Project";
          return {
            materialCode: colVal(r, headers, "Material Code"),
            materialName: colVal(r, headers, "Material Name"),
            spec: colVal(r, headers, "Spec"),
            uom: colVal(r, headers, "Uom", "UoM"),
            type: colVal(r, headers, "Type"),
            price: parseNumber(colVal(r, headers, "Price")),
            category
          };
        });
      },
      async getMasterDropdown() {
        if (!isGoogleSheetsConfigured()) {
          return memoryStore.masterDropdown;
        }
        const rows = await readSheetValuesOptional("'Master Dropdown'!A1:H50");
        if (rows.length < 2) return memoryStore.masterDropdown;
        const headers = headerIndexMap(rows[0]);
        const collect = (colName) => {
          const idx = headers.get(colName.toLowerCase());
          if (idx === void 0) return [];
          const set = /* @__PURE__ */ new Set();
          for (let i = 1; i < rows.length; i++) {
            const val = (rows[i]?.[idx] ?? "").trim();
            if (val) set.add(val);
          }
          return Array.from(set);
        };
        return {
          mitra: collect("Mitra"),
          noTlpn: collect("No. Tlpn"),
          chargerType: collect("Charger Type"),
          epcName: collect("EPC Name"),
          masterSow: collect("Master SOW"),
          expedition: collect("Expedition"),
          projectName: collect("Project Name"),
          termin: collect("Termin")
        };
      },
      async getVendors() {
        const [spks, procurements] = await Promise.all([this.getSpks(), this.getProcurements()]);
        if (!isGoogleSheetsConfigured()) {
          return computeVendorDynamicMetrics(memoryStore.vendors, spks, procurements);
        }
        const rows = await readSheetValuesOptional("'Vendor Management'!A1:L");
        if (rows.length < 2) return [];
        const headers = headerIndexMap(rows[0]);
        const list = rows.slice(1).filter((r) => Boolean(colVal(r, headers, "ID Vendor", "Nama Vendor"))).map((r) => ({
          idVendor: colVal(r, headers, "ID Vendor"),
          namaVendor: colVal(r, headers, "Nama Vendor"),
          kategori: colVal(r, headers, "Kategori"),
          pic: colVal(r, headers, "PIC"),
          noTelp: colVal(r, headers, "No. Telp"),
          email: colVal(r, headers, "Email"),
          statusKontrak: colVal(r, headers, "Status Kontrak") || "Aktif",
          tglBerakhirKontrak: colVal(r, headers, "Tgl Berakhir Kontrak"),
          totalSpkAktif: parseNumber(colVal(r, headers, "Total SPK Aktif")),
          totalNilaiPo: parseNumber(colVal(r, headers, "Total Nilai PO")),
          ratingSla: parseNumber(colVal(r, headers, "Rating SLA")) || 4.5,
          catatan: colVal(r, headers, "Catatan")
        }));
        return computeVendorDynamicMetrics(list, spks, procurements);
      },
      async saveVendor(vendor, isEdit) {
        if (!isGoogleSheetsConfigured()) {
          const idx = memoryStore.vendors.findIndex((v) => v.idVendor === vendor.idVendor);
          if (idx >= 0) {
            memoryStore.vendors[idx] = vendor;
          } else {
            memoryStore.vendors.unshift(vendor);
          }
          return vendor;
        }
        const rows = await readSheetValuesOptional("'Vendor Management'!A1:L");
        const headers = rows.length > 0 ? headerIndexMap(rows[0]) : /* @__PURE__ */ new Map();
        const rowPayload = [
          vendor.idVendor,
          vendor.namaVendor,
          vendor.kategori,
          vendor.pic,
          vendor.noTelp,
          vendor.email,
          vendor.statusKontrak,
          vendor.tglBerakhirKontrak,
          null,
          // Preserve formula Total SPK Aktif
          null,
          // Preserve formula Total Nilai PO
          vendor.ratingSla,
          vendor.catatan
        ];
        if (isEdit) {
          let rowNum = -1;
          for (let i = 1; i < rows.length; i++) {
            if (colVal(rows[i], headers, "ID Vendor") === vendor.idVendor) {
              rowNum = i + 1;
              break;
            }
          }
          if (rowNum > 1) {
            await updateSheetRowSafe("Vendor Management", rowNum, "L", rowPayload);
            return vendor;
          }
        }
        await appendSheetRow("'Vendor Management'!A1:L", rowPayload.map((v) => v ?? ""));
        return vendor;
      },
      async getSpks() {
        if (!isGoogleSheetsConfigured()) {
          return memoryStore.spks;
        }
        const rows = await readSheetValuesOptional("'SPK Management'!A1:V");
        if (rows.length < 2) return [];
        const headers = headerIndexMap(rows[0]);
        return rows.slice(1).filter((r) => Boolean(colVal(r, headers, "No. SPK"))).map((r) => ({
          noSpk: colVal(r, headers, "No. SPK"),
          tglSpk: parseSheetDate(colVal(r, headers, "Tgl SPK")),
          tipeSpk: colVal(r, headers, "Tipe SPK") || "Cons",
          siteId: colVal(r, headers, "Site ID"),
          noWoCustomer: colVal(r, headers, "No. WO Customer"),
          namaLokasi: colVal(r, headers, "Nama Lokasi"),
          tipeCharger: colVal(r, headers, "Tipe Charger"),
          epcName: colVal(r, headers, "EPC Name"),
          mitra: colVal(r, headers, "Mitra"),
          nilaiSpk: parseNumber(colVal(r, headers, "Nilai SPK/BOQ")),
          approvalCso: colVal(r, headers, "Approval CSO") || "Pending",
          statusSpk: colVal(r, headers, "Status SPK") || "Draft",
          catatan: colVal(r, headers, "Catatan"),
          linkPdf: colVal(r, headers, "Link PDF"),
          metodeSpk: colVal(r, headers, "Metode SPK") || "N/A",
          proyek: colVal(r, headers, "Proyek"),
          wilayah: colVal(r, headers, "Wilayah / Provinsi", "Wilayah"),
          jenisSow: colVal(r, headers, "Jenis SOW"),
          kontakMitra: colVal(r, headers, "Kontak Mitra"),
          kontakClx: colVal(r, headers, "Kontak CLX"),
          picSite: colVal(r, headers, "PIC Site"),
          linkMaps: colVal(r, headers, "Link Maps")
        }));
      },
      async saveSpk(spk, isEdit) {
        if (!isGoogleSheetsConfigured()) {
          const idx = memoryStore.spks.findIndex((s) => s.noSpk === spk.noSpk);
          if (idx >= 0) {
            memoryStore.spks[idx] = spk;
          } else {
            memoryStore.spks.unshift(spk);
          }
          return spk;
        }
        const rowPayload = [
          spk.noSpk,
          spk.tglSpk,
          spk.tipeSpk,
          spk.siteId,
          spk.noWoCustomer,
          spk.namaLokasi,
          spk.tipeCharger,
          spk.epcName,
          spk.mitra,
          spk.nilaiSpk,
          spk.approvalCso,
          spk.statusSpk,
          spk.catatan,
          spk.linkPdf,
          spk.metodeSpk,
          spk.proyek ?? "",
          spk.wilayah ?? "",
          spk.jenisSow ?? "",
          spk.kontakMitra ?? "",
          spk.kontakClx ?? "",
          spk.picSite ?? "",
          spk.linkMaps ?? ""
        ];
        if (isEdit) {
          const rows = await readSheetValuesOptional("'SPK Management'!A1:V");
          const headers = rows.length > 0 ? headerIndexMap(rows[0]) : /* @__PURE__ */ new Map();
          for (let i = 1; i < rows.length; i++) {
            if (colVal(rows[i], headers, "No. SPK") === spk.noSpk) {
              await updateSheetRowSafe("SPK Management", i + 1, "V", rowPayload);
              return spk;
            }
          }
        }
        await appendSheetRow("'SPK Management'!A1:V", rowPayload.map((v) => v ?? ""));
        return spk;
      },
      async getProcurements() {
        if (!isGoogleSheetsConfigured()) {
          return memoryStore.procurements;
        }
        const rows = await readSheetValuesOptional("Procurement!A1:T");
        if (rows.length < 2) return [];
        const headers = headerIndexMap(rows[0]);
        return rows.slice(1).filter((r) => Boolean(colVal(r, headers, "No. PO"))).map((r, idx) => {
          const qty = parseNumber(colVal(r, headers, "Qty"));
          const hargaSatuan = parseNumber(colVal(r, headers, "Harga Satuan"));
          const totalHarga = parseNumber(colVal(r, headers, "Total Harga")) || calculatePoLineTotal(qty, hargaSatuan);
          return {
            id: colVal(r, headers, "ID") || `PRC-${idx + 1}`,
            noPo: colVal(r, headers, "No. PO"),
            tglPo: colVal(r, headers, "Tgl PO"),
            noSpk: colVal(r, headers, "No. SPK"),
            siteId: colVal(r, headers, "Site ID"),
            namaLokasi: colVal(r, headers, "Nama Lokasi"),
            metodeSpk: colVal(r, headers, "Metode SPK") || "Mandiri",
            vendor: colVal(r, headers, "Vendor", "Mitra"),
            kategoriKebutuhan: colVal(r, headers, "Kategori Kebutuhan") === "GA" ? "GA" : "Material Project",
            kodeMaterial: colVal(r, headers, "Kode Material"),
            namaMaterial: colVal(r, headers, "Nama Material"),
            spec: colVal(r, headers, "Spec"),
            uom: colVal(r, headers, "UoM", "Uom"),
            qty,
            hargaSatuan,
            totalHarga,
            termin: colVal(r, headers, "Termin"),
            approvalCfo: colVal(r, headers, "Approval CFO") || "Pending",
            statusPengadaan: colVal(r, headers, "Status Pengadaan") || "Diajukan",
            catatan: colVal(r, headers, "Catatan")
          };
        });
      },
      async addProcurement(item) {
        if (!isGoogleSheetsConfigured()) {
          memoryStore.procurements.unshift(item);
          return item;
        }
        await appendSheetRow("Procurement!A1:T", [
          item.id,
          item.noPo,
          item.tglPo,
          item.noSpk,
          item.siteId,
          item.namaLokasi,
          item.metodeSpk,
          item.vendor,
          item.kategoriKebutuhan,
          item.kodeMaterial,
          item.namaMaterial,
          item.spec,
          item.uom,
          item.qty,
          item.hargaSatuan,
          item.totalHarga,
          item.termin,
          item.approvalCfo,
          item.statusPengadaan,
          item.catatan
        ]);
        return item;
      },
      async getDbPos() {
        const procurements = await this.getProcurements();
        if (!isGoogleSheetsConfigured()) {
          const metaMap2 = new Map(Object.entries(memoryStore.dbPoMeta));
          return aggregateDbPoRecords(procurements, metaMap2);
        }
        const rows = await readSheetValuesOptional("'DB PO'!A1:P");
        const metaMap = /* @__PURE__ */ new Map();
        if (rows.length >= 2) {
          const headers = headerIndexMap(rows[0]);
          for (const r of rows.slice(1)) {
            const noPo = colVal(r, headers, "No. PO");
            if (!noPo) continue;
            metaMap.set(noPo, {
              approvalCfo: colVal(r, headers, "Approval CFO") || "Pending",
              statusPo: colVal(r, headers, "Status PO") || "Open",
              linkPdfPo: colVal(r, headers, "Link PDF PO"),
              catatan: colVal(r, headers, "Catatan")
            });
          }
        }
        return aggregateDbPoRecords(procurements, metaMap);
      },
      async updateDbPoMeta(noPo, patch) {
        if (!isGoogleSheetsConfigured()) {
          memoryStore.dbPoMeta[noPo] = { ...memoryStore.dbPoMeta[noPo], ...patch };
          if (patch.approvalCfo) {
            memoryStore.procurements = memoryStore.procurements.map(
              (p) => p.noPo === noPo ? {
                ...p,
                approvalCfo: patch.approvalCfo,
                statusPengadaan: patch.approvalCfo === "Approved" ? "Disetujui" : patch.approvalCfo === "Rejected" ? "Ditolak" : p.statusPengadaan
              } : p
            );
          }
          return;
        }
        const dbPos = await this.getDbPos();
        const current = dbPos.find((d) => d.noPo === noPo);
        if (!current) return;
        const rows = await readSheetValuesOptional("'DB PO'!A1:P");
        const headers = rows.length > 0 ? headerIndexMap(rows[0]) : /* @__PURE__ */ new Map();
        const rowPayload = [
          current.noPo,
          current.tglPo,
          current.noSpk,
          current.siteId,
          current.namaLokasi,
          current.vendor,
          current.kategoriKebutuhan,
          null,
          // Formula Total Item
          null,
          // Formula Total Nilai PO
          null,
          // Formula PPN 11%
          null,
          // Formula Grand Total
          current.termin,
          patch.approvalCfo ?? current.approvalCfo,
          patch.statusPo ?? current.statusPo,
          patch.linkPdfPo ?? current.linkPdfPo,
          patch.catatan ?? current.catatan
        ];
        for (let i = 1; i < rows.length; i++) {
          if (colVal(rows[i], headers, "No. PO") === noPo) {
            await updateSheetRowSafe("DB PO", i + 1, "P", rowPayload);
            return;
          }
        }
        await appendSheetRow("'DB PO'!A1:P", rowPayload.map((v) => v ?? ""));
      },
      async getGaReadiness() {
        if (!isGoogleSheetsConfigured()) {
          return memoryStore.gaReadiness;
        }
        const rows = await readSheetValuesOptional("'GA & Site Readiness'!A1:L");
        if (rows.length < 2) return [];
        const headers = headerIndexMap(rows[0]);
        return rows.slice(1).filter((r) => Boolean(colVal(r, headers, "Site ID"))).map((r, idx) => ({
          no: parseNumber(colVal(r, headers, "No")) || idx + 1,
          siteId: colVal(r, headers, "Site ID"),
          namaLokasi: colVal(r, headers, "Nama Lokasi"),
          kotaProvinsi: colVal(r, headers, "Kota/Provinsi"),
          bdPic: colVal(r, headers, "BD PIC"),
          statusIzinLandlord: colVal(r, headers, "Status Izin Landlord") || "Belum Mulai",
          statusSik: colVal(r, headers, "Status SIK") || "Belum Mulai",
          statusNidiSloBpujl: colVal(r, headers, "Status NIDI/SLO/BPUJL") || "Belum Mulai",
          kesiapanK3: colVal(r, headers, "Kesiapan K3 & Operasional") || "Belum Mulai",
          targetSelesai: colVal(r, headers, "Target Selesai"),
          statusKesiapanGa: colVal(r, headers, "Status Kesiapan GA") || "In Progress",
          catatan: colVal(r, headers, "Catatan")
        }));
      },
      async saveGaReadiness(record, isEdit) {
        if (!isGoogleSheetsConfigured()) {
          const idx = memoryStore.gaReadiness.findIndex((g) => g.siteId === record.siteId);
          if (idx >= 0) {
            memoryStore.gaReadiness[idx] = record;
          } else {
            memoryStore.gaReadiness.unshift({ ...record, no: memoryStore.gaReadiness.length + 1 });
          }
          return record;
        }
        const rows = await readSheetValuesOptional("'GA & Site Readiness'!A1:L");
        const headers = rows.length > 0 ? headerIndexMap(rows[0]) : /* @__PURE__ */ new Map();
        const rowPayload = [
          record.no || rows.length,
          record.siteId,
          record.namaLokasi,
          record.kotaProvinsi,
          record.bdPic,
          record.statusIzinLandlord,
          record.statusSik,
          record.statusNidiSloBpujl,
          record.kesiapanK3,
          record.targetSelesai,
          record.statusKesiapanGa,
          record.catatan
        ];
        if (isEdit) {
          for (let i = 1; i < rows.length; i++) {
            if (colVal(rows[i], headers, "Site ID") === record.siteId) {
              await updateSheetRowSafe("GA & Site Readiness", i + 1, "L", rowPayload);
              return record;
            }
          }
        }
        await appendSheetRow("'GA & Site Readiness'!A1:L", rowPayload.map((v) => v ?? ""));
        return record;
      },
      async getLogistics() {
        if (!isGoogleSheetsConfigured()) {
          return memoryStore.logistics;
        }
        const rows = await readSheetValuesOptional("'Logistic & Delivery'!A1:S");
        if (rows.length < 2) return [];
        const headers = headerIndexMap(rows[0]);
        return rows.slice(1).filter((r) => Boolean(colVal(r, headers, "No. SPK", "No. DO"))).map((r, idx) => ({
          id: colVal(r, headers, "ID") || `LOG-${idx + 1}`,
          noDo: colVal(r, headers, "No. DO"),
          noSpk: colVal(r, headers, "No. SPK"),
          noPo: colVal(r, headers, "No. PO"),
          siteId: colVal(r, headers, "Site ID"),
          namaLokasi: colVal(r, headers, "Nama Lokasi"),
          metodeSpk: colVal(r, headers, "Metode SPK") || "Mandiri",
          statusKewajibanKirim: colVal(
            r,
            headers,
            "Status Kewajiban Kirim"
          ) || "Wajib Kirim (Mandiri)",
          ekspedisi: colVal(r, headers, "Ekspedisi"),
          tglKirim: colVal(r, headers, "Tgl Kirim"),
          estimasiTiba: colVal(r, headers, "Estimasi Tiba"),
          tglTibaAktual: colVal(r, headers, "Tgl Tiba Aktual"),
          statusPengiriman: colVal(r, headers, "Status Pengiriman") || "Menunggu Pickup",
          penerimaDiSite: colVal(r, headers, "Penerima di Site"),
          noResi: colVal(r, headers, "No. Resi"),
          catatan: colVal(r, headers, "Catatan")
        }));
      },
      async saveLogistic(record, isEdit) {
        if (!isGoogleSheetsConfigured()) {
          const idx = memoryStore.logistics.findIndex((l) => l.id === record.id);
          if (idx >= 0) {
            memoryStore.logistics[idx] = record;
          } else {
            memoryStore.logistics.unshift(record);
          }
          return record;
        }
        const rowPayload = [
          record.id,
          record.noDo,
          record.noSpk,
          record.noPo,
          record.siteId,
          record.namaLokasi,
          record.metodeSpk,
          record.statusKewajibanKirim,
          record.ekspedisi,
          record.tglKirim,
          record.estimasiTiba,
          record.tglTibaAktual,
          record.statusPengiriman,
          record.penerimaDiSite,
          record.noResi,
          record.catatan
        ];
        if (isEdit) {
          const rows = await readSheetValuesOptional("'Logistic & Delivery'!A1:S");
          const headers = rows.length > 0 ? headerIndexMap(rows[0]) : /* @__PURE__ */ new Map();
          for (let i = 1; i < rows.length; i++) {
            if (colVal(rows[i], headers, "ID", "No. DO") === record.id) {
              await updateSheetRowSafe("Logistic & Delivery", i + 1, "S", rowPayload);
              return record;
            }
          }
        }
        await appendSheetRow("'Logistic & Delivery'!A1:S", rowPayload.map((v) => v ?? ""));
        return record;
      },
      async getGoodsReceipts() {
        if (!isGoogleSheetsConfigured()) {
          return memoryStore.goodsReceipts;
        }
        const rows = await readSheetValuesOptional("'Goods Receipt'!A1:Q");
        if (rows.length < 2) return [];
        const headers = headerIndexMap(rows[0]);
        return rows.slice(1).filter((r) => Boolean(colVal(r, headers, "No. GR"))).map((r, idx) => ({
          id: colVal(r, headers, "ID") || `GR-${idx + 1}`,
          noGr: colVal(r, headers, "No. GR"),
          tglGr: colVal(r, headers, "Tgl GR"),
          noPo: colVal(r, headers, "No. PO"),
          noDo: colVal(r, headers, "No. DO"),
          noSpk: colVal(r, headers, "No. SPK"),
          siteId: colVal(r, headers, "Site ID"),
          namaLokasi: colVal(r, headers, "Nama Lokasi"),
          kategoriKebutuhan: colVal(r, headers, "Kategori Kebutuhan") === "GA" ? "GA" : "Material Project",
          kodeMaterial: colVal(r, headers, "Kode Material"),
          namaMaterial: colVal(r, headers, "Nama Material"),
          uom: colVal(r, headers, "UoM", "Uom"),
          qtyPo: parseNumber(colVal(r, headers, "Qty PO")),
          qtyDiterima: parseNumber(colVal(r, headers, "Qty Diterima")),
          statusPenerimaan: colVal(r, headers, "Status Penerimaan") || "Pending QC",
          penerimaLogistik: colVal(r, headers, "Penerima (Logistik)", "Penerima Logistik"),
          catatan: colVal(r, headers, "Catatan")
        }));
      },
      async addGoodsReceipt(record, unitPrice, spec) {
        const [stockProject, stockGa] = await Promise.all([this.getStockProject(), this.getStockGa()]);
        const stockResult = applyGoodsReceiptToStock(record, unitPrice, spec, stockProject, stockGa);
        if (!isGoogleSheetsConfigured()) {
          memoryStore.goodsReceipts.unshift(record);
          memoryStore.stockProject = stockResult.updatedProject;
          memoryStore.stockGa = stockResult.updatedGa;
          return { gr: record, stockTabUpdated: stockResult.targetTab };
        }
        await appendSheetRow("'Goods Receipt'!A1:Q", [
          record.id,
          record.noGr,
          record.tglGr,
          record.noPo,
          record.noDo,
          record.noSpk,
          record.siteId,
          record.namaLokasi,
          record.kategoriKebutuhan,
          record.kodeMaterial,
          record.namaMaterial,
          record.uom,
          record.qtyPo,
          record.qtyDiterima,
          record.statusPenerimaan,
          record.penerimaLogistik,
          record.catatan
        ]);
        if (stockResult.targetTab) {
          const targetList = stockResult.targetTab === "Stock Management" ? stockResult.updatedProject : stockResult.updatedGa;
          const updatedItem = targetList.find((s) => s.kodeMaterial === record.kodeMaterial);
          if (updatedItem) {
            await this.upsertStockItem(stockResult.targetTab, updatedItem);
          }
        }
        return { gr: record, stockTabUpdated: stockResult.targetTab };
      },
      async getStockProject() {
        if (!isGoogleSheetsConfigured()) {
          return memoryStore.stockProject;
        }
        return this.readStockTab("Stock Management", "Material Project");
      },
      async getStockGa() {
        if (!isGoogleSheetsConfigured()) {
          return memoryStore.stockGa;
        }
        return this.readStockTab("Stock GA", "GA");
      },
      async readStockTab(tabName, defaultCategory) {
        const rows = await readSheetValuesOptional(`'${tabName}'!A1:K`);
        if (rows.length < 2) return [];
        const headers = headerIndexMap(rows[0]);
        return rows.slice(1).filter((r) => Boolean(colVal(r, headers, "Kode Material"))).map((r) => {
          const stokAwal = parseNumber(colVal(r, headers, "Stok Awal"));
          const qtyMasuk = parseNumber(colVal(r, headers, "Qty Masuk"));
          const qtyKeluar = parseNumber(colVal(r, headers, "Qty Keluar"));
          const stokAkhir = parseNumber(colVal(r, headers, "Stok Akhir")) || Math.max(0, stokAwal + qtyMasuk - qtyKeluar);
          const minStok = parseNumber(colVal(r, headers, "Min Stok")) || 5;
          const hargaSatuan = parseNumber(colVal(r, headers, "Harga Satuan"));
          return {
            kodeMaterial: colVal(r, headers, "Kode Material"),
            namaMaterial: colVal(r, headers, "Nama Material"),
            spec: colVal(r, headers, "Spec"),
            uom: colVal(r, headers, "UoM", "Uom"),
            kategori: defaultCategory,
            stokAwal,
            qtyMasuk,
            qtyKeluar,
            stokAkhir,
            minStok,
            hargaSatuan,
            nilaiStok: parseNumber(colVal(r, headers, "Nilai Stok")) || stokAkhir * hargaSatuan,
            statusStok: calculateStockStatus(stokAkhir, minStok)
          };
        });
      },
      async upsertStockItem(tabName, item) {
        if (!isGoogleSheetsConfigured()) {
          const target = tabName === "Stock Management" ? memoryStore.stockProject : memoryStore.stockGa;
          const idx = target.findIndex((s) => s.kodeMaterial === item.kodeMaterial);
          if (idx >= 0) {
            target[idx] = item;
          } else {
            target.unshift(item);
          }
          return item;
        }
        const rows = await readSheetValuesOptional(`'${tabName}'!A1:K`);
        const headers = rows.length > 0 ? headerIndexMap(rows[0]) : /* @__PURE__ */ new Map();
        const rowPayload = [
          item.kodeMaterial,
          item.namaMaterial,
          item.spec,
          item.uom,
          item.stokAwal,
          item.qtyMasuk,
          item.qtyKeluar,
          null,
          // Formula Stok Akhir
          item.minStok,
          item.hargaSatuan,
          null
          // Formula Nilai Stok
        ];
        for (let i = 1; i < rows.length; i++) {
          if (colVal(rows[i], headers, "Kode Material") === item.kodeMaterial) {
            await updateSheetRowSafe(tabName, i + 1, "K", rowPayload);
            return item;
          }
        }
        await appendSheetRow(`'${tabName}'!A1:K`, rowPayload.map((v) => v ?? ""));
        return item;
      },
      async getDashboardSummary() {
        const [sites, spks, procurements, logistics, goodsReceipts, stockProject, stockGa] = await Promise.all([
          this.getQuerySites(),
          this.getSpks(),
          this.getProcurements(),
          this.getLogistics(),
          this.getGoodsReceipts(),
          this.getStockProject(),
          this.getStockGa()
        ]);
        return computeDashboardSummary({
          sites,
          spks,
          procurements,
          logistics,
          goodsReceipts,
          stockProject,
          stockGa
        });
      }
    };
  }
});

// server/vercelEntry.ts
import express2 from "express";

// server/apiRouter.ts
init_auth();
init_googleSheets();
init_rbac();
init_scmRules();
import express from "express";

// server/middleware.ts
init_auth();
init_rbac();
function requireAuth(req, res, next) {
  const session = extractSessionFromRequest(req);
  if (!session) {
    res.status(401).json({ error: "Sesi tidak valid atau telah berakhir. Silakan login kembali." });
    return;
  }
  req.authUser = session.user;
  next();
}
function requireModule(module) {
  return (req, res, next) => {
    if (!req.authUser) {
      res.status(401).json({ error: "Autentikasi diperlukan." });
      return;
    }
    if (!canAccessModule(req.authUser, module)) {
      res.status(403).json({ error: "Akses ditolak. Anda tidak memiliki izin untuk modul ini." });
      return;
    }
    next();
  };
}
function requireCsrfOrigin(req, res, next) {
  const method = req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    next();
    return;
  }
  if (!verifySameOriginMutation(req)) {
    res.status(403).json({ error: "Permintaan lintas origin tidak diizinkan." });
    return;
  }
  next();
}

// server/apiRouter.ts
var apiRouter = express.Router();
function safeAsync(fn) {
  return (req, res, next) => {
    void fn(req, res, next).catch(next);
  };
}
apiRouter.use(express.json({ limit: "2mb" }));
apiRouter.use(requireCsrfOrigin);
apiRouter.get("/health", (_req, res) => {
  res.json({
    ok: true,
    mode: scmRepo.isLiveSheets() ? "google-sheets" : "sandbox"
  });
});
apiRouter.get("/auth/me", async (req, res, next) => {
  try {
    const { extractSessionFromRequest: extractSessionFromRequest2 } = await Promise.resolve().then(() => (init_auth(), auth_exports));
    const session = extractSessionFromRequest2(req);
    if (!session) {
      res.json({
        authenticated: false,
        user: null,
        mode: scmRepo.isLiveSheets() ? "google-sheets" : "sandbox"
      });
      return;
    }
    res.json({
      authenticated: true,
      user: session.user,
      mode: scmRepo.isLiveSheets() ? "google-sheets" : "sandbox"
    });
  } catch (err) {
    next(err);
  }
});
apiRouter.get("/auth/sandbox-roles", async (_req, res) => {
  if (scmRepo.isLiveSheets()) {
    try {
      const users2 = await scmRepo.getOtorisasiUsers(false);
      res.json({
        enabled: false,
        hasClaimedPassword: true,
        users: [],
        sheetsConnected: true,
        userCount: users2.length
      });
    } catch (err) {
      const { classifyGoogleSheetsError: classifyGoogleSheetsError2 } = await Promise.resolve().then(() => (init_googleSheets(), googleSheets_exports));
      res.json({
        enabled: false,
        hasClaimedPassword: true,
        users: [],
        sheetsConnected: false,
        sheetsError: classifyGoogleSheetsError2(err)
      });
    }
    return;
  }
  const users = await scmRepo.getOtorisasiUsers(true);
  const hasClaimedPassword = users.some((u) => Boolean(u.password));
  res.json({
    enabled: true,
    hasClaimedPassword,
    users: users.map(({ password: _pw, ...rest }) => rest)
  });
});
apiRouter.post("/auth/bootstrap-admin", async (req, res) => {
  if (scmRepo.isLiveSheets()) {
    res.status(403).json({
      error: "Bootstrap dinonaktifkan saat terhubung ke Google Sheets produksi."
    });
    return;
  }
  try {
    const existingUsers = await scmRepo.getOtorisasiUsers(true);
    if (existingUsers.some((u) => Boolean(u.password))) {
      res.status(403).json({
        error: "Password admin sandbox sudah diklaim. Silakan login dengan email & password Anda."
      });
      return;
    }
    const email = String(req.body?.email ?? "").trim();
    const userName = String(req.body?.userName ?? "").trim() || email.split("@")[0] || "Admin CLX";
    const password = String(req.body?.password ?? "");
    if (!email || password.length < 6) {
      res.status(400).json({
        error: "Email wajib diisi dan password minimal 6 karakter."
      });
      return;
    }
    const saved = await scmRepo.upsertOtorisasiUser({
      no: 1,
      email,
      userName,
      role: "Chief Operating Officer / Admin",
      passwordHash: hashPasswordScrypt(password),
      permissions: {
        scm: true,
        ga: true,
        procurement: true,
        vm: true,
        logistic: true,
        approvalCOO: true,
        approvalCFO: true,
        configuration: true
      }
    });
    const token = signSessionJwt(saved);
    setSessionCookie(req, res, token);
    res.json({ user: saved, token, mode: "sandbox" });
  } catch (err) {
    console.error("Bootstrap admin error:", err);
    res.status(500).json({ error: "Gagal menyimpan akun admin pertama." });
  }
});
apiRouter.post("/auth/login", async (req, res) => {
  try {
    const identifier = String(req.body?.identifier ?? "").trim().toLowerCase();
    const password = String(req.body?.password ?? "");
    if (!identifier || !password) {
      res.status(400).json({ error: "Email / User Name dan Password wajib diisi." });
      return;
    }
    const users = await scmRepo.getOtorisasiUsers(true);
    const matched = users.find(
      (u) => u.email.toLowerCase() === identifier || u.userName.toLowerCase() === identifier
    );
    if (!matched) {
      res.status(401).json({
        error: scmRepo.isLiveSheets() ? "Email atau User Name tidak ditemukan di tab Otorisasi Google Sheets." : "Akun tidak ditemukan. Gunakan tombol Akses Cepat Sandbox di bawah atau klaim akun Admin terlebih dahulu."
      });
      return;
    }
    if (!matched.password) {
      res.status(401).json({
        error: scmRepo.isLiveSheets() ? "Kolom Password di tab Otorisasi masih kosong untuk akun ini." : "Akun sandbox ini belum memiliki password. Klik tombol Akses Cepat Sandbox di bawah atau buat password Admin terlebih dahulu."
      });
      return;
    }
    if (!verifyPassword(password, matched.password)) {
      res.status(401).json({ error: "Password tidak sesuai. Silakan periksa kembali." });
      return;
    }
    const authUser = {
      no: matched.no,
      email: matched.email,
      userName: matched.userName,
      role: matched.role,
      permissions: matched.permissions
    };
    const token = signSessionJwt(authUser);
    setSessionCookie(req, res, token);
    res.json({ user: authUser, token, mode: scmRepo.isLiveSheets() ? "google-sheets" : "sandbox" });
  } catch (err) {
    console.error("Login error:", err);
    const { classifyGoogleSheetsError: classifyGoogleSheetsError2 } = await Promise.resolve().then(() => (init_googleSheets(), googleSheets_exports));
    res.status(500).json({ error: classifyGoogleSheetsError2(err) });
  }
});
apiRouter.post("/auth/demo-login", async (req, res) => {
  if (scmRepo.isLiveSheets()) {
    res.status(403).json({
      error: "Demo login dinonaktifkan saat terhubung ke Google Sheets produksi."
    });
    return;
  }
  try {
    const email = String(req.body?.email ?? "").trim().toLowerCase();
    const users = await scmRepo.getOtorisasiUsers(false);
    const matched = users.find((u) => u.email.toLowerCase() === email) ?? users[0];
    if (!matched) {
      res.status(404).json({ error: "Akun role sandbox tidak ditemukan." });
      return;
    }
    const authUser = {
      no: matched.no,
      email: matched.email,
      userName: matched.userName,
      role: matched.role,
      permissions: matched.permissions
    };
    const token = signSessionJwt(authUser);
    setSessionCookie(req, res, token);
    res.json({ user: authUser, token, mode: "sandbox" });
  } catch (err) {
    console.error("Demo login error:", err);
    res.status(500).json({ error: "Gagal memulai sesi sandbox." });
  }
});
apiRouter.post("/auth/logout", (req, res) => {
  clearSessionCookie(req, res);
  res.json({ ok: true });
});
apiRouter.get("/master", requireAuth, async (_req, res) => {
  try {
    const [sites, items, dropdown, sowItems] = await Promise.all([
      scmRepo.getQuerySites(),
      scmRepo.getMasterItems(),
      scmRepo.getMasterDropdown(),
      scmRepo.getMasterSow()
    ]);
    res.json({
      sites,
      items,
      dropdown,
      sowItems,
      mode: scmRepo.isLiveSheets() ? "google-sheets" : "sandbox"
    });
  } catch (err) {
    console.error("Master fetch error:", err);
    res.status(500).json({ error: "Gagal membaca data master dari Google Sheets." });
  }
});
apiRouter.get(
  "/dashboard",
  requireAuth,
  requireModule("dashboard"),
  async (_req, res) => {
    try {
      const summary = await scmRepo.getDashboardSummary();
      res.json(summary);
    } catch (err) {
      console.error("Dashboard error:", err);
      res.status(500).json({ error: "Gagal memuat ringkasan SCM Dashboard." });
    }
  }
);
apiRouter.get(
  "/vendors",
  requireAuth,
  requireModule("vendors"),
  async (_req, res) => {
    try {
      const vendors = await scmRepo.getVendors();
      res.json({ vendors });
    } catch (err) {
      console.error("Vendors fetch error:", err);
      res.status(500).json({ error: "Gagal memuat data Vendor Management." });
    }
  }
);
apiRouter.post(
  "/vendors",
  requireAuth,
  requireModule("vendors"),
  safeAsync(async (req, res) => {
    if (!canEditVendors(req.authUser)) {
      res.status(403).json({ error: "Hanya SCM / VM Dept yang dapat menambah atau mengubah vendor." });
      return;
    }
    const b = req.body ?? {};
    if (!b.namaVendor || !b.kategori) {
      res.status(400).json({ error: "Nama Vendor dan Kategori wajib diisi." });
      return;
    }
    const vendor = {
      idVendor: String(b.idVendor || `VND-${Date.now().toString().slice(-4)}`).trim(),
      namaVendor: String(b.namaVendor).trim(),
      kategori: String(b.kategori).trim(),
      pic: String(b.pic ?? "").trim(),
      noTelp: String(b.noTelp ?? "").trim(),
      email: String(b.email ?? "").trim(),
      statusKontrak: b.statusKontrak || "Aktif",
      tglBerakhirKontrak: String(b.tglBerakhirKontrak ?? "").trim(),
      totalSpkAktif: 0,
      totalNilaiPo: 0,
      ratingSla: Number(b.ratingSla) || 4.5,
      catatan: String(b.catatan ?? "").trim()
    };
    const saved = await scmRepo.saveVendor(vendor, Boolean(b.isEdit));
    res.json({ vendor: saved });
  })
);
apiRouter.get(
  "/spk",
  requireAuth,
  requireModule("spk"),
  async (_req, res) => {
    try {
      const spks = await scmRepo.getSpks();
      res.json({ spks });
    } catch (err) {
      console.error("SPK fetch error:", err);
      res.status(500).json({ error: "Gagal memuat data SPK Management." });
    }
  }
);
apiRouter.post(
  "/spk",
  requireAuth,
  requireModule("spk"),
  safeAsync(async (req, res) => {
    if (!canEditSpk(req.authUser)) {
      res.status(403).json({ error: "Hanya SCM / VM Dept yang dapat menerbitkan atau mengedit SPK." });
      return;
    }
    const b = req.body ?? {};
    const siteId = String(b.siteId ?? "").trim();
    const tipeSpk = b.tipeSpk === "Survey" ? "Survey" : "Cons";
    if (!siteId || !b.mitra) {
      res.status(400).json({ error: "Site ID dan Mitra wajib diisi." });
      return;
    }
    const validation = validateSpkRules(tipeSpk, b.metodeSpk || "N/A");
    if (!validation.valid) {
      res.status(400).json({ error: validation.error });
      return;
    }
    const sites = await scmRepo.getQuerySites();
    const site = sites.find((s) => s.siteId === siteId);
    const auto = resolveSpkAutoFill(site, tipeSpk);
    const existingList = await scmRepo.getSpks();
    const existing = existingList.find((s) => s.noSpk === b.noSpk);
    const spk = {
      noSpk: String(b.noSpk || `SPK-CLX-${Date.now().toString().slice(-6)}`).trim(),
      tglSpk: String(b.tglSpk || (/* @__PURE__ */ new Date()).toISOString().slice(0, 10)),
      tipeSpk,
      siteId,
      noWoCustomer: String(b.noWoCustomer || auto.noWoCustomer),
      namaLokasi: String(b.namaLokasi || auto.namaLokasi),
      tipeCharger: String(b.tipeCharger || auto.tipeCharger),
      epcName: String(b.epcName || auto.epcName),
      mitra: String(b.mitra).trim(),
      nilaiSpk: Math.max(0, Number(b.nilaiSpk) || 0),
      approvalCso: existing?.approvalCso ?? "Pending",
      statusSpk: b.statusSpk || existing?.statusSpk || "Draft",
      catatan: String(b.catatan ?? "").trim(),
      linkPdf: String(b.linkPdf ?? existing?.linkPdf ?? "").trim(),
      metodeSpk: validation.normalizedMetode,
      proyek: String(b.proyek ?? existing?.proyek ?? "").trim(),
      wilayah: String(b.wilayah || auto.wilayah || existing?.wilayah || "").trim(),
      jenisSow: String(b.jenisSow ?? existing?.jenisSow ?? "").trim(),
      kontakMitra: String(b.kontakMitra ?? existing?.kontakMitra ?? "").trim(),
      kontakClx: String(b.kontakClx ?? existing?.kontakClx ?? "").trim(),
      picSite: String(b.picSite || auto.picSite || existing?.picSite || "").trim(),
      linkMaps: String(b.linkMaps || auto.linkMaps || existing?.linkMaps || "").trim()
    };
    const saved = await scmRepo.saveSpk(spk, Boolean(b.isEdit));
    res.json({ spk: saved });
  })
);
apiRouter.post(
  "/spk/:noSpk/approve",
  requireAuth,
  requireModule("spk"),
  safeAsync(async (req, res) => {
    if (!canApproveCOO(req.authUser)) {
      res.status(403).json({
        error: "Hanya user dengan Hak Akses/Approval COO yang dapat menyetujui atau menolak SPK."
      });
      return;
    }
    const noSpk = decodeURIComponent(req.params.noSpk);
    const decision = req.body?.decision === "Rejected" ? "Rejected" : "Approved";
    const spks = await scmRepo.getSpks();
    const target = spks.find((s) => s.noSpk === noSpk);
    if (!target) {
      res.status(404).json({ error: "SPK tidak ditemukan." });
      return;
    }
    const updated = {
      ...target,
      approvalCso: decision,
      statusSpk: decision === "Approved" ? "Aktif" : "Dibatalkan"
    };
    await scmRepo.saveSpk(updated, true);
    res.json({ spk: updated });
  })
);
apiRouter.get(
  "/procurement",
  requireAuth,
  requireModule("procurement"),
  async (_req, res) => {
    try {
      const procurements = await scmRepo.getProcurements();
      res.json({ procurements });
    } catch (err) {
      console.error("Procurement fetch error:", err);
      res.status(500).json({ error: "Gagal memuat data Procurement." });
    }
  }
);
apiRouter.post(
  "/procurement",
  requireAuth,
  requireModule("procurement"),
  safeAsync(async (req, res) => {
    if (!canEditProcurement(req.authUser)) {
      res.status(403).json({ error: "Hanya SCM / Procurement Dept yang dapat membuat pengajuan PO." });
      return;
    }
    const b = req.body ?? {};
    if (!b.noSpk || !b.kodeMaterial || !b.vendor) {
      res.status(400).json({ error: "No. SPK, Vendor, dan Kode Material wajib diisi." });
      return;
    }
    const [spks, masterItems] = await Promise.all([scmRepo.getSpks(), scmRepo.getMasterItems()]);
    const spk = spks.find((s) => s.noSpk === b.noSpk);
    if (!spk) {
      res.status(404).json({ error: "No. SPK tidak ditemukan." });
      return;
    }
    const evaluation = evaluateProcurementSpk(spk);
    if (evaluation.mode === "turnkey_exempt" && !b.forceOverride) {
      res.status(400).json({
        error: "SPK metode Turnkey berstatus Bebas Pengadaan (Turnkey) dan tidak memerlukan PO material."
      });
      return;
    }
    const item = masterItems.find((m) => m.materialCode === b.kodeMaterial);
    const qty = Math.max(1, Number(b.qty) || 1);
    const hargaSatuan = item ? item.price : Math.max(0, Number(b.hargaSatuan) || 0);
    const totalHarga = calculatePoLineTotal(qty, hargaSatuan);
    const record = {
      id: `PRC-${Date.now().toString().slice(-6)}`,
      noPo: String(b.noPo || `PO-CLX-${Date.now().toString().slice(-6)}`).trim(),
      tglPo: String(b.tglPo || (/* @__PURE__ */ new Date()).toISOString().slice(0, 10)),
      noSpk: spk.noSpk,
      siteId: spk.siteId,
      namaLokasi: spk.namaLokasi,
      metodeSpk: spk.metodeSpk,
      vendor: String(b.vendor).trim(),
      kategoriKebutuhan: b.kategoriKebutuhan === "GA" ? "GA" : "Material Project",
      kodeMaterial: item ? item.materialCode : String(b.kodeMaterial),
      namaMaterial: item ? item.materialName : String(b.namaMaterial ?? ""),
      spec: item ? item.spec : String(b.spec ?? ""),
      uom: item ? item.uom : String(b.uom ?? "Unit"),
      qty,
      hargaSatuan,
      totalHarga,
      termin: String(b.termin || "TOP 30 Hari"),
      approvalCfo: "Pending",
      statusPengadaan: "Diajukan",
      catatan: String(b.catatan ?? "").trim()
    };
    const saved = await scmRepo.addProcurement(record);
    res.json({ procurement: saved });
  })
);
apiRouter.get(
  "/db-po",
  requireAuth,
  requireModule("db-po"),
  async (_req, res) => {
    try {
      const dbPos = await scmRepo.getDbPos();
      res.json({ dbPos });
    } catch (err) {
      console.error("DB PO error:", err);
      res.status(500).json({ error: "Gagal memuat rekap DB PO." });
    }
  }
);
apiRouter.put(
  "/db-po/:noPo",
  requireAuth,
  requireModule("db-po"),
  safeAsync(async (req, res) => {
    const noPo = decodeURIComponent(req.params.noPo);
    const b = req.body ?? {};
    const patch = {};
    if (b.approvalCfo) {
      if (!canApproveCFO(req.authUser)) {
        res.status(403).json({
          error: "Hanya user dengan Hak Akses/Approval CFO yang dapat menyetujui PO."
        });
        return;
      }
      patch.approvalCfo = b.approvalCfo === "Rejected" ? "Rejected" : "Approved";
    }
    if (b.statusPo || b.linkPdfPo !== void 0 || b.catatan !== void 0) {
      if (!canEditProcurement(req.authUser) && !canApproveCFO(req.authUser)) {
        res.status(403).json({ error: "Anda tidak memiliki izin mengubah metadata PO." });
        return;
      }
      if (b.statusPo) patch.statusPo = String(b.statusPo);
      if (b.linkPdfPo !== void 0) patch.linkPdfPo = String(b.linkPdfPo).trim();
      if (b.catatan !== void 0) patch.catatan = String(b.catatan).trim();
    }
    await scmRepo.updateDbPoMeta(noPo, patch);
    const dbPos = await scmRepo.getDbPos();
    res.json({ dbPos });
  })
);
apiRouter.get(
  "/ga-readiness",
  requireAuth,
  requireModule("ga-readiness"),
  async (_req, res) => {
    try {
      const records = await scmRepo.getGaReadiness();
      res.json({ records });
    } catch (err) {
      console.error("GA readiness error:", err);
      res.status(500).json({ error: "Gagal memuat data GA & Site Readiness." });
    }
  }
);
apiRouter.post(
  "/ga-readiness",
  requireAuth,
  requireModule("ga-readiness"),
  safeAsync(async (req, res) => {
    if (!canEditGeneral(req.authUser)) {
      res.status(403).json({
        error: "Hanya SCM / GA Dept yang dapat memperbarui Site Readiness."
      });
      return;
    }
    const b = req.body ?? {};
    if (!b.siteId) {
      res.status(400).json({ error: "Site ID wajib dipilih." });
      return;
    }
    const sites = await scmRepo.getQuerySites();
    const site = sites.find((s) => s.siteId === b.siteId);
    const record = {
      no: Number(b.no) || 0,
      siteId: String(b.siteId).trim(),
      namaLokasi: String(b.namaLokasi || site?.locationName || ""),
      kotaProvinsi: String(
        b.kotaProvinsi || (site ? `${site.city}, ${site.province}` : "")
      ),
      bdPic: String(b.bdPic || site?.bdPic || ""),
      statusIzinLandlord: b.statusIzinLandlord || "Belum Mulai",
      statusSik: b.statusSik || "Belum Mulai",
      statusNidiSloBpujl: b.statusNidiSloBpujl || "Belum Mulai",
      kesiapanK3: b.kesiapanK3 || "Belum Mulai",
      targetSelesai: String(b.targetSelesai ?? ""),
      statusKesiapanGa: b.statusKesiapanGa || "In Progress",
      catatan: String(b.catatan ?? "").trim()
    };
    const saved = await scmRepo.saveGaReadiness(record, Boolean(b.isEdit));
    res.json({ record: saved });
  })
);
apiRouter.get(
  "/logistics",
  requireAuth,
  requireModule("logistics"),
  async (_req, res) => {
    try {
      const logistics = await scmRepo.getLogistics();
      res.json({ logistics });
    } catch (err) {
      console.error("Logistics error:", err);
      res.status(500).json({ error: "Gagal memuat data Logistic & Delivery." });
    }
  }
);
apiRouter.post(
  "/logistics",
  requireAuth,
  requireModule("logistics"),
  safeAsync(async (req, res) => {
    if (!canEditLogistics(req.authUser)) {
      res.status(403).json({ error: "Hanya SCM / Logistic Dept yang dapat mencatat pengiriman logistik." });
      return;
    }
    const b = req.body ?? {};
    if (!b.noSpk) {
      res.status(400).json({ error: "No. SPK wajib dipilih." });
      return;
    }
    const spks = await scmRepo.getSpks();
    const spk = spks.find((s) => s.noSpk === b.noSpk);
    if (!spk) {
      res.status(404).json({ error: "SPK tidak ditemukan." });
      return;
    }
    const evalResult = evaluateLogisticsSpk(spk);
    const isTurnkey = spk.tipeSpk === "Cons" && spk.metodeSpk === "Turnkey";
    const record = {
      id: String(b.id || `LOG-${Date.now().toString().slice(-6)}`),
      noDo: isTurnkey ? "N/A (TURNKEY)" : String(b.noDo || `DO-CLX-${Date.now().toString().slice(-6)}`).trim(),
      noSpk: spk.noSpk,
      noPo: isTurnkey ? "-" : String(b.noPo ?? "-").trim(),
      siteId: spk.siteId,
      namaLokasi: spk.namaLokasi,
      metodeSpk: spk.metodeSpk,
      statusKewajibanKirim: evalResult.statusKewajibanKirim,
      ekspedisi: isTurnkey ? "-" : String(b.ekspedisi ?? "").trim(),
      tglKirim: isTurnkey ? "-" : String(b.tglKirim ?? ""),
      estimasiTiba: isTurnkey ? "-" : String(b.estimasiTiba ?? ""),
      tglTibaAktual: isTurnkey ? "-" : String(b.tglTibaAktual ?? ""),
      statusPengiriman: isTurnkey ? "Tidak Perlu Kirim (Turnkey)" : b.statusPengiriman || "Menunggu Pickup",
      penerimaDiSite: isTurnkey ? "Mitra Turnkey" : String(b.penerimaDiSite ?? "").trim(),
      noResi: isTurnkey ? "-" : String(b.noResi ?? "").trim(),
      catatan: String(b.catatan ?? "").trim()
    };
    const saved = await scmRepo.saveLogistic(record, Boolean(b.isEdit));
    res.json({ logistic: saved });
  })
);
apiRouter.get(
  "/goods-receipt",
  requireAuth,
  requireModule("goods-receipt"),
  async (_req, res) => {
    try {
      const goodsReceipts = await scmRepo.getGoodsReceipts();
      res.json({ goodsReceipts });
    } catch (err) {
      console.error("GR fetch error:", err);
      res.status(500).json({ error: "Gagal memuat data Goods Receipt." });
    }
  }
);
apiRouter.post(
  "/goods-receipt",
  requireAuth,
  requireModule("goods-receipt"),
  safeAsync(async (req, res) => {
    if (!canEditLogistics(req.authUser)) {
      res.status(403).json({ error: "Hanya SCM / Logistic Dept yang dapat mencatat Goods Receipt." });
      return;
    }
    const b = req.body ?? {};
    if (!b.noPo || !b.kodeMaterial) {
      res.status(400).json({ error: "No. PO dan Item Material wajib dipilih." });
      return;
    }
    const [procurements, masterItems] = await Promise.all([
      scmRepo.getProcurements(),
      scmRepo.getMasterItems()
    ]);
    const poLine = procurements.find(
      (p) => p.noPo === b.noPo && p.kodeMaterial === b.kodeMaterial
    );
    if (!poLine) {
      res.status(404).json({ error: "Detail item untuk No. PO tersebut tidak ditemukan." });
      return;
    }
    const master = masterItems.find((m) => m.materialCode === poLine.kodeMaterial);
    const qtyDiterima = Math.max(0, Number(b.qtyDiterima) || 0);
    const record = {
      id: `GR-${Date.now().toString().slice(-6)}`,
      noGr: String(b.noGr || `GR-CLX-${Date.now().toString().slice(-6)}`).trim(),
      tglGr: String(b.tglGr || (/* @__PURE__ */ new Date()).toISOString().slice(0, 10)),
      noPo: poLine.noPo,
      noDo: String(b.noDo || "-").trim(),
      noSpk: poLine.noSpk,
      siteId: poLine.siteId,
      namaLokasi: poLine.namaLokasi,
      kategoriKebutuhan: poLine.kategoriKebutuhan,
      kodeMaterial: poLine.kodeMaterial,
      namaMaterial: poLine.namaMaterial,
      uom: poLine.uom,
      qtyPo: poLine.qty,
      qtyDiterima,
      statusPenerimaan: b.statusPenerimaan || "Diterima Penuh",
      penerimaLogistik: String(b.penerimaLogistik || req.authUser?.userName || "").trim(),
      catatan: String(b.catatan ?? "").trim()
    };
    const result = await scmRepo.addGoodsReceipt(
      record,
      poLine.hargaSatuan,
      master?.spec || poLine.spec
    );
    res.json(result);
  })
);
apiRouter.get(
  "/stock",
  requireAuth,
  requireModule("stock"),
  async (_req, res) => {
    try {
      const [stockProject, stockGa] = await Promise.all([
        scmRepo.getStockProject(),
        scmRepo.getStockGa()
      ]);
      res.json({ stockProject, stockGa });
    } catch (err) {
      console.error("Stock fetch error:", err);
      res.status(500).json({ error: "Gagal memuat data Stock Management & Stock GA." });
    }
  }
);
apiRouter.post(
  "/stock/adjust",
  requireAuth,
  requireModule("stock"),
  safeAsync(async (req, res) => {
    const b = req.body ?? {};
    const targetCategory = b.kategori === "GA" ? "GA" : "Material Project";
    if (!canAdjustStock(req.authUser, targetCategory)) {
      res.status(403).json({ error: "Anda tidak memiliki izin menyesuaikan stok untuk kategori ini." });
      return;
    }
    const tabName = targetCategory === "GA" ? "Stock GA" : "Stock Management";
    const currentList = tabName === "Stock Management" ? await scmRepo.getStockProject() : await scmRepo.getStockGa();
    const existing = currentList.find((s) => s.kodeMaterial === b.kodeMaterial);
    if (!existing) {
      res.status(404).json({ error: "Material tidak ditemukan di daftar stok." });
      return;
    }
    const qtyKeluarAdd = Math.max(0, Number(b.qtyKeluarAdd) || 0);
    const nextQtyKeluar = existing.qtyKeluar + qtyKeluarAdd;
    const nextStokAkhir = Math.max(0, existing.stokAwal + existing.qtyMasuk - nextQtyKeluar);
    const nextMinStok = b.minStok !== void 0 ? Math.max(0, Number(b.minStok)) : existing.minStok;
    const updated = {
      ...existing,
      qtyKeluar: nextQtyKeluar,
      stokAkhir: nextStokAkhir,
      minStok: nextMinStok,
      nilaiStok: nextStokAkhir * existing.hargaSatuan,
      statusStok: calculateStockStatus(nextStokAkhir, nextMinStok)
    };
    await scmRepo.upsertStockItem(tabName, updated);
    res.json({ stock: updated });
  })
);
apiRouter.get(
  "/users",
  requireAuth,
  requireModule("configuration"),
  async (_req, res) => {
    try {
      const users = await scmRepo.getOtorisasiUsers(false);
      res.json({
        users,
        mode: scmRepo.isLiveSheets() ? "google-sheets" : "sandbox"
      });
    } catch (err) {
      console.error("Users fetch error:", err);
      res.status(500).json({ error: "Gagal memuat daftar user Otorisasi." });
    }
  }
);
apiRouter.post(
  "/users",
  requireAuth,
  requireModule("configuration"),
  async (req, res, next) => {
    try {
      const b = req.body ?? {};
      if (!b.email || !b.userName || !b.role) {
        res.status(400).json({ error: "Email, User Name, dan Role wajib diisi." });
        return;
      }
      const passwordHash = typeof b.password === "string" && b.password.trim().length > 0 ? hashPasswordScrypt(b.password.trim()) : void 0;
      const saved = await scmRepo.upsertOtorisasiUser({
        no: Number(b.no) || 0,
        email: String(b.email).trim(),
        userName: String(b.userName).trim(),
        role: String(b.role).trim(),
        permissions: sanitizePermissions(b.permissions ?? {}),
        passwordHash
      });
      res.json({ user: saved });
    } catch (err) {
      next(err);
    }
  }
);
apiRouter.use((_req, res) => {
  res.status(404).json({ error: "Endpoint API tidak ditemukan." });
});
apiRouter.use((err, _req, res, _next) => {
  console.error("Unhandled API error:", err);
  if (res.headersSent) return;
  const raw = err instanceof Error ? err.message : String(err ?? "");
  const isSheetOrAuthErr = /google|sheet|gaxios|pem|private key|403|404|unable to parse range|invalid_grant/i.test(raw);
  res.status(500).json({
    error: isSheetOrAuthErr ? classifyGoogleSheetsError(err) : raw || "Terjadi kesalahan internal server."
  });
});

// server/vercelEntry.ts
var app = express2();
app.set("trust proxy", 1);
app.use("/api", apiRouter);
app.use((err, _req, res, _next) => {
  console.error("Vercel serverless error:", err);
  if (res.headersSent) return;
  const message = err instanceof Error ? err.message : "Terjadi kesalahan internal server.";
  res.status(500).json({ error: message });
});
var vercelEntry_default = app;
export {
  vercelEntry_default as default
};
