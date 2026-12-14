import bcrypt from "bcryptjs";
import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import { sendAdminPasswordResetCodeEmail } from "../services/mailer.js";
import { getPool } from "../database/pool.js";

export async function showAdminLogin(req, res, next) {
  try {
    const [rows] = await getPool().query("SELECT * FROM settings WHERE id = 1 LIMIT 1");
    res.render("auth/adminlogin", { title: "Admin Login", settings: rows[0] || {} });
  } catch (error) { next(error); }
}

export async function adminLogin(req, res, next) {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");
    if (!email || !password) {
      req.session.flash = { message: "Enter your email and password." };
      return res.redirect("/adminlogin/remedy");
    }
    const [rows] = await getPool().query("SELECT * FROM admins WHERE email = ? AND status = 'active' LIMIT 1", [email]);
    const admin = rows[0];
    if (!admin || !(await bcrypt.compare(password, admin.password))) {
      req.session.flash = { message: "The provided credentials do not match our records." };
      return res.redirect("/adminlogin/remedy");
    }
    if (admin.enable_2fa === "enabled") {
      const { randomInt } = await import("node:crypto");
      const code = String(randomInt(10000, 100000));
      await getPool().query("UPDATE admins SET token_2fa=?,pass_2fa='false' WHERE id=?",[code,admin.id]);
      const [settingsRows] = await getPool().query("SELECT site_name FROM settings WHERE id=1 LIMIT 1");
      if(!process.env.SMTP_HOST||!process.env.SMTP_USER||!process.env.SMTP_PASS){
        req.session.flash={message:"Two-factor email is not configured. Contact the administrator."};
        return res.redirect("/adminlogin/remedy");
      }
      const nodemailer=(await import("nodemailer")).default;
      const mailer=nodemailer.createTransport({host:process.env.SMTP_HOST,port:Number(process.env.SMTP_PORT||587),secure:String(process.env.SMTP_SECURE||"false")==="true",auth:{user:process.env.SMTP_USER,pass:process.env.SMTP_PASS}});
      await mailer.sendMail({from:process.env.SMTP_FROM||process.env.SMTP_USER,to:admin.email,subject:"Admin Two Factor Code",text:"Your "+(settingsRows[0]?.site_name||"admin")+" verification code is "+code+". Do not share this code."});
      req.session.regenerate(error=>{
        if(error)return next(error);
        req.session.pendingAdminId=admin.id;
        req.session.pendingAdminAt=Date.now();
        req.session.twoFactorAttempts=0;
        res.redirect("/admin/two-factor");
      });
      return;
    }
    req.session.adminId = admin.id;
    req.session.regenerate(error => {
      if (error) return next(error);
      req.session.adminId = admin.id;
      res.redirect("/admin/dashboard");
    });
  } catch (error) { next(error); }
}

export function adminLogout(req, res, next) {
  req.session.destroy(error => {
    if (error) return next(error);
    res.clearCookie("connect.sid");
    res.redirect("/adminlogin/remedy");
  });
}

export async function showAdminTwoFactor(req,res,next){
  try{
    if(!req.session?.pendingAdminId)return res.redirect("/adminlogin/remedy");
    const [rows]=await getPool().query("SELECT id FROM settings WHERE id=1 LIMIT 1");
    return res.render("auth/two_factor",{title:"Admin Two-Factor Authentication",settings:rows[0]||{}});
  }catch(error){next(error)}
}

