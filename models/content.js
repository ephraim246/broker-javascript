import { getPool } from "../database/pool.js";

export async function findContentById(id, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM contents WHERE id = ? LIMIT 1", [id]);
 return rows[0] || null;
}

export async function listContents(connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM contents ORDER BY id DESC");
 return rows;
}
