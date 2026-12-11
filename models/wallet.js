import { getPool } from "../database/pool.js";

export async function findWalletById(id, connection = getPool()) {
 const [rows] = await connection.query("SELECT id, user, wallet_name, status, last_validated, created_at, updated_at FROM wallets WHERE id = ? LIMIT 1", [id]);
 return rows[0] || null;
}

export async function listWallets(connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM wallets ORDER BY id DESC");
 return rows;
}
