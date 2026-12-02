import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);

// server/vercelEntry.ts
import express2 from "express";

// server/apiRouter.ts
import crypto2 from "node:crypto";
import express from "express";

// lib/auth.ts
import crypto from "node:crypto";
var SESSION_COOKIE_NAME = "clx_scm_session";
var EPHEMERAL_SECRET = crypto.randomBytes(32).toString("hex");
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
function signSessionJwt(user, ttlSeconds = 60 * 60 * 2) {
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
function isCrossSiteFrameRequest(req) {
  const secFetchSite = req.headers["sec-fetch-site"];
  return typeof secFetchSite === "string" && secFetchSite.toLowerCase() === "cross-site";
}
function setSessionCookie(req, res, token) {
  const https = isHttpsRequest(req);
  const crossSite = isCrossSiteFrameRequest(req);
  const maxAge = 60 * 60 * 2;
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    `Max-Age=${maxAge}`
  ];
  if (https && crossSite) {
    parts.push("SameSite=None", "Secure", "Partitioned");
  } else if (https) {
    parts.push("SameSite=Lax", "Secure");
  } else {
    parts.push("SameSite=Lax");
  }
  res.setHeader("Set-Cookie", parts.join("; "));
}
function clearSessionCookie(req, res) {
  const https = isHttpsRequest(req);
  const crossSite = isCrossSiteFrameRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    "Path=/",
    "HttpOnly",
    "Max-Age=0"
  ];
  if (https && crossSite) {
    parts.push("SameSite=None", "Secure", "Partitioned");
  } else if (https) {
    parts.push("SameSite=Lax", "Secure");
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

// lib/googleSheets.ts
import { google } from "googleapis";

// lib/rbac.ts
function isAdminRole(user) {
  if (!user) return false;
  const roleLower = (user.role ?? "").toLowerCase();
  return roleLower.includes("super admin") || roleLower.includes("superadmin") || roleLower === "admin" || roleLower.includes("administrator");
}
function isManagementOrConfigRole(user) {
  if (!user) return false;
  if (isAdminRole(user)) return true;
  return Boolean(user.permissions.configuration);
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
  return Boolean(user.permissions.approvalCOO);
}
function canApproveCFO(user) {
  if (!user) return false;
  if (isAdminRole(user)) return true;
  return Boolean(user.permissions.approvalCFO);
}
var TRUTHY_FLAGS = /* @__PURE__ */ new Set([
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
      if (next.approvalCOO === void 0) next.approvalCOO = true;
      if (next.configuration === void 0) next.configuration = true;
    }
    if (r.includes("cfo") || r.includes("chief financial")) {
      next.procurement = true;
      if (next.approvalCFO === void 0) next.approvalCFO = true;
    }
    if (r.includes("scm")) next.scm = true;
    if (r.includes("procurement")) next.procurement = true;
    if (r.includes("vendor") || r === "vm" || r.includes("vm ")) next.vm = true;
    if (r.includes("logistic") || r.includes("logistik")) next.logistic = true;
    if (r.includes("general") || r === "ga" || r.includes("ga ")) next.ga = true;
  }
  return next;
}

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
      error: "Untuk Tipe SPK Cons, Kategori / Metode SPK wajib dipilih: CLX, Mandiri, atau Turnkey."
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
function getConfiguredPpnRate() {
  const raw = Number(process.env.PPN_RATE);
  if (Number.isFinite(raw) && raw >= 0 && raw <= 1) return raw;
  return 0.11;
}
function calculatePoTaxSummary(totalNilaiPo, ppnRate = getConfiguredPpnRate()) {
  const subtotal = Math.max(0, Math.round(totalNilaiPo));
  const ppn11 = Math.round(subtotal * ppnRate);
  const grandTotal = subtotal + ppn11;
  return { subtotal, ppn11, grandTotal };
}
function aggregateDbPoRecords(procurements, existingMeta = /* @__PURE__ */ new Map(), goodsReceipts = []) {
  const groups = /* @__PURE__ */ new Map();
  for (const row of procurements) {
    if (!row.noPo) continue;
    const list = groups.get(row.noPo) ?? [];
    list.push(row);
    groups.set(row.noPo, list);
  }
  const grReceivedByPo = /* @__PURE__ */ new Map();
  for (const gr of goodsReceipts) {
    if (gr.noPo && (gr.statusPenerimaan === "Diterima Penuh" || gr.statusPenerimaan === "Diterima Sebagian")) {
      grReceivedByPo.set(gr.noPo, (grReceivedByPo.get(gr.noPo) ?? 0) + gr.qtyDiterima);
    }
  }
  const results = [];
  for (const [noPo, items] of groups.entries()) {
    const first = items[0];
    const totalNilaiPo = items.reduce((acc, item) => acc + item.totalHarga, 0);
    const totalQtyPo = items.reduce((acc, item) => acc + item.qty, 0);
    const totalQtyReceived = grReceivedByPo.get(noPo) ?? 0;
    const { ppn11, grandTotal } = calculatePoTaxSummary(totalNilaiPo);
    const meta = existingMeta.get(noPo);
    let derivedStatus = meta?.statusPo ?? "Open";
    if (meta?.statusPo !== "Cancelled" && goodsReceipts.length > 0 && totalQtyReceived > 0) {
      derivedStatus = totalQtyReceived >= totalQtyPo ? "Closed" : "Partial GR";
    }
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
      statusPo: derivedStatus,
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
function applyStockOpnameToStock(input, currentList, masterItems = []) {
  const safeCount = Number.isFinite(input.stokOpname) ? input.stokOpname : 0;
  const stokFisik = Math.max(0, Math.round(safeCount));
  const nextList = currentList.map((item) => ({ ...item }));
  const existingIdx = nextList.findIndex((item) => item.kodeMaterial === input.kodeMaterial);
  const existing = existingIdx >= 0 ? nextList[existingIdx] : void 0;
  const master = masterItems.find((m) => m.materialCode === input.kodeMaterial);
  if (!existing && !master) {
    throw new Error(`Material '${input.kodeMaterial}' tidak ditemukan di data stok maupun Master Item.`);
  }
  const namaMaterial = existing?.namaMaterial || master?.materialName || input.kodeMaterial;
  const spec = existing?.spec || master?.spec || "";
  const uom = existing?.uom || master?.uom || "Unit";
  const hargaSatuan = existing ? existing.hargaSatuan : master?.price ?? 0;
  const stokSistem = existing ? existing.stokAkhir : 0;
  const selisih = stokFisik - stokSistem;
  const minStok = input.minStok !== void 0 && Number.isFinite(input.minStok) ? Math.max(0, Math.round(input.minStok)) : existing?.minStok ?? 5;
  const updatedItem = {
    kodeMaterial: input.kodeMaterial,
    namaMaterial,
    spec,
    uom,
    kategori: input.kategori,
    stokAwal: stokFisik,
    qtyMasuk: 0,
    qtyKeluar: 0,
    stokAkhir: stokFisik,
    minStok,
    hargaSatuan,
    nilaiStok: stokFisik * hargaSatuan,
    statusStok: calculateStockStatus(stokFisik, minStok)
  };
  if (existingIdx >= 0) {
    nextList[existingIdx] = updatedItem;
  } else {
    nextList.push(updatedItem);
  }
  const opnameRecord = {
    idOpname: input.idOpname?.trim() || `OPN-${Date.now().toString().slice(-6)}`,
    tglOpname: input.tglOpname || (/* @__PURE__ */ new Date()).toISOString().slice(0, 10),
    kategori: input.kategori,
    kodeMaterial: input.kodeMaterial,
    namaMaterial,
    spec,
    uom,
    stokSistem,
    stokOpname: stokFisik,
    selisih,
    hargaSatuan,
    nilaiStokBaru: updatedItem.nilaiStok,
    petugas: input.petugas || "System",
    catatan: input.catatan || ""
  };
  return {
    updatedList: nextList,
    updatedItem,
    opnameRecord
  };
}
function computeVendorDynamicMetrics(vendors, spks, procurements) {
  return vendors.map((vendor) => {
    const activeSpkCount = spks.filter(
      (s) => (s.idVendor ? s.idVendor === vendor.idVendor : s.mitra.toLowerCase() === vendor.namaVendor.toLowerCase()) && (s.statusSpk === "Aktif" || s.statusSpk === "Active")
    ).length;
    const totalPoValue = procurements.filter((p) => p.vendor.toLowerCase() === vendor.namaVendor.toLowerCase()).reduce((sum, p) => sum + p.totalHarga, 0);
    return {
      ...vendor,
      totalSpkAktif: activeSpkCount,
      totalNilaiPo: totalPoValue
    };
  });
}
function isIsoDateOnOrBefore(a, b) {
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  if (Number.isNaN(ta) || Number.isNaN(tb)) return a <= b;
  return ta <= tb;
}
function computeDashboardSummary(params) {
  const { sites, spks, procurements, logistics, goodsReceipts, stockProject, stockGa } = params;
  const todayIso = params.todayIso ?? (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
  const totalNilaiPoProcurement = procurements.reduce((sum, p) => sum + p.totalHarga, 0);
  const effectiveLogistics = logistics.map((l) => {
    if (l.statusPengiriman !== "Tiba di Site" && l.statusPengiriman !== "Tidak Perlu Kirim (Turnkey)" && l.estimasiTiba && l.estimasiTiba !== "-" && !isIsoDateOnOrBefore(todayIso, l.estimasiTiba)) {
      return { ...l, statusPengiriman: "Terlambat" };
    }
    return l;
  });
  const shippableDeliveries = effectiveLogistics.filter(
    (l) => l.statusPengiriman !== "Tidak Perlu Kirim (Turnkey)"
  );
  const arrivedDeliveries = shippableDeliveries.filter((l) => l.statusPengiriman === "Tiba di Site");
  const onTimeCount = arrivedDeliveries.filter((l) => {
    if (l.tglTibaAktual && l.tglTibaAktual !== "-" && l.estimasiTiba && l.estimasiTiba !== "-") {
      return isIsoDateOnOrBefore(l.tglTibaAktual, l.estimasiTiba);
    }
    return true;
  }).length;
  const tingkatKetepatanPengiriman = shippableDeliveries.length > 0 ? Math.round(onTimeCount / shippableDeliveries.length * 100) : 100;
  const woCount = sites.filter((s) => Boolean(s.ssWoNumber || s.consWoNumber)).length;
  const uniquePoCount = new Set(procurements.map((p) => p.noPo)).size;
  const statusSpkCounts = {
    Aktif: spks.filter((s) => s.statusSpk === "Aktif" || s.statusSpk === "Active").length,
    Selesai: spks.filter((s) => s.statusSpk === "Selesai").length,
    Draft: spks.filter((s) => s.statusSpk === "Draft").length,
    Dibatalkan: spks.filter((s) => s.statusSpk === "Dibatalkan").length
  };
  const deliveryStatusCounts = {
    "Tiba di Site": effectiveLogistics.filter((l) => l.statusPengiriman === "Tiba di Site").length,
    "Dalam Pengiriman": effectiveLogistics.filter((l) => l.statusPengiriman === "Dalam Pengiriman").length,
    "Menunggu Pickup": effectiveLogistics.filter((l) => l.statusPengiriman === "Menunggu Pickup").length,
    Terlambat: effectiveLogistics.filter((l) => l.statusPengiriman === "Terlambat").length,
    Turnkey: effectiveLogistics.filter((l) => l.statusPengiriman === "Tidak Perlu Kirim (Turnkey)").length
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

// lib/googleSheets.ts
function resolveRawCredentials() {
  const stripQuotes = (s) => (s ?? "").trim().replace(/^["']|["']$/g, "").trim();
  let sheetId = stripQuotes(
    process.env.GOOGLE_SHEET_ID || process.env.GOOGLE_SHEETS_ID || process.env.GOOGLE_SPREADSHEET_ID
  );
  const urlMatch = sheetId.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (urlMatch) {
    sheetId = urlMatch[1];
  }
  let clientEmail = stripQuotes(
    process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || process.env.GOOGLE_CLIENT_EMAIL
  );
  let rawPrivateKey = stripQuotes(
    process.env.GOOGLE_PRIVATE_KEY || process.env.GOOGLE_SERVICE_ACCOUNT_KEY || process.env.GOOGLE_SERVICE_ACCOUNT_JSON
  );
  if (rawPrivateKey.startsWith("{")) {
    try {
      const parsed = JSON.parse(rawPrivateKey);
      if (parsed.private_key) rawPrivateKey = parsed.private_key;
      if (!clientEmail && parsed.client_email) clientEmail = parsed.client_email;
    } catch {
    }
  }
  return { sheetId, clientEmail, rawPrivateKey };
}
function getMissingGoogleSheetsEnvVars() {
  const { sheetId, clientEmail, rawPrivateKey } = resolveRawCredentials();
  const missing = [];
  if (!sheetId) missing.push("GOOGLE_SHEET_ID");
  if (!clientEmail) missing.push("GOOGLE_SERVICE_ACCOUNT_EMAIL");
  if (!rawPrivateKey) missing.push("GOOGLE_PRIVATE_KEY");
  return missing;
}
function formatMissingGoogleSheetsEnvMessage() {
  const missing = getMissingGoogleSheetsEnvVars();
  const list = missing.length > 0 ? missing.join(", ") : "GOOGLE_SHEET_ID, GOOGLE_SERVICE_ACCOUNT_EMAIL, GOOGLE_PRIVATE_KEY";
  return `Google Sheets belum dikonfigurasi. Variabel berikut belum terbaca di server: ${list}. Tambahkan di Environment Variables (jika menggunakan Vercel: Project Settings -> Environment Variables, lalu klik Redeploy).`;
}
function getGoogleSheetsCredentials() {
  const { sheetId, clientEmail, rawPrivateKey } = resolveRawCredentials();
  if (!sheetId || !clientEmail || !rawPrivateKey) {
    return null;
  }
  const privateKey = rawPrivateKey.replace(/\\r\\n/g, "\n").replace(/\\\\n/g, "\n").replace(/\\n/g, "\n").replace(/\r/g, "");
  return { sheetId, clientEmail, privateKey };
}
function classifyGoogleSheetsError(err) {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  const lower = msg.toLowerCase();
  if (lower.includes("google sheets belum dikonfigurasi")) {
    return msg;
  }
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
var cachedSheetsClient = null;
function requireSheetsClient() {
  const creds = getGoogleSheetsCredentials();
  if (!creds) {
    throw new Error(formatMissingGoogleSheetsEnvMessage());
  }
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
function sanitizeSheetCellValue(value) {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : 0;
  }
  const str = String(value ?? "");
  if (!str || str.startsWith("'")) return str;
  const trimmed = str.trimStart();
  if (/^[=+\-@\t\r]/.test(str) || /^[=+\-@\t\r]/.test(trimmed)) {
    return `'${str}`;
  }
  return str;
}
function colIndexToLetter(index0Based) {
  let n = index0Based + 1;
  let result = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result || "A";
}
var SHEET_READ_CACHE = /* @__PURE__ */ new Map();
var DEFAULT_CACHE_TTL_MS = 15e3;
var QUERY_CACHE_TTL_MS = 6e4;
function getCacheTtlForRange(range) {
  const lower = range.toLowerCase();
  if (lower.startsWith("query!") || lower.startsWith("'master")) {
    return QUERY_CACHE_TTL_MS;
  }
  return DEFAULT_CACHE_TTL_MS;
}
function invalidateSheetCache(tabHint) {
  if (!tabHint) {
    SHEET_READ_CACHE.clear();
    return;
  }
  const normHint = tabHint.replace(/^'|'$/g, "").toLowerCase();
  for (const key of SHEET_READ_CACHE.keys()) {
    if (key.toLowerCase().includes(normHint)) {
      SHEET_READ_CACHE.delete(key);
    }
  }
}
async function readSheetValues(range, useCache = true) {
  const cacheKey = `v:${range}`;
  if (useCache) {
    const hit = SHEET_READ_CACHE.get(cacheKey);
    if (hit && hit.expiresAt > Date.now()) {
      return hit.rows;
    }
  }
  const ctx = requireSheetsClient();
  const res = await ctx.client.spreadsheets.values.get({
    spreadsheetId: ctx.sheetId,
    range,
    valueRenderOption: "UNFORMATTED_VALUE"
  });
  const rows = (res.data.values ?? []).map((row) => row.map((cell) => String(cell ?? "")));
  SHEET_READ_CACHE.set(cacheKey, {
    expiresAt: Date.now() + getCacheTtlForRange(range),
    rows
  });
  return rows;
}
async function readSheetValuesBatch(ranges, useCache = true) {
  const result = /* @__PURE__ */ new Map();
  const missing = [];
  for (const r of ranges) {
    const hit = useCache ? SHEET_READ_CACHE.get(`v:${r}`) : void 0;
    if (hit && hit.expiresAt > Date.now()) {
      result.set(r, hit.rows);
    } else {
      missing.push(r);
    }
  }
  if (missing.length === 0) return result;
  try {
    const ctx = requireSheetsClient();
    const res = await ctx.client.spreadsheets.values.batchGet({
      spreadsheetId: ctx.sheetId,
      ranges: missing,
      valueRenderOption: "UNFORMATTED_VALUE"
    });
    const valueRanges = res.data.valueRanges ?? [];
    missing.forEach((range, idx) => {
      const vr = valueRanges[idx];
      const rows = (vr?.values ?? []).map((row) => row.map((cell) => String(cell ?? "")));
      SHEET_READ_CACHE.set(`v:${range}`, {
        expiresAt: Date.now() + getCacheTtlForRange(range),
        rows
      });
      result.set(range, rows);
    });
    return result;
  } catch (err) {
    const msg = err instanceof Error ? err.message.toLowerCase() : String(err ?? "").toLowerCase();
    if (msg.includes("unable to parse range")) {
      const entries = await Promise.all(
        missing.map(async (r) => [r, await readSheetValuesOptional(r, useCache)])
      );
      for (const [r, rows] of entries) {
        result.set(r, rows);
      }
      return result;
    }
    throw err;
  }
}
async function readSheetFormulas(range) {
  const ctx = requireSheetsClient();
  const res = await ctx.client.spreadsheets.values.get({
    spreadsheetId: ctx.sheetId,
    range,
    valueRenderOption: "FORMULA"
  });
  return (res.data.values ?? []).map((row) => row.map((cell) => String(cell ?? "")));
}
async function appendSheetRows(tabRange, rows) {
  if (rows.length === 0) return;
  const ctx = requireSheetsClient();
  const safeRows = rows.map((row) => row.map((v) => sanitizeSheetCellValue(v)));
  await ctx.client.spreadsheets.values.append({
    spreadsheetId: ctx.sheetId,
    range: tabRange,
    valueInputOption: "USER_ENTERED",
    insertDataOption: "INSERT_ROWS",
    requestBody: { values: safeRows }
  });
  const tabName = tabRange.split("!")[0] ?? tabRange;
  invalidateSheetCache(tabName);
}
async function appendSheetRow(tabRange, values) {
  await appendSheetRows(tabRange, [values]);
}
async function appendSheetRowsOptional(tabRange, rows) {
  if (rows.length === 0) return true;
  try {
    await appendSheetRows(tabRange, rows);
    return true;
  } catch (err) {
    const msg = err instanceof Error ? err.message.toLowerCase() : String(err ?? "").toLowerCase();
    if (msg.includes("unable to parse range")) {
      return false;
    }
    throw err;
  }
}
async function appendSheetRowOptional(tabRange, values) {
  return appendSheetRowsOptional(tabRange, [values]);
}
async function updateSheetRowSafe(tabName, rowNumber1Based, endColLetter, values, keyCheck) {
  const ctx = requireSheetsClient();
  let targetRow = rowNumber1Based;
  let range = `'${tabName}'!A${targetRow}:${endColLetter}${targetRow}`;
  let existingFormulas = (await readSheetFormulas(range))[0] ?? [];
  if (keyCheck) {
    const currentKey = String(existingFormulas[keyCheck.colIndex] ?? "").trim().toLowerCase();
    const expected = keyCheck.expectedValue.trim().toLowerCase();
    if (currentKey !== expected) {
      const allRows = await readSheetValues(`'${tabName}'!A1:${endColLetter}`, false);
      const headers = allRows.length > 0 ? headerIndexMap(allRows[0]) : /* @__PURE__ */ new Map();
      let relocatedRow = -1;
      for (let i = 1; i < allRows.length; i++) {
        const candidate = (keyCheck.keyHeaders && keyCheck.keyHeaders.length > 0 ? colVal(allRows[i], headers, ...keyCheck.keyHeaders) : "") || String(allRows[i][keyCheck.colIndex] ?? "").trim();
        if (candidate.toLowerCase() === expected) {
          relocatedRow = i + 1;
          break;
        }
      }
      if (relocatedRow <= 1) {
        throw new Error(`Baris data '${keyCheck.expectedValue}' di tab '${tabName}' berubah atau telah dihapus.`);
      }
      targetRow = relocatedRow;
      range = `'${tabName}'!A${targetRow}:${endColLetter}${targetRow}`;
      existingFormulas = (await readSheetFormulas(range))[0] ?? [];
    }
  }
  const merged = values.map((val, idx) => {
    const currentFormula = existingFormulas[idx];
    if (typeof currentFormula === "string" && currentFormula.trim().startsWith("=")) {
      return currentFormula;
    }
    if (val === null) {
      return existingFormulas[idx] ?? "";
    }
    return sanitizeSheetCellValue(val);
  });
  await ctx.client.spreadsheets.values.update({
    spreadsheetId: ctx.sheetId,
    range,
    valueInputOption: "USER_ENTERED",
    requestBody: { values: [merged] }
  });
  invalidateSheetCache(tabName);
}
async function readSheetValuesOptional(range, useCache = true) {
  try {
    return await readSheetValues(range, useCache);
  } catch (err) {
    const msg = err instanceof Error ? err.message.toLowerCase() : String(err ?? "").toLowerCase();
    if (msg.includes("unable to parse range")) {
      return [];
    }
    throw err;
  }
}
var STOCK_OPNAME_TAB = "Stock Opname";
var STOCK_OPNAME_HEADERS = [
  "ID Opname",
  "Tanggal Opname",
  "Kategori",
  "Kode Material",
  "Nama Material",
  "Spec",
  "UoM",
  "Stok Sistem",
  "Hasil Opname (Stok Awal)",
  "Selisih",
  "Harga Satuan",
  "Nilai Stok Baru",
  "Petugas",
  "Catatan"
];
var ensuredStockOpnameSheetIds = /* @__PURE__ */ new Set();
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
    const rawActive = getCell(r, -1, "Aktif", "Status", "Status Akun", "Active");
    const active = rawActive === "" ? true : parseSheetFlag(rawActive);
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
      active,
      password: includePasswords ? getCell(r, 4, "Password", "Pass") : void 0,
      permissions: applyRoleBaselinePermissions(role, parsedPerms, rawFlagsEmpty)
    };
  });
}
var scmRepo = {
  isLiveSheets() {
    return isGoogleSheetsConfigured();
  },
  async getOtorisasiUsers(includePasswords = false, useCache = true) {
    const rows = await readSheetValues("Otorisasi!A1:Z50", useCache);
    return parseOtorisasiRows(rows, includePasswords);
  },
  async migrateUserPasswordHash(email, passwordHash) {
    const rows = await readSheetValues("Otorisasi!A1:Z50", false);
    const headers = rows.length > 0 ? headerIndexMap(rows[0]) : /* @__PURE__ */ new Map();
    for (let i = 1; i < rows.length; i++) {
      const emailCell = colVal(rows[i], headers, "Email", "E-mail") || String(rows[i][1] ?? "").trim();
      if (emailCell.toLowerCase() === email.toLowerCase()) {
        const existingRow = rows[i];
        const updatedRow = [
          existingRow[0] ?? null,
          existingRow[1] ?? email,
          existingRow[2] ?? null,
          existingRow[3] ?? null,
          passwordHash,
          existingRow[5] ?? null,
          existingRow[6] ?? null,
          existingRow[7] ?? null,
          existingRow[8] ?? null,
          existingRow[9] ?? null
        ];
        await updateSheetRowSafe("Otorisasi", i + 1, "J", updatedRow, {
          colIndex: 1,
          expectedValue: emailCell,
          keyHeaders: ["Email", "E-mail"]
        });
        return;
      }
    }
  },
  async upsertOtorisasiUser(input) {
    const rows = await readSheetValues("Otorisasi!A1:Z50", false);
    const headers = rows.length > 0 ? headerIndexMap(rows[0]) : /* @__PURE__ */ new Map();
    let matchRowIndex = -1;
    let existingRow = [];
    for (let i = 1; i < rows.length; i++) {
      const emailCell = colVal(rows[i], headers, "Email", "E-mail") || String(rows[i][1] ?? "").trim();
      if (emailCell.toLowerCase() === input.email.toLowerCase()) {
        matchRowIndex = i + 1;
        existingRow = rows[i];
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
    const maxCol = Math.max(rows[0]?.length ?? 10, rows[1]?.length ?? 10, 10);
    for (let c = 10; c < maxCol; c++) {
      rowArray.push(existingRow[c] ?? null);
    }
    const findHeaderIdx = (...candidates) => {
      for (const c of candidates) {
        const idx = headers.get(c.toLowerCase());
        if (idx !== void 0) return idx;
      }
      return -1;
    };
    const cooIdx = findHeaderIdx("Hak Akses - Approval COO", "Hak Akses/Approval COO", "Approval COO");
    if (cooIdx >= 10) rowArray[cooIdx] = formatSheetFlag(Boolean(input.permissions.approvalCOO));
    const cfoIdx = findHeaderIdx("Hak Akses - Approval CFO", "Hak Akses/Approval CFO", "Approval CFO");
    if (cfoIdx >= 10) rowArray[cfoIdx] = formatSheetFlag(Boolean(input.permissions.approvalCFO));
    const cfgIdx = findHeaderIdx("Hak Akses - Configuration", "Hak Akses/Configuration", "Configuration");
    if (cfgIdx >= 10) rowArray[cfgIdx] = formatSheetFlag(Boolean(input.permissions.configuration));
    const activeIdx = findHeaderIdx("Aktif", "Status", "Status Akun", "Active");
    if (activeIdx >= 10) rowArray[activeIdx] = formatSheetFlag(input.active !== false);
    const endCol = colIndexToLetter(rowArray.length - 1);
    if (matchRowIndex > 1) {
      await updateSheetRowSafe("Otorisasi", matchRowIndex, endCol, rowArray, {
        colIndex: 1,
        expectedValue: input.email,
        keyHeaders: ["Email", "E-mail"]
      });
    } else {
      await appendSheetRow(`Otorisasi!A1:${endCol}50`, rowArray.map((v) => v ?? ""));
    }
    return {
      no: Number(rowArray[0]),
      email: input.email,
      userName: input.userName,
      role: input.role,
      active: input.active !== false,
      permissions: input.permissions
    };
  },
  async getQuerySites() {
    const batch = await readSheetValuesBatch(["Query!A1:AR3676", "Query!AX1:AX3676"]);
    const mainRows = batch.get("Query!A1:AR3676") ?? [];
    const axRows = batch.get("Query!AX1:AX3676") ?? [];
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
  async searchQuerySites(query, limit = 50) {
    const allSites = await this.getQuerySites();
    const q = query.trim().toLowerCase();
    const matched = !q ? allSites : allSites.filter(
      (s) => s.siteId.toLowerCase().includes(q) || s.locationName.toLowerCase().includes(q) || s.city.toLowerCase().includes(q) || s.province.toLowerCase().includes(q) || s.epcName.toLowerCase().includes(q)
    );
    const safeLimit = Math.max(1, Math.min(500, limit));
    return {
      sites: matched.slice(0, safeLimit),
      total: matched.length
    };
  },
  async getMasterSow() {
    const rows = await readSheetValuesOptional("'Master SOW'!A1:D200");
    if (rows.length < 2) return [];
    const headers = headerIndexMap(rows[0]);
    return rows.slice(1).filter((r) => Boolean(colVal(r, headers, "Kode Pekerjaan"))).map((r, idx) => ({
      kodePekerjaan: colVal(r, headers, "Kode Pekerjaan"),
      no: parseNumber(colVal(r, headers, "No")) || idx + 1,
      deskripsiPekerjaan: colVal(r, headers, "Deskripsi Pekerjaan", "Uraian Pekerjaan"),
      targetPenyelesaian: colVal(r, headers, "Target Penyelesaian")
    }));
  },
  async getMasterItems() {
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
    const emptyDropdown = {
      mitra: [],
      noTlpn: [],
      chargerType: [],
      epcName: [],
      masterSow: [],
      expedition: [],
      projectName: [],
      termin: []
    };
    const rows = await readSheetValuesOptional("'Master Dropdown'!A1:H50");
    if (rows.length < 2) return emptyDropdown;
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
      ratingSla: parseNumber(colVal(r, headers, "Rating SLA")),
      catatan: colVal(r, headers, "Catatan")
    }));
    return computeVendorDynamicMetrics(list, spks, procurements);
  },
  async saveVendor(vendor, isEdit) {
    const rows = await readSheetValuesOptional("'Vendor Management'!A1:L", false);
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
        await updateSheetRowSafe("Vendor Management", rowNum, "L", rowPayload, {
          colIndex: 0,
          expectedValue: vendor.idVendor,
          keyHeaders: ["ID Vendor"]
        });
        return vendor;
      }
    }
    await appendSheetRow("'Vendor Management'!A1:L", rowPayload.map((v) => v ?? ""));
    return vendor;
  },
  async getSpks() {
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
      linkMaps: colVal(r, headers, "Link Maps"),
      idVendor: colVal(r, headers, "ID Vendor")
    }));
  },
  async saveSpk(spk, isEdit) {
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
      const rows = await readSheetValuesOptional("'SPK Management'!A1:V", false);
      const headers = rows.length > 0 ? headerIndexMap(rows[0]) : /* @__PURE__ */ new Map();
      for (let i = 1; i < rows.length; i++) {
        if (colVal(rows[i], headers, "No. SPK") === spk.noSpk) {
          await updateSheetRowSafe("SPK Management", i + 1, "V", rowPayload, {
            colIndex: 0,
            expectedValue: spk.noSpk,
            keyHeaders: ["No. SPK"]
          });
          return spk;
        }
      }
    }
    await appendSheetRow("'SPK Management'!A1:V", rowPayload.map((v) => v ?? ""));
    return spk;
  },
  async getProcurements() {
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
        metodeSpk: colVal(r, headers, "Metode SPK") || "CLX",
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
    const [procurements, goodsReceipts, rows] = await Promise.all([
      this.getProcurements(),
      this.getGoodsReceipts(),
      readSheetValuesOptional("'DB PO'!A1:P")
    ]);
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
    return aggregateDbPoRecords(procurements, metaMap, goodsReceipts);
  },
  async updateDbPoMeta(noPo, patch) {
    const dbPos = await this.getDbPos();
    const current = dbPos.find((d) => d.noPo === noPo);
    if (!current) return;
    const rows = await readSheetValuesOptional("'DB PO'!A1:P", false);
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
        await updateSheetRowSafe("DB PO", i + 1, "P", rowPayload, {
          colIndex: 0,
          expectedValue: noPo,
          keyHeaders: ["No. PO"]
        });
        return;
      }
    }
    await appendSheetRow("'DB PO'!A1:P", rowPayload.map((v) => v ?? ""));
  },
  async getGaReadiness() {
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
    const rows = await readSheetValuesOptional("'GA & Site Readiness'!A1:L", false);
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
          await updateSheetRowSafe("GA & Site Readiness", i + 1, "L", rowPayload, {
            colIndex: 1,
            expectedValue: record.siteId,
            keyHeaders: ["Site ID"]
          });
          return record;
        }
      }
    }
    await appendSheetRow("'GA & Site Readiness'!A1:L", rowPayload.map((v) => v ?? ""));
    return record;
  },
  async getLogistics() {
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
      metodeSpk: colVal(r, headers, "Metode SPK") || "CLX",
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
      const rows = await readSheetValuesOptional("'Logistic & Delivery'!A1:S", false);
      const headers = rows.length > 0 ? headerIndexMap(rows[0]) : /* @__PURE__ */ new Map();
      for (let i = 1; i < rows.length; i++) {
        if (colVal(rows[i], headers, "ID", "No. DO") === record.id) {
          await updateSheetRowSafe("Logistic & Delivery", i + 1, "S", rowPayload, {
            colIndex: 0,
            expectedValue: record.id,
            keyHeaders: ["ID", "No. DO"]
          });
          return record;
        }
      }
    }
    await appendSheetRow("'Logistic & Delivery'!A1:S", rowPayload.map((v) => v ?? ""));
    return record;
  },
  async getGoodsReceipts() {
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
    if (stockResult.targetTab) {
      const targetList = stockResult.targetTab === "Stock Management" ? stockResult.updatedProject : stockResult.updatedGa;
      const updatedItem = targetList.find((s) => s.kodeMaterial === record.kodeMaterial);
      if (updatedItem) {
        await this.upsertStockItem(stockResult.targetTab, updatedItem);
        await appendSheetRowOptional("'Mutasi Stok'!A1:I", [
          record.tglGr || (/* @__PURE__ */ new Date()).toISOString().slice(0, 10),
          stockResult.targetTab,
          record.kodeMaterial,
          record.namaMaterial,
          "MASUK (GR)",
          record.qtyDiterima,
          updatedItem.stokAkhir,
          record.noGr,
          record.penerimaLogistik
        ]);
      }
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
    invalidateSheetCache("DB PO");
    return { gr: record, stockTabUpdated: stockResult.targetTab };
  },
  async getStockProject() {
    return this.readStockTab("Stock Management", "Material Project");
  },
  async getStockGa() {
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
    const rows = await readSheetValuesOptional(`'${tabName}'!A1:K`, false);
    const headers = rows.length > 0 ? headerIndexMap(rows[0]) : /* @__PURE__ */ new Map();
    const rowPayload = [
      item.kodeMaterial,
      item.namaMaterial,
      item.spec,
      item.uom,
      item.stokAwal,
      item.qtyMasuk,
      item.qtyKeluar,
      item.stokAkhir,
      // Formula preserved automatically by updateSheetRowSafe if cell starts with '='
      item.minStok,
      item.hargaSatuan,
      item.nilaiStok
      // Formula preserved automatically by updateSheetRowSafe if cell starts with '='
    ];
    for (let i = 1; i < rows.length; i++) {
      if (colVal(rows[i], headers, "Kode Material") === item.kodeMaterial) {
        await updateSheetRowSafe(tabName, i + 1, "K", rowPayload, {
          colIndex: 0,
          expectedValue: item.kodeMaterial,
          keyHeaders: ["Kode Material"]
        });
        return item;
      }
    }
    await appendSheetRow(`'${tabName}'!A1:K`, rowPayload.map((v) => v ?? ""));
    return item;
  },
  async ensureStockOpnameSheet() {
    const ctx = requireSheetsClient();
    if (ensuredStockOpnameSheetIds.has(ctx.sheetId)) {
      return { created: false, sheetTitle: STOCK_OPNAME_TAB };
    }
    const meta = await ctx.client.spreadsheets.get({
      spreadsheetId: ctx.sheetId,
      fields: "sheets.properties(sheetId,title)"
    });
    const existing = meta.data.sheets?.find(
      (s) => s.properties?.title?.trim().toLowerCase() === STOCK_OPNAME_TAB.toLowerCase()
    );
    let created = false;
    let targetSheetId = existing?.properties?.sheetId ?? void 0;
    const actualTitle = existing?.properties?.title ?? STOCK_OPNAME_TAB;
    if (!existing) {
      const addRes = await ctx.client.spreadsheets.batchUpdate({
        spreadsheetId: ctx.sheetId,
        requestBody: {
          requests: [
            {
              addSheet: {
                properties: {
                  title: STOCK_OPNAME_TAB,
                  gridProperties: {
                    frozenRowCount: 1
                  }
                }
              }
            }
          ]
        }
      });
      targetSheetId = addRes.data.replies?.[0]?.addSheet?.properties?.sheetId ?? void 0;
      created = true;
    }
    const headerRows = await readSheetValuesOptional(`'${actualTitle}'!A1:N1`, false);
    const firstRow = headerRows[0] ?? [];
    const hasHeader = firstRow.some((cell) => cell.trim() !== "");
    if (created || !hasHeader) {
      await ctx.client.spreadsheets.values.update({
        spreadsheetId: ctx.sheetId,
        range: `'${actualTitle}'!A1:N1`,
        valueInputOption: "USER_ENTERED",
        requestBody: { values: [STOCK_OPNAME_HEADERS] }
      });
      if (targetSheetId !== void 0) {
        try {
          await ctx.client.spreadsheets.batchUpdate({
            spreadsheetId: ctx.sheetId,
            requestBody: {
              requests: [
                {
                  repeatCell: {
                    range: {
                      sheetId: targetSheetId,
                      startRowIndex: 0,
                      endRowIndex: 1,
                      startColumnIndex: 0,
                      endColumnIndex: STOCK_OPNAME_HEADERS.length
                    },
                    cell: {
                      userEnteredFormat: {
                        backgroundColor: { red: 0.059, green: 0.298, blue: 0.506 },
                        textFormat: {
                          bold: true,
                          foregroundColor: { red: 1, green: 1, blue: 1 }
                        },
                        horizontalAlignment: "CENTER",
                        verticalAlignment: "MIDDLE"
                      }
                    },
                    fields: "userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment)"
                  }
                }
              ]
            }
          });
        } catch {
        }
      }
    }
    ensuredStockOpnameSheetIds.add(ctx.sheetId);
    return { created, sheetTitle: actualTitle };
  },
  async getStockOpnames() {
    await this.ensureStockOpnameSheet();
    const rows = await readSheetValuesOptional(`'${STOCK_OPNAME_TAB}'!A1:N`);
    if (rows.length < 2) return [];
    const headers = headerIndexMap(rows[0]);
    const list = rows.slice(1).filter((r) => Boolean(colVal(r, headers, "Kode Material", "ID Opname"))).map((r, idx) => {
      const rawCat = colVal(r, headers, "Kategori");
      const kategori = rawCat.toUpperCase() === "GA" ? "GA" : "Material Project";
      const stokSistem = parseNumber(colVal(r, headers, "Stok Sistem"));
      const stokOpname = parseNumber(
        colVal(r, headers, "Hasil Opname (Stok Awal)", "Hasil Opname", "Stok Opname")
      );
      const rawSelisih = colVal(r, headers, "Selisih");
      const selisih = rawSelisih !== "" ? parseNumber(rawSelisih) : stokOpname - stokSistem;
      const hargaSatuan = parseNumber(colVal(r, headers, "Harga Satuan"));
      const nilaiStokBaru = parseNumber(colVal(r, headers, "Nilai Stok Baru")) || stokOpname * hargaSatuan;
      return {
        idOpname: colVal(r, headers, "ID Opname") || `OPN-${idx + 1}`,
        tglOpname: parseSheetDate(colVal(r, headers, "Tanggal Opname", "Tgl Opname")),
        kategori,
        kodeMaterial: colVal(r, headers, "Kode Material"),
        namaMaterial: colVal(r, headers, "Nama Material"),
        spec: colVal(r, headers, "Spec"),
        uom: colVal(r, headers, "UoM", "Uom"),
        stokSistem,
        stokOpname,
        selisih,
        hargaSatuan,
        nilaiStokBaru,
        petugas: colVal(r, headers, "Petugas"),
        catatan: colVal(r, headers, "Catatan")
      };
    });
    return list.reverse();
  },
  async recordStockOpname(inputs) {
    const { created } = await this.ensureStockOpnameSheet();
    let [stockProject, stockGa, masterItems] = await Promise.all([
      this.getStockProject(),
      this.getStockGa(),
      this.getMasterItems()
    ]);
    const records = [];
    const opnameRows = [];
    const mutasiRows = [];
    for (const input of inputs) {
      const isGa = input.kategori === "GA";
      const tabName = isGa ? "Stock GA" : "Stock Management";
      const currentList = isGa ? stockGa : stockProject;
      const result = applyStockOpnameToStock(input, currentList, masterItems);
      if (isGa) {
        stockGa = result.updatedList;
      } else {
        stockProject = result.updatedList;
      }
      await this.upsertStockItem(tabName, result.updatedItem);
      const rec = result.opnameRecord;
      records.push(rec);
      opnameRows.push([
        rec.idOpname,
        rec.tglOpname,
        rec.kategori,
        rec.kodeMaterial,
        rec.namaMaterial,
        rec.spec,
        rec.uom,
        rec.stokSistem,
        rec.stokOpname,
        rec.selisih,
        rec.hargaSatuan,
        rec.nilaiStokBaru,
        rec.petugas,
        rec.catatan
      ]);
      mutasiRows.push([
        rec.tglOpname,
        tabName,
        rec.kodeMaterial,
        rec.namaMaterial,
        "OPNAME (STOK AWAL)",
        rec.selisih,
        rec.stokOpname,
        rec.idOpname,
        rec.petugas
      ]);
    }
    await appendSheetRows(`'${STOCK_OPNAME_TAB}'!A1:N`, opnameRows);
    await appendSheetRowsOptional("'Mutasi Stok'!A1:I", mutasiRows);
    invalidateSheetCache("Stock Management");
    invalidateSheetCache("Stock GA");
    invalidateSheetCache(STOCK_OPNAME_TAB);
    return {
      records,
      stockProject,
      stockGa,
      sheetCreated: created
    };
  },
  async recordStockAdjustment(tabName, updated, qtyKeluarAdd, actor) {
    await this.upsertStockItem(tabName, updated);
    if (qtyKeluarAdd > 0) {
      await appendSheetRowOptional("'Mutasi Stok'!A1:I", [
        (/* @__PURE__ */ new Date()).toISOString().slice(0, 10),
        tabName,
        updated.kodeMaterial,
        updated.namaMaterial,
        "KELUAR (ADJ)",
        qtyKeluarAdd,
        updated.stokAkhir,
        "ADJUSTMENT",
        actor
      ]);
    }
    return updated;
  },
  async appendAuditLog(actorEmail, actorRole, action, targetDoc, details) {
    try {
      await appendSheetRowOptional("'Audit Log'!A1:F", [
        (/* @__PURE__ */ new Date()).toISOString(),
        actorEmail,
        actorRole,
        action,
        targetDoc,
        details
      ]);
    } catch {
    }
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

// server/middleware.ts
async function resolveLiveSessionUser(req) {
  const session = extractSessionFromRequest(req);
  if (!session) return null;
  if (!scmRepo.isLiveSheets()) {
    return session.user.active === false ? null : session.user;
  }
  const users = await scmRepo.getOtorisasiUsers(false, true);
  const live = users.find(
    (u) => u.email.toLowerCase() === session.user.email.toLowerCase()
  );
  if (!live || live.active === false) {
    return null;
  }
  return {
    no: live.no,
    email: live.email,
    userName: live.userName,
    role: live.role,
    active: live.active,
    permissions: live.permissions
  };
}
function requireAuth(req, res, next) {
  void (async () => {
    const liveUser = await resolveLiveSessionUser(req);
    if (!liveUser) {
      clearSessionCookie(req, res);
      res.status(401).json({
        error: "Sesi tidak valid, telah berakhir, atau akun dinonaktifkan. Silakan login kembali."
      });
      return;
    }
    req.authUser = liveUser;
    next();
  })().catch(next);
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
var LOGIN_RATE_WINDOW_MS = 5 * 60 * 1e3;
var LOGIN_MAX_FAILURES = 15;
var loginAttempts = /* @__PURE__ */ new Map();
function getClientKey(req) {
  const fwd = req.headers["x-forwarded-for"];
  const ip = (typeof fwd === "string" ? fwd.split(",")[0] : req.ip || "unknown").trim();
  return ip;
}
function isLoginRateLimited(key) {
  const entry = loginAttempts.get(key);
  if (!entry) return false;
  if (Date.now() > entry.resetAt) {
    loginAttempts.delete(key);
    return false;
  }
  return entry.count >= LOGIN_MAX_FAILURES;
}
function recordLoginFailure(key) {
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry || now > entry.resetAt) {
    loginAttempts.set(key, { count: 1, resetAt: now + LOGIN_RATE_WINDOW_MS });
  } else {
    entry.count += 1;
  }
}
function clearLoginFailures(key) {
  loginAttempts.delete(key);
}
function safeAsync(fn) {
  return (req, res, next) => {
    void fn(req, res, next).catch(next);
  };
}
apiRouter.use(express.json({ limit: "2mb" }));
apiRouter.use(requireCsrfOrigin);
apiRouter.get("/health", (_req, res) => {
  const missingEnvVars = getMissingGoogleSheetsEnvVars();
  res.json({
    ok: true,
    mode: "google-sheets",
    configured: scmRepo.isLiveSheets(),
    missingEnvVars
  });
});
apiRouter.get("/auth/me", async (req, res, next) => {
  try {
    const liveUser = await resolveLiveSessionUser(req);
    if (!liveUser) {
      res.json({
        authenticated: false,
        user: null,
        mode: "google-sheets"
      });
      return;
    }
    res.json({
      authenticated: true,
      user: liveUser,
      mode: "google-sheets"
    });
  } catch (err) {
    next(err);
  }
});
apiRouter.get("/auth/status", async (_req, res) => {
  if (!scmRepo.isLiveSheets()) {
    res.json({
      sheetsConnected: false,
      sheetsError: formatMissingGoogleSheetsEnvMessage(),
      missingEnvVars: getMissingGoogleSheetsEnvVars()
    });
    return;
  }
  try {
    const [users, opnameSheet] = await Promise.all([
      scmRepo.getOtorisasiUsers(false),
      scmRepo.ensureStockOpnameSheet().catch(() => null)
    ]);
    res.json({
      sheetsConnected: true,
      userCount: users.length,
      stockOpnameSheetReady: Boolean(opnameSheet)
    });
  } catch (err) {
    res.json({
      sheetsConnected: false,
      sheetsError: classifyGoogleSheetsError(err)
    });
  }
});
apiRouter.post("/auth/login", async (req, res) => {
  try {
    const clientKey = getClientKey(req);
    if (isLoginRateLimited(clientKey)) {
      res.status(429).json({
        error: "Terlalu banyak percobaan login gagal. Silakan tunggu 5 menit sebelum mencoba lagi."
      });
      return;
    }
    const identifier = String(req.body?.identifier ?? "").trim().toLowerCase();
    const password = String(req.body?.password ?? "");
    if (!identifier || !password) {
      res.status(400).json({ error: "Email / User Name dan Password wajib diisi." });
      return;
    }
    const users = await scmRepo.getOtorisasiUsers(true, false);
    const matched = users.find(
      (u) => u.email.toLowerCase() === identifier || u.userName.toLowerCase() === identifier
    );
    if (!matched) {
      recordLoginFailure(clientKey);
      res.status(401).json({
        error: "Email atau User Name tidak ditemukan di tab Otorisasi Google Sheets."
      });
      return;
    }
    if (matched.active === false) {
      res.status(403).json({
        error: "Akun Anda berstatus Non-Aktif di tab Otorisasi. Hubungi Admin untuk mengaktifkan."
      });
      return;
    }
    if (!matched.password) {
      recordLoginFailure(clientKey);
      res.status(401).json({
        error: "Kolom Password di tab Otorisasi masih kosong untuk akun ini."
      });
      return;
    }
    if (!verifyPassword(password, matched.password)) {
      recordLoginFailure(clientKey);
      res.status(401).json({ error: "Password tidak sesuai. Silakan periksa kembali." });
      return;
    }
    clearLoginFailures(clientKey);
    if (process.env.MIGRATE_PASSWORDS_TO_SCRYPT === "true" && !matched.password.startsWith("scrypt$")) {
      try {
        await scmRepo.migrateUserPasswordHash(matched.email, hashPasswordScrypt(password));
      } catch (migErr) {
        console.warn("Password migration skipped:", migErr);
      }
    }
    const authUser = {
      no: matched.no,
      email: matched.email,
      userName: matched.userName,
      role: matched.role,
      active: true,
      permissions: matched.permissions
    };
    const token = signSessionJwt(authUser);
    setSessionCookie(req, res, token);
    void scmRepo.appendAuditLog(authUser.email, authUser.role, "LOGIN", authUser.email, "Login sukses");
    res.json({ user: authUser, token, mode: "google-sheets" });
  } catch (err) {
    console.error("Login error:", err);
    res.status(500).json({ error: classifyGoogleSheetsError(err) });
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
      mode: "google-sheets"
    });
  } catch (err) {
    console.error("Master fetch error:", err);
    res.status(500).json({ error: "Gagal membaca data master dari Google Sheets." });
  }
});
apiRouter.get(
  "/sites",
  requireAuth,
  safeAsync(async (req, res) => {
    const q = String(req.query.q ?? "");
    const limit = Number(req.query.limit) || 50;
    const result = await scmRepo.searchQuerySites(q, limit);
    res.json(result);
  })
);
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
      ratingSla: Number(b.ratingSla) || 0,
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
    void scmRepo.appendAuditLog(
      req.authUser.email,
      req.authUser.role,
      b.isEdit ? "SPK_UPDATE" : "SPK_CREATE",
      saved.noSpk,
      `Site=${saved.siteId}, Mitra=${saved.mitra}, Metode=${saved.metodeSpk}`
    );
    res.json({ spk: saved });
  })
);
async function handleSpkApprove(req, res, noSpkRaw) {
  if (!canApproveCOO(req.authUser)) {
    res.status(403).json({
      error: "Hanya user dengan Hak Akses/Approval COO yang dapat menyetujui atau menolak SPK."
    });
    return;
  }
  const noSpk = noSpkRaw.trim();
  if (!noSpk) {
    res.status(400).json({ error: "No. SPK wajib disertakan." });
    return;
  }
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
  void scmRepo.appendAuditLog(
    req.authUser.email,
    req.authUser.role,
    decision === "Approved" ? "SPK_APPROVE" : "SPK_REJECT",
    updated.noSpk,
    `Status=${updated.statusSpk}`
  );
  res.json({ spk: updated });
}
apiRouter.post(
  "/spk/approve",
  requireAuth,
  requireModule("spk"),
  safeAsync(async (req, res) => {
    await handleSpkApprove(req, res, String(req.body?.noSpk ?? ""));
  })
);
apiRouter.post(
  "/spk/:noSpk/approve",
  requireAuth,
  requireModule("spk"),
  safeAsync(async (req, res) => {
    await handleSpkApprove(req, res, decodeURIComponent(req.params.noSpk));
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
    const [spks, masterItems, existingProcurements] = await Promise.all([
      scmRepo.getSpks(),
      scmRepo.getMasterItems(),
      scmRepo.getProcurements()
    ]);
    const spk = spks.find((s) => s.noSpk === b.noSpk);
    if (!spk) {
      res.status(404).json({ error: "No. SPK tidak ditemukan." });
      return;
    }
    if (spk.approvalCso !== "Approved") {
      res.status(400).json({
        error: `SPK ${spk.noSpk} berstatus Approval '${spk.approvalCso}'. Pengajuan PO hanya dapat dibuat setelah SPK disetujui (Approved).`
      });
      return;
    }
    const evaluation = evaluateProcurementSpk(spk);
    let overrideNote = "";
    if (evaluation.mode === "turnkey_exempt") {
      if (!b.forceOverride) {
        res.status(400).json({
          error: "SPK metode Turnkey berstatus Bebas Pengadaan (Turnkey) dan tidak memerlukan PO material."
        });
        return;
      }
      if (!isAdminRole(req.authUser)) {
        res.status(403).json({
          error: "Hanya Super Admin / Admin yang dapat melakukan override pengadaan untuk SPK Turnkey."
        });
        return;
      }
      const reason = String(b.overrideReason ?? b.catatan ?? "").trim();
      if (reason.length < 10) {
        res.status(400).json({
          error: "Override SPK Turnkey wajib menyertakan alasan tertulis minimal 10 karakter."
        });
        return;
      }
      overrideNote = `[OVERRIDE TURNKEY: ${reason}] `;
    }
    const noPo = String(b.noPo || `PO-CLX-${Date.now().toString().slice(-6)}`).trim();
    const vendorName = String(b.vendor).trim();
    const termin = String(b.termin ?? "").trim();
    const samePoLines = existingProcurements.filter((p) => p.noPo === noPo);
    if (samePoLines.length > 0) {
      const head = samePoLines[0];
      if (head.noSpk !== spk.noSpk) {
        res.status(400).json({
          error: `No. PO ${noPo} sudah terikat ke SPK ${head.noSpk}. Tidak dapat digabung dengan SPK berbeda.`
        });
        return;
      }
      if (head.vendor.trim().toLowerCase() !== vendorName.toLowerCase()) {
        res.status(400).json({
          error: `No. PO ${noPo} sudah terdaftar untuk vendor '${head.vendor}'. Gunakan No. PO baru untuk vendor berbeda.`
        });
        return;
      }
      if (head.termin && termin && head.termin.trim().toLowerCase() !== termin.toLowerCase()) {
        res.status(400).json({
          error: `No. PO ${noPo} sudah memiliki termin '${head.termin}'. Termin harus konsisten pada PO yang sama.`
        });
        return;
      }
    }
    const item = masterItems.find((m) => m.materialCode === b.kodeMaterial);
    const qty = Math.max(1, Number(b.qty) || 1);
    const hargaSatuan = item ? item.price : Math.max(0, Number(b.hargaSatuan) || 0);
    const totalHarga = calculatePoLineTotal(qty, hargaSatuan);
    const record = {
      id: `PRC-${Date.now().toString().slice(-6)}`,
      noPo,
      tglPo: String(b.tglPo || (/* @__PURE__ */ new Date()).toISOString().slice(0, 10)),
      noSpk: spk.noSpk,
      siteId: spk.siteId,
      namaLokasi: spk.namaLokasi,
      metodeSpk: spk.metodeSpk,
      vendor: vendorName,
      kategoriKebutuhan: b.kategoriKebutuhan === "GA" ? "GA" : "Material Project",
      kodeMaterial: item ? item.materialCode : String(b.kodeMaterial),
      namaMaterial: item ? item.materialName : String(b.namaMaterial ?? ""),
      spec: item ? item.spec : String(b.spec ?? ""),
      uom: item ? item.uom : String(b.uom ?? "Unit"),
      qty,
      hargaSatuan,
      totalHarga,
      termin,
      approvalCfo: "Pending",
      statusPengadaan: "Diajukan",
      catatan: `${overrideNote}${String(b.catatan ?? "").trim()}`.trim()
    };
    const saved = await scmRepo.addProcurement(record);
    void scmRepo.appendAuditLog(
      req.authUser.email,
      req.authUser.role,
      overrideNote ? "PO_CREATE_OVERRIDE" : "PO_CREATE",
      saved.noPo,
      `SPK=${saved.noSpk}, Item=${saved.kodeMaterial}, Qty=${saved.qty}, Vendor=${saved.vendor}`
    );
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
async function handleDbPoUpdate(req, res, noPoRaw) {
  const noPo = noPoRaw.trim();
  if (!noPo) {
    res.status(400).json({ error: "No. PO wajib disertakan." });
    return;
  }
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
  const currentList = await scmRepo.getDbPos();
  if (!currentList.some((p) => p.noPo === noPo)) {
    res.status(404).json({ error: `No. PO '${noPo}' tidak ditemukan di DB PO.` });
    return;
  }
  await scmRepo.updateDbPoMeta(noPo, patch);
  void scmRepo.appendAuditLog(
    req.authUser.email,
    req.authUser.role,
    patch.approvalCfo ? `PO_${patch.approvalCfo.toUpperCase()}` : "PO_META_UPDATE",
    noPo,
    JSON.stringify(patch)
  );
  const dbPos = await scmRepo.getDbPos();
  res.json({ dbPos });
}
apiRouter.put(
  "/db-po/update",
  requireAuth,
  requireModule("db-po"),
  safeAsync(async (req, res) => {
    await handleDbPoUpdate(req, res, String(req.body?.noPo ?? ""));
  })
);
apiRouter.post(
  "/db-po/update",
  requireAuth,
  requireModule("db-po"),
  safeAsync(async (req, res) => {
    await handleDbPoUpdate(req, res, String(req.body?.noPo ?? ""));
  })
);
apiRouter.put(
  "/db-po/:noPo",
  requireAuth,
  requireModule("db-po"),
  safeAsync(async (req, res) => {
    await handleDbPoUpdate(req, res, decodeURIComponent(req.params.noPo));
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
    const [spks, dbPos] = await Promise.all([scmRepo.getSpks(), scmRepo.getDbPos()]);
    const spk = spks.find((s) => s.noSpk === b.noSpk);
    if (!spk) {
      res.status(404).json({ error: "SPK tidak ditemukan." });
      return;
    }
    const evalResult = evaluateLogisticsSpk(spk);
    const isTurnkey = spk.tipeSpk === "Cons" && spk.metodeSpk === "Turnkey";
    if (!isTurnkey && spk.tipeSpk === "Cons") {
      if (spk.approvalCso !== "Approved") {
        res.status(400).json({
          error: `SPK ${spk.noSpk} masih berstatus '${spk.approvalCso}'. Pengiriman hanya dapat dicatat setelah SPK disetujui.`
        });
        return;
      }
      const requestedPo = String(b.noPo ?? "").trim();
      if (requestedPo && requestedPo !== "-") {
        const poMeta = dbPos.find((p) => p.noPo === requestedPo);
        if (!poMeta) {
          res.status(404).json({ error: `No. PO '${requestedPo}' tidak ditemukan di DB PO.` });
          return;
        }
        if (poMeta.approvalCfo !== "Approved") {
          res.status(400).json({
            error: `PO ${requestedPo} berstatus CFO '${poMeta.approvalCfo}'. Pengiriman logistik hanya dapat diproses setelah PO disetujui CFO.`
          });
          return;
        }
      }
    }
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
    void scmRepo.appendAuditLog(
      req.authUser.email,
      req.authUser.role,
      b.isEdit ? "LOGISTIC_UPDATE" : "LOGISTIC_CREATE",
      saved.noDo,
      `SPK=${saved.noSpk}, Status=${saved.statusPengiriman}`
    );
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
    const [procurements, masterItems, dbPos] = await Promise.all([
      scmRepo.getProcurements(),
      scmRepo.getMasterItems(),
      scmRepo.getDbPos()
    ]);
    const poLine = procurements.find(
      (p) => p.noPo === b.noPo && p.kodeMaterial === b.kodeMaterial
    );
    if (!poLine) {
      res.status(404).json({ error: "Detail item untuk No. PO tersebut tidak ditemukan." });
      return;
    }
    const dbPo = dbPos.find((d) => d.noPo === poLine.noPo);
    const effectiveCfoApproval = dbPo?.approvalCfo ?? poLine.approvalCfo;
    if (effectiveCfoApproval !== "Approved") {
      res.status(400).json({
        error: `PO ${poLine.noPo} berstatus CFO '${effectiveCfoApproval}'. Goods Receipt hanya dapat dicatat untuk PO yang sudah disetujui CFO.`
      });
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
    void scmRepo.appendAuditLog(
      req.authUser.email,
      req.authUser.role,
      "GR_CREATE",
      record.noGr,
      `PO=${record.noPo}, Material=${record.kodeMaterial}, Qty=${record.qtyDiterima}, Status=${record.statusPenerimaan}`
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
      const [stockProject, stockGa, stockOpnames] = await Promise.all([
        scmRepo.getStockProject(),
        scmRepo.getStockGa(),
        scmRepo.getStockOpnames()
      ]);
      res.json({ stockProject, stockGa, stockOpnames });
    } catch (err) {
      console.error("Stock fetch error:", err);
      res.status(500).json({ error: "Gagal memuat data Stock Management & Stock GA." });
    }
  }
);
apiRouter.get(
  "/stock/opname",
  requireAuth,
  requireModule("stock"),
  async (_req, res) => {
    try {
      const stockOpnames = await scmRepo.getStockOpnames();
      res.json({ stockOpnames, sheetReady: true });
    } catch (err) {
      console.error("Stock Opname fetch error:", err);
      res.status(500).json({ error: classifyGoogleSheetsError(err) });
    }
  }
);
apiRouter.post(
  "/stock/opname",
  requireAuth,
  requireModule("stock"),
  safeAsync(async (req, res) => {
    const b = req.body ?? {};
    const tglOpname = String(b.tglOpname || (/* @__PURE__ */ new Date()).toISOString().slice(0, 10)).trim();
    const defaultCatatan = String(b.catatan ?? "").trim();
    const actor = req.authUser?.userName || req.authUser?.email || "System";
    const rawItems = Array.isArray(b.items) ? b.items : b.kodeMaterial ? [b] : [];
    if (rawItems.length === 0) {
      res.status(400).json({ error: "Minimal 1 item material wajib dipilih untuk Stock Opname." });
      return;
    }
    const batchId = `OPN-${Date.now().toString().slice(-6)}`;
    const inputs = [];
    for (let i = 0; i < rawItems.length; i++) {
      const raw = rawItems[i];
      const kategori = raw.kategori === "GA" ? "GA" : "Material Project";
      if (!canAdjustStock(req.authUser, kategori)) {
        res.status(403).json({
          error: `Anda tidak memiliki izin melakukan Stock Opname untuk kategori ${kategori}.`
        });
        return;
      }
      const kodeMaterial = String(raw.kodeMaterial ?? "").trim();
      if (!kodeMaterial) {
        res.status(400).json({ error: "Kode Material wajib dipilih pada setiap baris opname." });
        return;
      }
      const parsedCount = Number(raw.stokOpname);
      if (raw.stokOpname === "" || raw.stokOpname === void 0 || !Number.isFinite(parsedCount) || parsedCount < 0) {
        res.status(400).json({
          error: `Hasil Opname untuk material '${kodeMaterial}' wajib berupa angka >= 0.`
        });
        return;
      }
      const parsedMinStok = raw.minStok !== void 0 && raw.minStok !== "" && Number.isFinite(Number(raw.minStok)) ? Math.max(0, Math.round(Number(raw.minStok))) : void 0;
      inputs.push({
        idOpname: rawItems.length > 1 ? `${batchId}-${i + 1}` : batchId,
        tglOpname,
        kategori,
        kodeMaterial,
        stokOpname: Math.round(parsedCount),
        minStok: parsedMinStok,
        petugas: actor,
        catatan: String(raw.catatan ?? defaultCatatan).trim()
      });
    }
    const result = await scmRepo.recordStockOpname(inputs);
    void scmRepo.appendAuditLog(
      req.authUser.email,
      req.authUser.role,
      "STOCK_OPNAME",
      inputs.map((x) => `${x.kodeMaterial}:${x.stokOpname}`).join(", "),
      `TotalItem=${result.records.length}, Tanggal=${tglOpname}`
    );
    res.json(result);
  })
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
    const actor = req.authUser?.userName || req.authUser?.email || "System";
    await scmRepo.recordStockAdjustment(tabName, updated, qtyKeluarAdd, actor);
    void scmRepo.appendAuditLog(
      req.authUser.email,
      req.authUser.role,
      "STOCK_ADJUST",
      updated.kodeMaterial,
      `Tab=${tabName}, Keluar+=${qtyKeluarAdd}, MinStok=${nextMinStok}, Akhir=${nextStokAkhir}`
    );
    res.json({ stock: updated });
  })
);
apiRouter.get(
  "/users",
  requireAuth,
  requireModule("configuration"),
  async (_req, res) => {
    try {
      const users = await scmRepo.getOtorisasiUsers(false, false);
      res.json({
        users,
        mode: "google-sheets"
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
        active: b.active !== false,
        permissions: sanitizePermissions(b.permissions ?? {}),
        passwordHash
      });
      void scmRepo.appendAuditLog(
        req.authUser.email,
        req.authUser.role,
        "USER_UPSERT",
        saved.email,
        `Role=${saved.role}, Active=${saved.active !== false}`
      );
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
  const refId = crypto2.randomUUID().slice(0, 8);
  console.error(`Unhandled API error [Ref:${refId}]:`, err);
  if (res.headersSent) return;
  const raw = err instanceof Error ? err.message : String(err ?? "");
  const isSheetOrAuthErr = /google|sheet|gaxios|pem|private key|403|404|unable to parse range|invalid_grant/i.test(raw);
  res.status(500).json({
    error: isSheetOrAuthErr ? classifyGoogleSheetsError(err) : `Terjadi kesalahan internal server (Ref: ${refId}).`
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
