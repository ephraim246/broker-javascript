import { getPool } from "../database/pool.js";

export async function findWithdrawalMethodById(id, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM wdmethods WHERE id = ? LIMIT 1", [id]);
 return rows[0] || null;
}

export async function listWithdrawalMethods(connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM wdmethods ORDER BY id DESC");
 return rows;
}
