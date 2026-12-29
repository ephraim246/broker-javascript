import { getPool } from "../database/pool.js";

export async function findCopytradingById(id, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM copytradings WHERE id = ? LIMIT 1", [id]);
 return rows[0] || null;
}

export async function listCopytradings(connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM copytradings ORDER BY id DESC");
 return rows;
}

export async function listActiveCopiers(traderId, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM user_copytradings WHERE cptrading = ? AND active = 'yes'", [traderId]);
 return rows;
}
export function getCopytraderMetrics(trader) {
 return { success_rate: trader.win_rate ?? 80, formatted_profit_rate: `${Number(trader.equity || 0).toFixed(1)}%` };
}
