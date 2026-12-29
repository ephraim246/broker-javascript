import { getPool } from "../database/pool.js";

export async function findKycForUser(userId, connection = getPool()) {
  const [rows] = await connection.query("SELECT * FROM kycs WHERE user_id = ? LIMIT 1", [userId]);
  return rows[0] || null;
}

export async function listKycApplications(connection = getPool()) {
  const [rows] = await connection.query("SELECT * FROM kycs ORDER BY id DESC");
  return rows;
}
