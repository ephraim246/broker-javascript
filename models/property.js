import { getPool } from "../database/pool.js";

export async function findPropertyById(id, connection = getPool()) {
  const [rows] = await connection.query("SELECT * FROM properties WHERE id = ? LIMIT 1", [id]);
  return rows[0] || null;
}

export async function listProperties(connection = getPool()) {
  const [rows] = await connection.query("SELECT * FROM properties ORDER BY id DESC");
  return rows;
}
