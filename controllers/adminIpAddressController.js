import { isIP } from "node:net";
import { getPool } from "../database/pool.js";

export async function ipAddressPage(req, res, next) {
  try {
    const [[settings]] = await getPool().query("SELECT * FROM settings WHERE id = 1 LIMIT 1");
    return res.render("admin/Settings/Ipaddress/ipaddress", { title: "Blacklist IP Address", settings: settings || {} });
  } catch (error) { return next(error); }
}

export async function getBlacklistedAddresses(req, res, next) {
  try {
    const [rows] = await getPool().query("SELECT id, ipaddress, created_at FROM ipaddresses ORDER BY id DESC");
    return res.json({ status: 200, data: rows, message: "Action successful." });
  } catch (error) { return next(error); }
}

export async function addBlacklistedAddress(req, res, next) {
  try {
    const address = String(req.body.ipaddress || "").trim();
    if (!isIP(address)) return res.status(422).json({ status: 422, message: "Enter a valid IPv4 or IPv6 address." });
    if (address === req.ip) return res.status(422).json({ status: 422, message: "You cannot blacklist the IP address you are currently using." });
    const [[existing]] = await getPool().query("SELECT id FROM ipaddresses WHERE ipaddress = ? LIMIT 1", [address]);
    if (existing) return res.status(409).json({ status: 409, message: "That IP address is already blacklisted." });
    await getPool().query("INSERT INTO ipaddresses (ipaddress, created_at, updated_at) VALUES (?, NOW(), NOW())", [address]);
    return res.json({ status: 200, success: "IP address " + address + " blacklisted." });
  } catch (error) { return next(error); }
}

export async function deleteBlacklistedAddress(req, res, next) {
  try {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ status: 400, message: "Invalid IP address record." });
    const [result] = await getPool().query("DELETE FROM ipaddresses WHERE id = ?", [id]);
    if (!result.affectedRows) return res.status(404).json({ status: 404, message: "IP address record not found." });
    return res.json({ status: 200, success: "IP address removed from the blacklist." });
  } catch (error) { return next(error); }
}
