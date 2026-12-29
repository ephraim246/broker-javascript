import { getPool } from "../database/pool.js";
export async function findIpAddressById(id, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM ipaddresses WHERE id = ? LIMIT 1", [id]);
 return rows[0] || null;
}
export async function listIpAddresses(connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM ipaddresses ORDER BY id DESC");
 return rows;
}