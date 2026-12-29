import { getPool } from "../database/pool.js";

export async function cleanupOldNotifications(options) {
  const days = Math.max(1, Math.min(3650, Number(options && options.days) || 30));
  const readOnly = Boolean(options && options.readOnly);
  const pool = getPool();
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const [result] = await pool.query(
    "DELETE FROM notifications WHERE created_at < ?" + (readOnly ? " AND is_read = 1" : ""),
    [cutoff]
  );
  return { deleted: result.affectedRows, days, readOnly };
}
