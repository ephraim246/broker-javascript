import { getPool } from "../database/pool.js";
export async function requireAdmin(req, res, next) {
  try {
    if (!req.session?.adminId) return res.redirect("/adminlogin/remedy");
    const [rows] = await getPool().query("SELECT * FROM admins WHERE id = ? LIMIT 1", [req.session.adminId]);
    const admin = rows[0];
    if (!admin || admin.status !== "active") {
      req.session.destroy(() => {});
      return res.redirect("/adminlogin/remedy");
    }
    if (admin.enable_2fa === "enabled") {
      const expiry = admin.token_2fa_expiry ? new Date(admin.token_2fa_expiry) : null;
      if (admin.pass_2fa !== "true" || !expiry || Number.isNaN(expiry.getTime()) || expiry <= new Date()) {
        req.session.destroy(() => {});
        return res.redirect("/adminlogin/remedy");
      }
    }
    req.admin = admin;
    res.locals.admin = admin;
    next();
  } catch (error) { next(error); }
}
