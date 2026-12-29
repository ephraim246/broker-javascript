import { getPool } from "../database/pool.js";
export async function getContent(refKey, property, connection = getPool()) {
  const [rows] = await connection.query("SELECT * FROM contents WHERE ref_key = ? LIMIT 1", [refKey]);
  return rows[0]?.[property] ?? null;
}
export async function getImage(refKey, property, connection = getPool()) {
  const [rows] = await connection.query("SELECT * FROM images WHERE ref_key = ? LIMIT 1", [refKey]);
  return rows[0]?.[property] ?? null;
}
