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
    const [[unreadRow]] = await getPool().query(
      "SELECT COUNT(*) AS unread_count FROM notifications WHERE admin_id = ? AND is_read = 0",
      [admin.id]
    );
    const [adminNotifications] = await getPool().query(
      "SELECT id, title, message, type, is_read, created_at FROM notifications WHERE admin_id = ? ORDER BY created_at DESC LIMIT 5",
      [admin.id]
    );
    req.admin = admin;
    res.locals.adminNotifications = adminNotifications;
    res.locals.adminUnreadCount = Number(unreadRow?.unread_count || 0);
    res.locals.admin = admin;
    next();
  } catch (error) { next(error); }
}
