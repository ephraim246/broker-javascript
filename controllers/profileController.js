import bcrypt from "bcryptjs";
import { getPool } from "../database/pool.js";

export function isValidFortifyPassword(password) {
  return typeof password === "string" &&
    password.length >= 8 &&
    /[a-z]/.test(password) &&
    /[A-Z]/.test(password) &&
    /[0-9]/.test(password);
}

export async function updateProfile(req, res, next) {
  try {
    const { name, dob, phone, country } = req.body;
    await getPool().query(
      "UPDATE users SET name = ?, dob = ?, phone = ?, country = ? WHERE id = ?",
      [name || null, dob || null, phone || null, country || null, req.user.id]
    );
    if (req.is("application/x-www-form-urlencoded") && !req.xhr) { req.session.flash = { success: "Personal information updated successfully." }; return res.redirect("/dashboard/account-settings"); }
    return res.json({ status: 200, success: "Profile Information Updated Sucessfully!" });
  } catch (error) { next(error); }
}

export async function updateAccount(req, res, next) {
  try {
    const { bank_name, account_name, account_no, swiftcode, btc_address, eth_address, ltc_address, usdt_address } = req.body;
    await getPool().query(
      "UPDATE users SET bank_name=?, account_name=?, account_number=?, swift_code=?, btc_address=?, eth_address=?, ltc_address=?, usdt_address=? WHERE id=?",
      [bank_name || null, account_name || null, account_no || null, swiftcode || null, btc_address || null, eth_address || null, ltc_address || null, usdt_address || null, req.user.id]
    );
    if (req.is("application/x-www-form-urlencoded") && !req.xhr) { req.session.flash = { success: "Withdrawal details updated successfully." }; return res.redirect("/dashboard/account-settings"); }
    return res.json({ status: 200, success: "Withdrawal Info updated Sucessfully" });
  } catch (error) { next(error); }
}

export async function updatePassword(req, res, next) {
  try {
    const { current_password, password, password_confirmation } = req.body;
    if (!current_password || !isValidFortifyPassword(password) || password !== password_confirmation) {
      req.session.flash = { message: "Your new password must be at least 8 characters and include uppercase, lowercase, and a number. Confirm it exactly." };
      return res.redirect("back");
    }
    const [rows] = await getPool().query("SELECT password FROM users WHERE id = ? LIMIT 1", [req.user.id]);
    const matches = rows[0] && await bcrypt.compare(current_password, rows[0].password);
    if (!matches) {
      req.session.flash = { message: "Current password does not match!" };
      return res.redirect("back");
    }
    const hash = await bcrypt.hash(password, 12);
    await getPool().query("UPDATE users SET password = ?, updated_at = NOW() WHERE id = ?", [hash, req.user.id]);
    req.session.flash = { success: "Password updated successfully" };
    return res.redirect("back");
  } catch (error) { next(error); }
}

export async function updateEmailPreferences(req, res, next) {
  try {
    const { otpsend, roiemail, invplanemail } = req.body;
    await getPool().query(
      "UPDATE users SET sendotpemail=?, sendroiemail=?, sendinvplanemail=? WHERE id=?",
      [otpsend || "No", roiemail || "No", invplanemail || "No", req.user.id]
    );
    if (req.is("application/x-www-form-urlencoded") && !req.xhr) {
      req.session.flash = { success: "Email preferences updated successfully." };
      return res.redirect("/dashboard/account-settings");
    }
    return res.json({ status: 200, success: "Email Preference updated" });
  } catch (error) { next(error); }
}

export async function addUsername(req,res,next){try{const username=String(req.body.username||"").trim();if(!/^[A-Za-z0-9_.-]{3,30}$/.test(username))return res.status(400).json({success:false,message:"Username must be 3–30 characters and use letters, numbers, dots, underscores or hyphens."});const [existing]=await getPool().query("SELECT id FROM users WHERE username=? AND id<>? LIMIT 1",[username,req.user.id]);if(existing.length)return res.status(409).json({success:false,message:"That username is already in use."});await getPool().query("UPDATE users SET username=?,updated_at=NOW() WHERE id=?",[username,req.user.id]);return res.redirect("/dashboard")}catch(e){next(e)}}
