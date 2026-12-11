import { getPool } from "../database/pool.js";

export async function findFaqById(id, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM faqs WHERE id = ? LIMIT 1", [id]);
 return rows[0] || null;
}
export async function listFaq(connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM faqs ORDER BY id DESC");
 return rows;
}

