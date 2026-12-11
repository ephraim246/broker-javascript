import { getPool } from "../database/pool.js";

export async function findBncTransactionById(id, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM bnc_transactions WHERE id = ? LIMIT 1", [id]);
 return rows[0] || null;
}
export async function listBncTransaction(connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM bnc_transactions ORDER BY id DESC");
 return rows;
}

