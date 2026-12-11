import bcrypt from "bcryptjs";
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
    const [settingsRows] = await getPool().query("SELECT enable_2fa FROM settings WHERE id = 1 LIMIT 1");
    if (admin.enable_2fa === "enabled" || settingsRows[0]?.enable_2fa === "yes") {
      req.session.flash = { message: "Admin two-factor verification must be completed before dashboard access. This verification step is not yet ported." };
      return res.redirect("/adminlogin/remedy");
    }
    req.session.adminId = admin.id;
    req.session.regenerate(error => {
      if (error) return next(error);
      req.session.adminId = admin.id;
      res.redirect("/admin/dashboard");
    });
  } catch (error) { next(error); }
}

export function adminLogout(req, res) {
  req.session.adminId = null;
  req.session.flash = { success: "Admin has been logged out!" };
  res.redirect("/adminlogin/remedy");
}
