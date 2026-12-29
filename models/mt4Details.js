import { getPool } from "../database/pool.js";

export async function findMt4DetailsById(id, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM mt4_details WHERE id = ? LIMIT 1", [id]);
 return rows[0] || null;
}

export async function listMt4Detailss(connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM mt4_details ORDER BY id DESC");
 return rows;
}
