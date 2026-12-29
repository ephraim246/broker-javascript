import { getPool } from "../database/pool.js";

export async function findImageById(id, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM images WHERE id = ? LIMIT 1", [id]);
 return rows[0] || null;
}
export async function listImage(connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM images ORDER BY id DESC");
 return rows;
}

