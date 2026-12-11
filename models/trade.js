import { getPool } from "../database/pool.js";

export async function findTradeById(id, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM trades WHERE id = ? LIMIT 1", [id]);
 return rows[0] || null;
}
export async function listTrade(connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM trades ORDER BY id DESC");
 return rows;
}
export async function listUserTrades(userId, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM trades WHERE user_id = ? ORDER BY id DESC", [userId]);
 return rows;
}
export async function listOpenTrades(userId, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM trades WHERE user_id = ? AND status = 'open' ORDER BY id DESC", [userId]);
 return rows;
}
