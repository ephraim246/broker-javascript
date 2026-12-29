import { getPool } from "../database/pool.js";

export async function findCryptoAccountById(id, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM crypto_accounts WHERE id = ? LIMIT 1", [id]);
 return rows[0] || null;
}

export async function listCryptoAccounts(connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM crypto_accounts ORDER BY id DESC");
 return rows;
}
