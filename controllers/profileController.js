import bcrypt from "bcryptjs";
import { getPool } from "../database/pool.js";

export async function updateProfile(req, res, next) {
  try {
    const { name, dob, phone, country } = req.body;
    await getPool().query(
      "UPDATE users SET name = ?, dob = ?, phone = ?, country = ? WHERE id = ?",
      [name || null, dob || null, phone || null, country || null, req.user.id]
    );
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
    return res.json({ status: 200, success: "Withdrawal Info updated Sucessfully" });
  } catch (error) { next(error); }
}

export async function updatePassword(req, res, next) {
  try {
    const { current_password, password, password_confirmation } = req.body;
    if (!current_password || !password || password.length < 6 || password !== password_confirmation) {
      req.session.flash = { message: "Enter your current password and a matching new password of at least 6 characters." };
      return res.redirect("back");
    }
    const [rows] = await getPool().query("SELECT password FROM users WHERE id = ? LIMIT 1", [req.user.id]);
    const matches = rows[0] && await bcrypt.compare(current_password, rows[0].password);
    if (!matches) {
      req.session.flash = { message: "Current password does not match!" };
      return res.redirect("back");
    }
    const hash = await bcrypt.hash(password, 12);
    await getPool().query("UPDATE users SET password = ? WHERE id = ?", [hash, req.user.id]);
    req.session.flash = { success: "Password updated successfully" };
    return res.redirect("back");
  } catch (error) { next(error); }
}

export async function updateEmailPreferences(req, res, next) {
  try {
    const { otpsend, roiemail, invplanemail } = req.body;
    await getPool().query(
      "UPDATE users SET sendotpemail=?, sendroiemail=?, sendinvplanemail=? WHERE id=?",
      [otpsend || null, roiemail || null, invplanemail || null, req.user.id]
    );
    return res.json({ status: 200, success: "Email Preference updated" });
  } catch (error) { next(error); }
}
