import { getPool } from "../database/pool.js";

export async function findActivityById(id, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM activities WHERE id = ? LIMIT 1", [id]);
 return rows[0] || null;
}
export async function listActivity(connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM activities ORDER BY id DESC");
 return rows;
}
export async function listUserActivity(userId, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM activities WHERE user = ? ORDER BY id DESC", [userId]);
 return rows;
}
