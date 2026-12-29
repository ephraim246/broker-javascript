import { getPool } from "../database/pool.js";

export async function findCryptoRecordById(id, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM crypto_records WHERE id = ? LIMIT 1", [id]);
 return rows[0] || null;
}

export async function listCryptoRecords(connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM crypto_records ORDER BY id DESC");
 return rows;
}
