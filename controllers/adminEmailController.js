import bcrypt from "bcryptjs";
import { getPool } from "../database/pool.js";
import { loginAttemptKey, loginThrottleStatus, recordFailedLogin, clearLoginAttempts } from "../services/loginRateLimiter.js";

const profilePath = "/admin/dashboard/adminprofile";
function redirect(req, res, type, message) {
  req.session.flash = { [type]: message };
  return res.redirect(303, profilePath);
}

export async function updateOwnAdminEmail(req, res, next) {
  const id = req.session?.adminId;
  const admin = req.admin;
  if (!id || !admin || String(admin.id) !== String(id)) {
    return res.redirect(303, "/adminlogin/remedy");
  }
  const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
  const password = req.body?.current_password;
  // The password recovery table stores admin: plus the email in a 191-character column.
  if (email.length > 185 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return redirect(req, res, "message", "Enter a valid email address (maximum 185 characters).");
  }
  if (typeof password !== "string" || !password || password.length > 1024) {
    return redirect(req, res, "message", "Enter your current admin password.");
  }
  const key = loginAttemptKey("admin-email-change:" + id, "");
  if (!loginThrottleStatus(key).allowed) {
    return redirect(req, res, "message", "Too many incorrect passwords. Wait one minute and try again.");
  }
  try {
    if (!(await bcrypt.compare(password, admin.password))) {
      recordFailedLogin(key);
      return redirect(req, res, "message", "Incorrect current password.");
    }
    clearLoginAttempts(key);
    const oldEmail = String(admin.email || "").trim().toLowerCase();
    if (email === oldEmail) return redirect(req, res, "message", "This is already your admin email.");

    const connection = await getPool().getConnection();
    try {
      await connection.beginTransaction();
      await connection.query("DELETE FROM password_resets WHERE email IN (?, ?)", ["admin:" + oldEmail, "admin:" + email]);
      const [result] = await connection.query(
        "UPDATE admins SET email=?,email_verified_at=NULL,password_token=NULL,token_2fa=NULL,updated_at=NOW() WHERE id=? AND email=? AND password=? AND status='active'",
        [email, id, admin.email, admin.password]
      );
      if (result.affectedRows !== 1) {
        await connection.rollback();
        return redirect(req, res, "message", "Your account changed while saving. Reload the page and try again.");
      }
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      if (error.code === "ER_DUP_ENTRY") {
        return redirect(req, res, "message", "That email is already in use by another admin.");
      }
      throw error;
    } finally {
      connection.release();
    }
    return redirect(req, res, "success", "Admin email updated. Use your new email for future sign-ins. Your password is unchanged.");
  } catch (error) {
    return next(error);
  }
}
