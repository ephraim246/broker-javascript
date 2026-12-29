import multer from "multer";
import path from "node:path";
import fs from "node:fs";
import { randomBytes } from "node:crypto";
import { getPool } from "../database/pool.js";

const uploadDir = path.resolve("public/uploads/photos");
fs.mkdirSync(uploadDir, { recursive: true });
const storage = multer.diskStorage({
  destination: function (_req, _file, cb) { cb(null, uploadDir); },
  filename: function (_req, file, cb) { cb(null, randomBytes(16).toString("hex") + path.extname(file.originalname).toLowerCase()); }
});
export const uploadPaymentBarcode = multer({
  storage,
  limits: { fileSize: 500 * 1024 },
  fileFilter: function (_req, file, cb) {
    const allowed = ["image/jpeg", "image/png"];
    cb(allowed.includes(file.mimetype) ? null : new Error("Barcode must be a JPG or PNG image."), allowed.includes(file.mimetype));
  }
}).single("barcode");

function back(req, res, type, message) {
  req.session.flash = { [type]: message };
  return res.redirect("back");
}
function methodValues(body, barcode) {
  return [
    String(body.name || "").trim(), body.minimum ?? "0", body.maximum ?? "0",
    body.charges ?? "0", body.chargetype || "fixed", body.note || null,
    body.methodtype || "currency", body.url || null, body.bank || null,
    body.account_name || null, body.account_number || null, body.swift || null,
    body.walletaddress || null, barcode ?? null, body.wallettype || null,
    body.typefor || "deposit", body.status || "enabled"
  ];
}
function validMethod(body) {
  const name = String(body.name || "").trim();
  const minimum = Number(body.minimum), maximum = Number(body.maximum), charges = Number(body.charges);
  return name.length > 0 && name.length <= 191 &&
    Number.isFinite(minimum) && minimum >= 0 &&
    Number.isFinite(maximum) && maximum >= minimum &&
    Number.isFinite(charges) && charges >= 0 &&
    ["fixed", "percentage"].includes(body.chargetype || "fixed") &&
    ["currency", "crypto"].includes(body.methodtype || "currency") &&
    ["deposit", "withdrawal", "both"].includes(body.typefor || "deposit") &&
    ["enabled", "disabled"].includes(body.status || "enabled");
}

export async function showPaymentSettings(req, res, next) {
  try {
    const [[settings]] = await getPool().query("SELECT * FROM settings WHERE id = 1 LIMIT 1");
    const [[cpd]] = await getPool().query("SELECT * FROM cp_transactions WHERE id = 1 LIMIT 1");
    const [[paystack]] = await getPool().query("SELECT * FROM paystacks WHERE id = 1 LIMIT 1");
    const [[moreSettings]] = await getPool().query("SELECT * FROM settings_conts WHERE id = 1 LIMIT 1");
    const [methods] = await getPool().query("SELECT * FROM wdmethods ORDER BY id DESC");
    return res.render("admin/Settings/PaymentSettings/show", {
      title: "Payment Settings", settings: settings || {}, cpd: cpd || {},
      paystack: paystack || {}, moreSettings: moreSettings || {}, methods
    });
  } catch (error) { return next(error); }
}

export async function addPaymentMethod(req, res, next) {
  if (!validMethod(req.body)) return back(req, res, "message", "Enter valid payment method details.");
  try {
    const values = methodValues(req.body, req.file ? "photos/" + req.file.filename : null);
    await getPool().query(
      "INSERT INTO wdmethods (name, minimum, maximum, charges_amount, charges_type, duration, methodtype, img_url, bankname, account_name, account_number, swift_code, wallet_address, barcode, network, type, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,NOW(),NOW())",
      values
    );
    return back(req, res, "success", "Payment method added.");
  } catch (error) { return next(error); }
}

export async function editPaymentMethodPage(req, res, next) {
  try {
    const [[method]] = await getPool().query("SELECT * FROM wdmethods WHERE id = ? LIMIT 1", [req.params.id]);
    if (!method) return res.status(404).render("errors/404", { title: "Payment method not found" });
    const [[settings]] = await getPool().query("SELECT currency FROM settings WHERE id = 1 LIMIT 1");
    return res.render("admin/Settings/PaymentSettings/editpaymethod", { title: "Edit Payment Method", method, settings: settings || {} });
  } catch (error) { return next(error); }
}

export async function updatePaymentMethod(req, res, next) {
  if (!validMethod(req.body)) {
    req.session.flash = { message: "Enter valid payment method details." };
    return res.redirect("/admin/dashboard/edit-method/" + encodeURIComponent(req.body.id || ""));
  }
  try {
    const [[current]] = await getPool().query("SELECT id, barcode FROM wdmethods WHERE id = ? LIMIT 1", [req.body.id]);
    if (!current) return res.status(404).send("Payment method not found.");
    const values = methodValues(req.body, req.file ? "photos/" + req.file.filename : current.barcode);
    await getPool().query(
      "UPDATE wdmethods SET name=?, minimum=?, maximum=?, charges_amount=?, charges_type=?, duration=?, methodtype=?, img_url=?, bankname=?, account_name=?, account_number=?, swift_code=?, wallet_address=?, barcode=?, network=?, type=?, status=?, updated_at=NOW() WHERE id=?",
      [...values, current.id]
    );
    req.session.flash = { success: "Payment method updated." };
    return res.redirect("/admin/dashboard/settings/payment-settings");
  } catch (error) { return next(error); }
}

export async function deletePaymentMethod(req, res, next) {
  try {
    const [result] = await getPool().query("DELETE FROM wdmethods WHERE id = ?", [req.params.id]);
    return back(req, res, result.affectedRows ? "success" : "message", result.affectedRows ? "Payment method deleted." : "Payment method not found.");
  } catch (error) { return next(error); }
}

export async function togglePaymentMethod(req, res, next) {
  try {
    const [[method]] = await getPool().query("SELECT status FROM wdmethods WHERE id = ? LIMIT 1", [req.params.id]);
    if (!method) return res.status(404).send("Payment method not found.");
    const status = method.status === "enabled" ? "disabled" : "enabled";
    await getPool().query("UPDATE wdmethods SET status=?, updated_at=NOW() WHERE id=?", [status, req.params.id]);
    return back(req, res, "success", "Payment method " + status + ".");
  } catch (error) { return next(error); }
}

export async function updateCoinPaymentsSettings(req, res, next) {
  try {
    const [[current]] = await getPool().query("SELECT cp_pv_key, cp_ipn_secret FROM cp_transactions WHERE id=1 LIMIT 1");
    await getPool().query(
      "UPDATE cp_transactions SET cp_p_key=?, cp_pv_key=?, cp_m_id=?, cp_ipn_secret=?, cp_debug_email=?, updated_at=NOW() WHERE id=1",
      [req.body.cp_p_key, req.body.cp_pv_key || current?.cp_pv_key || "", req.body.cp_m_id, req.body.cp_ipn_secret || current?.cp_ipn_secret || "", req.body.cp_debug_email]
    );
    return back(req, res, "success", "CoinPayments settings saved.");
  } catch (error) { return next(error); }
}
