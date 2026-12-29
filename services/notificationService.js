import { getPool } from "../database/pool.js";

export async function notifyUserAndAdmins({
  userId, userTitle, userMessage, adminTitle, adminMessage,
  type = "info", sourceId = null, sourceType = null
}) {
  const pool = getPool();
  const [userResult] = await pool.query(
    "INSERT INTO notifications (user_id, admin_id, title, message, type, is_read, source_id, source_type, created_at, updated_at) VALUES (?, NULL, ?, ?, ?, 0, ?, ?, NOW(), NOW())",
    [userId, userTitle, userMessage, type, sourceId, sourceType]
  );
  const [admins] = await pool.query("SELECT id FROM admins");
  for (const admin of admins) {
    await pool.query(
      "INSERT INTO notifications (user_id, admin_id, title, message, type, is_read, source_id, source_type, created_at, updated_at) VALUES (NULL, ?, ?, ?, ?, 0, ?, ?, NOW(), NOW())",
      [admin.id, adminTitle, adminMessage, type, sourceId, sourceType]
    );
  }
  return { userNotificationId: userResult.insertId, adminCount: admins.length };
}

export async function notifyDepositReceived({ userId, userName, userEmail, amount, currency, depositId }) {
  return notifyUserAndAdmins({
    userId,
    userTitle: "Deposit Received",
    userMessage: "Your deposit of " + (currency || "") + amount + " has been received and is pending approval.",
    adminTitle: "New Deposit",
    adminMessage: "User " + (userName || "Unknown") + " (" + (userEmail || "no email") + ") has made a deposit of " + (currency || "") + amount + ".",
    type: "deposit",
    sourceId: depositId || null,
    sourceType: "App\\Models\\Deposit"
  });
}

export async function notifyPlanPurchase({ userId, userName, userEmail, planName, amount, currency, planId, status }) {
  const active = String(status || "").toLowerCase() === "active";
  return notifyUserAndAdmins({
    userId,
    userTitle: active ? "Investment Plan Activated" : "Investment Plan Request",
    userMessage: active
      ? "Your investment in " + planName + " for " + (currency || "") + amount + " has been activated."
      : "Your request for the " + planName + " plan (" + (currency || "") + amount + ") is awaiting payment completion.",
    adminTitle: "New Investment Plan Purchase",
    adminMessage: "User " + (userName || "Unknown") + " (" + (userEmail || "no email") + ") has requested the " + planName + " plan for " + (currency || "") + amount + ".",
    type: "plan_purchase",
    sourceId: planId || null,
    sourceType: "App\\Models\\Investment"
  });
}
