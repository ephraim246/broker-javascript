import { getPool } from "../database/pool.js";

export async function findThemeById(id, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM themes WHERE id = ? LIMIT 1", [id]);
 return rows[0] || null;
}
export async function listTheme(connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM themes ORDER BY id DESC");
 return rows;
}