export async function verifyAdminTwoFactor(req,res,next){
  try{
    const adminId=req.session?.pendingAdminId;
    const code=String(req.body.twofa||"").trim();
    if(!adminId)return res.redirect("/adminlogin/remedy");
    if(!req.session.pendingAdminAt || Date.now()-req.session.pendingAdminAt>10*60*1000){
      req.session.pendingAdminId=null;
      req.session.pendingAdminAt=null;
      req.session.flash={message:"Your verification code expired. Please sign in again."};
      return res.redirect("/adminlogin/remedy");
    }
    req.session.twoFactorAttempts=(req.session.twoFactorAttempts||0)+1;
    if(req.session.twoFactorAttempts>5){
      req.session.pendingAdminId=null;
      req.session.flash={message:"Too many incorrect attempts. Please sign in again."};
      return res.redirect("/adminlogin/remedy");
    }
    if(!/^\d{5}$/.test(code)){
      req.session.flash={message:"Enter the verification code."};
      return res.redirect("/admin/two-factor");
    }
    const [rows]=await getPool().query("SELECT id,email,token_2fa,enable_2fa FROM admins WHERE id=? AND status='active' LIMIT 1",[adminId]);
    const admin=rows[0];
    if(!admin||admin.enable_2fa!=="enabled"||String(admin.token_2fa||"")!==code){
      req.session.flash={message:"Incorrect verification code."};
      return res.redirect("/admin/two-factor");
    }
    const minutes=Math.max(5,Number(process.env.ADMIN_SESSION_MINUTES||120));
    await getPool().query("UPDATE admins SET token_2fa_expiry=DATE_ADD(NOW(),INTERVAL ? MINUTE),pass_2fa='true' WHERE id=?",[minutes,admin.id]);
    req.session.regenerate(error=>{
      if(error)return next(error);
      req.session.adminId=admin.id;
      req.session.pendingAdminId=null;
      req.session.pendingAdminAt=null;
      req.session.twoFactorAttempts=0;
      res.redirect("/admin/dashboard");
    });
  }catch(error){next(error)}
}


const adminResetRequestAttempts = new Map();
const adminResetVerifyAttempts = new Map();

function adminResetKey(email) {
  return "admin:" + String(email || "").trim().toLowerCase();
}

function hashAdminResetCode(code) {
  return createHash("sha256").update(String(code)).digest("hex");
}

export async function showAdminForgotPassword(req, res, next) {
  try {
    const [rows] = await getPool().query("SELECT * FROM settings WHERE id = 1 LIMIT 1");
    return res.render("auth/admin-forgot-password", {
      title: "Admin Password Recovery",
      settings: rows[0] || {}
    });
  } catch (error) { next(error); }
}

export async function requestAdminPasswordReset(req, res, next) {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)) {
      req.session.flash = { message: "Enter a valid admin email address." };
      return res.redirect("/admin/forgot-password");
    }

    const ip = String(req.ip || "unknown");
    const attemptKey = ip + ":" + email;
    const now = Date.now();
    const previous = adminResetRequestAttempts.get(attemptKey) || { startedAt: now, count: 0 };
    if (now - previous.startedAt > 15 * 60 * 1000) {
      previous.startedAt = now;
      previous.count = 0;
    }
    if (previous.count >= 3) {
      req.session.flash = { message: "Too many recovery requests. Please wait 15 minutes before trying again." };
      return res.redirect("/admin/forgot-password");
    }
    previous.count += 1;
    adminResetRequestAttempts.set(attemptKey, previous);

    const [[admin]] = await getPool().query(
      "SELECT id, firstName, lastName, email FROM admins WHERE LOWER(email) = LOWER(?) AND status = 'active' LIMIT 1",
      [email]
    );

    if (admin) {
      const code = String(randomInt(100000, 1000000));
      const tokenHash = hashAdminResetCode(code);
      const resetEmail = adminResetKey(admin.email);
      await getPool().query("DELETE FROM password_resets WHERE email = ?", [resetEmail]);
      await getPool().query(
        "INSERT INTO password_resets (email, token, created_at) VALUES (?, ?, NOW())",
        [resetEmail, tokenHash]
      );
      const [[settings]] = await getPool().query("SELECT site_name FROM settings WHERE id = 1 LIMIT 1");
      try {
        await sendAdminPasswordResetCodeEmail(admin, settings?.site_name || "Broker", code);
      } catch (mailError) {
        await getPool().query("DELETE FROM password_resets WHERE email = ?", [resetEmail]);
        throw mailError;
      }
    }

    req.session.flash = { success: "If an active admin account matches that address, a recovery code will be sent shortly." };
    return res.redirect("/admin/forgot-password");
  } catch (error) { next(error); }
}

