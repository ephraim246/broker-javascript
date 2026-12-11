import { getPool } from "../database/pool.js";

export async function findUserSignalById(id, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM user_signals WHERE id = ? LIMIT 1", [id]);
 return rows[0] || null;
}
export async function listUserSignal(connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM user_signals ORDER BY id DESC");
 return rows;
}

