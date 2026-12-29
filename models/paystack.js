import { getPool } from "../database/pool.js";

export async function findPaystackById(id, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM paystacks WHERE id = ? LIMIT 1", [id]);
 return rows[0] || null;
}

export async function listPaystacks(connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM paystacks ORDER BY id DESC");
 return rows;
}
