import { getPool } from "../database/pool.js";

export async function findTestimonyById(id, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM testimonies WHERE id = ? LIMIT 1", [id]);
 return rows[0] || null;
}
export async function listTestimony(connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM testimonies ORDER BY id DESC");
 return rows;
}

