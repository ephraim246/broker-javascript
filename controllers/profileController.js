import bcrypt from "bcryptjs";
import { getPool } from "../database/pool.js";
import { createEmailVerificationUrl, emailVerificationEnabled } from "../services/emailVerification.js";
import { sendVerificationEmail } from "../services/mailer.js";

export function isValidProfileEmail(email) {
  return typeof email === "string" && email.length <= 255 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function isValidFortifyPassword(password) {
  return typeof password === "string" &&
    password.length >= 8 &&
    /[a-z]/.test(password) &&
    /[A-Z]/.test(password) &&
    /[0-9]/.test(password);
}

export async function updateProfile(req, res, next) {
  try {
    const name = String(req.body.name || "").trim();
    const username = String(req.body.username || "").trim();
    const email = String(req.body.email || "").trim().toLowerCase();
    const { dob, phone, country } = req.body;
    if (!name || name.length > 255 || !/^[A-Za-z0-9_.-]{3,30}$/.test(username) || !isValidProfileEmail(email)) {
      req.session.flash = { message: "Enter your name and a valid email address (maximum 255 characters)." };
      return res.redirect("/dashboard/account-settings");
    }

    const [[existing]] = await getPool().query(
      "SELECT email, username FROM users WHERE id = ? LIMIT 1",
      [req.user.id]
    );
    if (!existing) return res.redirect("/login");

    if (String(existing.username || "").toLowerCase() !== username.toLowerCase()) {
      const [duplicateUsernames] = await getPool().query(
        "SELECT id FROM users WHERE LOWER(username) = LOWER(?) AND id <> ? LIMIT 1",
        [username, req.user.id]
      );

      if (duplicateUsernames.length) {
        req.session.flash = { message: "That username is already in use." };
        return res.redirect("/dashboard/account-settings");
      }
    }

    const emailChanged = String(existing.email || "").toLowerCase() !== email;
    if (emailChanged) {
      const [duplicates] = await getPool().query(
        "SELECT id FROM users WHERE LOWER(email) = LOWER(?) AND id <> ? LIMIT 1",
        [email, req.user.id]
      );
      if (duplicates.length) {
        req.session.flash = { message: "That email address is already in use." };
        return res.redirect("/dashboard/account-settings");
      }
      await getPool().query(
        "UPDATE users SET name = ?, username = ?, email = ?, email_verified_at = NULL, dob = ?, phone = ?, country = ?, updated_at = NOW() WHERE id = ?",
        [name, username, email, dob || null, phone || null, country || null, req.user.id]
      );

      const [[settings]] = await getPool().query("SELECT * FROM settings WHERE id = 1 LIMIT 1");
      if (emailVerificationEnabled(settings)) {
        try {
          const verificationUrl = createEmailVerificationUrl({ id: req.user.id, email });
          await sendVerificationEmail({ id: req.user.id, name, email }, settings?.site_name || "Broker", verificationUrl);
          req.session.flash = { success: "Your email address was changed. Verify the new address using the link we just sent." };
        } catch (mailError) {
          console.error("Profile email verification failed:", mailError.message);
          req.session.flash = { message: "Your email address was changed, but the verification email could not be sent. Check mail settings and resend the link." };
        }
        return res.redirect("/verify-email");
      }
    } else {
      await getPool().query(
        "UPDATE users SET name = ?, username = ?, dob = ?, phone = ?, country = ?, updated_at = NOW() WHERE id = ?",
        [name, username, dob || null, phone || null, country || null, req.user.id]
      );
    }

    if (req.is("application/x-www-form-urlencoded") && !req.xhr) {
      req.session.flash = { success: "Personal information updated successfully." };
      return res.redirect("/dashboard/account-settings");
    }
    return res.json({ status: 200, success: "Profile information updated successfully." });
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

export async function addUsername(req,res,next){try{const username=String(req.body.username||"").trim();if(!/^[A-Za-z0-9_.-]{3,30}$/.test(username))return res.status(400).json({success:false,message:"Username must be 3â€“30 characters and use letters, numbers, dots, underscores or hyphens."});const [existing]=await getPool().query("SELECT id FROM users WHERE username=? AND id<>? LIMIT 1",[username,req.user.id]);if(existing.length)return res.status(409).json({success:false,message:"That username is already in use."});await getPool().query("UPDATE users SET username=?,updated_at=NOW() WHERE id=?",[username,req.user.id]);return res.redirect("/dashboard")}catch(e){next(e)}}

