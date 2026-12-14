import { getPool } from "../database/pool.js";

export async function notifyDepositReceived({ userId, userName, userEmail, amount, currency, depositId }) {
  const pool = getPool();
  const userMessage = "Your deposit of " + (currency || "") + amount + " has been received and is pending approval.";
  const adminMessage = "User " + (userName || "Unknown") + " (" + (userEmail || "no email") + ") has made a deposit of " + (currency || "") + amount + ".";

  const [userResult] = await pool.query(
    "INSERT INTO notifications (user_id, admin_id, title, message, type, is_read, created_at, updated_at) VALUES (?, NULL, 'Deposit Received', ?, 'deposit', 0, NOW(), NOW())",
    [userId, userMessage]
  );
  const [admins] = await pool.query("SELECT id FROM admins");
  for (const admin of admins) {
    await pool.query(
      "INSERT INTO notifications (user_id, admin_id, title, message, type, is_read, created_at, updated_at) VALUES (NULL, ?, 'New Deposit', ?, 'deposit', 0, NOW(), NOW())",
      [admin.id, adminMessage]
    );
  }
  return { userNotificationId: userResult.insertId, adminCount: admins.length, depositId };
}
