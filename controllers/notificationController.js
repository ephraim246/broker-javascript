import { getPool } from "../database/pool.js";

export async function userNotifications(req, res, next) {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const [[countRow]] = await getPool().query(
      "SELECT COUNT(*) AS total FROM notifications WHERE user_id = ?",
      [req.user.id]
    );
    const total = Number(countRow.total || 0);
    const pageCount = Math.max(1, Math.ceil(total / 15));
    const currentPage = Math.min(page, pageCount);
    const [notifications] = await getPool().query(
      "SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 15 OFFSET ?",
      [req.user.id, (currentPage - 1) * 15]
    );
    return res.render("user/notifications/index", {
      title: "Notifications", notifications, page: currentPage, pageCount, total
    });
  } catch (error) { next(error); }
}

export async function showUserNotification(req, res, next) {
  try {
    const [[notification]] = await getPool().query("SELECT * FROM notifications WHERE id = ? AND user_id = ? LIMIT 1", [req.params.id, req.user.id]);
    if (!notification) return res.status(404).render("errors/404", { title: "Notification not found" });
    return res.render("user/notifications/show", { title: "Notification Details", notification });
  } catch (error) { next(error); }
}

export async function markUserNotificationRead(req, res, next) {
  try {
    const [result] = await getPool().query("UPDATE notifications SET is_read = 1, updated_at = NOW() WHERE id = ? AND user_id = ?", [req.body.notification_id, req.user.id]);
    req.session.flash = result.affectedRows ? { success: "Notification marked as read." } : { error: "Notification not found or unauthorized." };
    return res.redirect(req.get("referer") || "/notifications");
  } catch (error) { next(error); }
}

export async function markAllUserNotificationsRead(req, res, next) {
  try {
    const [result] = await getPool().query("UPDATE notifications SET is_read = 1, updated_at = NOW() WHERE user_id = ? AND is_read = 0", [req.user.id]);
    req.session.flash = { success: result.affectedRows + " notifications marked as read." };
    return res.redirect(req.get("referer") || "/notifications");
  } catch (error) { next(error); }
}

export async function deleteUserNotification(req, res, next) {
  try {
    const [result] = await getPool().query("DELETE FROM notifications WHERE id = ? AND user_id = ?", [req.body.notification_id, req.user.id]);
    req.session.flash = result.affectedRows ? { success: "Notification deleted." } : { error: "Notification not found or unauthorized." };
    return res.redirect(req.get("referer") || "/notifications");
  } catch (error) { next(error); }
}

export async function userUnreadCount(req, res, next) {
  try {
    const [[row]] = await getPool().query("SELECT COUNT(*) AS unread_count FROM notifications WHERE user_id = ? AND is_read = 0", [req.user.id]);
    return res.json({ unread_count: row.unread_count });
  } catch (error) { next(error); }
}

export async function adminNotifications(req, res, next) {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const [[countRow]] = await getPool().query(
      "SELECT COUNT(*) AS total FROM notifications WHERE admin_id = ?",
      [req.session.adminId]
    );
    const total = Number(countRow.total || 0);
    const pageCount = Math.max(1, Math.ceil(total / 15));
    const currentPage = Math.min(page, pageCount);
    const [notifications] = await getPool().query(
      "SELECT * FROM notifications WHERE admin_id = ? ORDER BY created_at DESC LIMIT 15 OFFSET ?",
      [req.session.adminId, (currentPage - 1) * 15]
    );
    return res.render("admin/notifications/index", {
      title: "Admin Notifications", notifications, page: currentPage, pageCount, total
    });
  } catch (error) { next(error); }
}

export async function sendAdminNotification(req, res, next) {
  try {
    const userId = Number(req.body.user_id);
    const title = String(req.body.title || "").trim();
    const message = String(req.body.message || "").trim();
    const type = String(req.body.type || "info");
    if (!userId || !title || !message || !["info", "success", "warning", "danger"].includes(type)) {
      req.session.flash = { error: "Enter a valid user, title, message, and notification type." };
      return res.redirect("/admin/notifications/send");
    }
    const [[user]] = await getPool().query("SELECT id FROM users WHERE id = ? LIMIT 1", [userId]);
    if (!user) {
      req.session.flash = { error: "User not found." };
      return res.redirect("/admin/notifications/send");
    }
    await getPool().query("INSERT INTO notifications (user_id, admin_id, title, message, type, is_read, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, NOW(), NOW())", [userId, req.session.adminId, title, message, type]);
    req.session.flash = { success: "Notification sent to the user." };
    return res.redirect("/admin/notifications");
  } catch (error) { next(error); }
}

export async function adminMarkAllRead(req, res, next) {
  try {
    const [result] = await getPool().query("UPDATE notifications SET is_read = 1, updated_at = NOW() WHERE admin_id = ? AND is_read = 0", [req.session.adminId]);
    return res.json({ success: true, count: result.affectedRows });
  } catch (error) { next(error); }
}

export async function adminUnreadCount(req, res, next) {
  try {
    const [[row]] = await getPool().query("SELECT COUNT(*) AS unread_count FROM notifications WHERE admin_id = ? AND is_read = 0", [req.session.adminId]);
    return res.json({ unread_count: row.unread_count });
  } catch (error) { next(error); }
}

export async function markAdminNotificationRead(req, res, next) {
  try {
    const [result] = await getPool().query("UPDATE notifications SET is_read = 1, updated_at = NOW() WHERE id = ? AND admin_id = ?", [req.params.id, req.session.adminId]);
    req.session.flash = result.affectedRows ? { success: "Notification marked as read." } : { error: "Notification not found." };
    return res.redirect("/admin/notifications");
  } catch (error) { next(error); }
}
export async function deleteAdminNotification(req, res, next) {
  try {
    const [result] = await getPool().query("DELETE FROM notifications WHERE id = ? AND admin_id = ?", [req.params.id, req.session.adminId]);
    req.session.flash = result.affectedRows ? { success: "Notification deleted." } : { error: "Notification not found." };
    return res.redirect("/admin/notifications");
  } catch (error) { next(error); }
}


export async function adminShowNotification(req, res, next) {
  try {
    const [[notification]] = await getPool().query(
      "SELECT n.*, u.name AS user_name, u.email AS user_email FROM notifications n LEFT JOIN users u ON u.id = n.user_id WHERE n.id = ? AND n.admin_id = ? LIMIT 1",
      [req.params.id, req.session.adminId]
    );
    if (!notification) return res.status(404).render("errors/404", { title: "Notification not found" });
    return res.render("admin/notifications/show", {
      title: "Admin Notification Details",
      notification
    });
  } catch (error) { next(error); }
}
