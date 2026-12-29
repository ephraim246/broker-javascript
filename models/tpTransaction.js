import { getPool } from "../database/pool.js";

export async function findTpTransactionById(id, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM tp_transactions WHERE id = ? LIMIT 1", [id]);
 return rows[0] || null;
}
export async function listTpTransaction(connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM tp_transactions ORDER BY id DESC");
 return rows;
}

