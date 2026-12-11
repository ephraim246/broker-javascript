import { getPool } from "../database/pool.js";

export async function findCpTransactionById(id, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM cp_transactions WHERE id = ? LIMIT 1", [id]);
 return rows[0] || null;
}
export async function listCpTransaction(connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM cp_transactions ORDER BY id DESC");
 return rows;
}

