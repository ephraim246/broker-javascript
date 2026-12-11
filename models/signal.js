import { getPool } from "../database/pool.js";

export async function findSignalById(id, connection = getPool()) {
  const [rows] = await connection.query("SELECT * FROM signals WHERE id = ? LIMIT 1", [id]);
  return rows[0] || null;
}

export async function listSignals(connection = getPool()) {
  const [rows] = await connection.query("SELECT * FROM signals ORDER BY id DESC");
  return rows;
}
