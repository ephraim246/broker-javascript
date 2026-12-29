import { getPool } from "../database/pool.js";

export async function listUserNotifications(userId, connection = getPool()) {
  const [rows] = await connection.query(
    "SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC",
    [userId]
  );
  return rows;
}

export async function listUnreadUserNotifications(userId, connection = getPool()) {
  const [rows] = await connection.query(
    "SELECT * FROM notifications WHERE user_id = ? AND is_read = 0 ORDER BY created_at DESC",
    [userId]
  );
  return rows;
}

export async function markNotificationRead(notificationId, userId, connection = getPool()) {
  const [result] = await connection.query(
    "UPDATE notifications SET is_read = 1, updated_at = NOW() WHERE id = ? AND user_id = ?",
    [notificationId, userId]
  );
  return result.affectedRows === 1;
}

export async function markAllNotificationsRead(userId, connection = getPool()) {
  const [result] = await connection.query(
    "UPDATE notifications SET is_read = 1, updated_at = NOW() WHERE user_id = ? AND is_read = 0",
    [userId]
  );
  return result.affectedRows;
}