export async function showAdminResetPassword(req, res, next) {
  try {
    const email = String(req.params.email || "").trim().toLowerCase();
    const resetEmail = adminResetKey(email);
    const [[reset]] = await getPool().query(
      "SELECT email FROM password_resets WHERE email = ? AND created_at >= DATE_SUB(NOW(), INTERVAL 15 MINUTE) LIMIT 1",
      [resetEmail]
    );
    if (!reset) {
      req.session.flash = { message: "The recovery code is invalid or has expired. Request a new code." };
      return res.redirect("/admin/forgot-password");
    }
    const [[settings]] = await getPool().query("SELECT * FROM settings WHERE id = 1 LIMIT 1");
    return res.render("auth/admin-reset-password", {
      title: "Reset Admin Password",
      settings: settings || {},
      email
    });
  } catch (error) { next(error); }
}

export async function resetAdminPassword(req, res, next) {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    const code = String(req.body.token || "").trim();
    const password = String(req.body.password || "");
    const confirmation = String(req.body.password_confirmation || "");
    if (password.length < 8 || password !== confirmation) {
      req.session.flash = { message: "Passwords must match and contain at least 8 characters." };
      return res.redirect("/admin/reset-password/" + encodeURIComponent(email));
    }
    if (!/^\\d{6}$/.test(code)) {
      req.session.flash = { message: "Enter the six-digit recovery code from your email." };
      return res.redirect("/admin/reset-password/" + encodeURIComponent(email));
    }

    const attemptKey = String(req.ip || "unknown") + ":" + email;
    const attempts = adminResetVerifyAttempts.get(attemptKey) || { startedAt: Date.now(), count: 0 };
    if (Date.now() - attempts.startedAt > 15 * 60 * 1000) {
      attempts.startedAt = Date.now();
      attempts.count = 0;
    }
    if (attempts.count >= 5) {
      req.session.flash = { message: "Too many incorrect recovery codes. Request a new code." };
      return res.redirect("/admin/forgot-password");
    }

    const resetEmail = adminResetKey(email);
    const expectedHash = hashAdminResetCode(code);
    const connection = await getPool().getConnection();
    try {
      await connection.beginTransaction();
      const [resetRows] = await connection.query(
        "SELECT token FROM password_resets WHERE email = ? AND created_at >= DATE_SUB(NOW(), INTERVAL 15 MINUTE) LIMIT 1 FOR UPDATE",
        [resetEmail]
      );
      const storedHash = String(resetRows[0]?.token || "");
      const expected = Buffer.from(storedHash, "hex");
      const actual = Buffer.from(expectedHash, "hex");
      if (!resetRows[0] || expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
        await connection.rollback();
        attempts.count += 1;
        adminResetVerifyAttempts.set(attemptKey, attempts);
        req.session.flash = { message: "The recovery code is incorrect or has expired." };
        return res.redirect("/admin/reset-password/" + encodeURIComponent(email));
      }

      const [adminRows] = await connection.query(
        "SELECT id FROM admins WHERE LOWER(email) = LOWER(?) AND status = 'active' LIMIT 1 FOR UPDATE",
        [email]
      );
      if (!adminRows[0]) {
        await connection.rollback();
        req.session.flash = { message: "This admin account is no longer available." };
        return res.redirect("/admin/forgot-password");
      }
      const passwordHash = await bcrypt.hash(password, 12);
      await connection.query(
        "UPDATE admins SET password = ? WHERE id = ?",
        [passwordHash, adminRows[0].id]
      );
      await connection.query("DELETE FROM password_resets WHERE email = ?", [resetEmail]);
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }

    adminResetVerifyAttempts.delete(attemptKey);
    adminResetRequestAttempts.delete(String(req.ip || "unknown") + ":" + email);
    req.session.flash = { success: "Admin password reset successfully. Sign in with your new password." };
    return res.redirect("/adminlogin/remedy");
  } catch (error) { next(error); }
}
