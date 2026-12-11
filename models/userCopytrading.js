import { getPool } from "../database/pool.js";

export async function findUserCopytradingById(id, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM user_copytradings WHERE id = ? LIMIT 1", [id]);
 return rows[0] || null;
}
export async function listUserCopytrading(connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM user_copytradings ORDER BY id DESC");
 return rows;
}
export function calculateCopyTradingMetrics(copy) {
 const total = Number(copy.total_trades || 0);
 const wins = Number(copy.winning_trades || 0);
 const price = Number(copy.price || 0);
 return {
  win_rate: total > 0 ? Number(((wins / total) * 100).toFixed(2)) : 0,
  total_roi: price > 0 ? Number(((Number(copy.total_profit || 0) / price) * 100).toFixed(2)) : 0
 };
}
export async function listActiveUserCopytrading(userId, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM user_copytradings WHERE user = ? AND active = 'yes' ORDER BY id DESC", [userId]);
 return rows;
}
