import { getPool } from "../database/pool.js";

export async function findInvestmentById(id, connection = getPool()) {
  const [rows] = await connection.query("SELECT * FROM investments WHERE id = ? LIMIT 1", [id]);
  return rows[0] || null;
}

export async function listInvestmentsForUser(userId, connection = getPool()) {
  const [rows] = await connection.query("SELECT * FROM investments WHERE user = ? ORDER BY id DESC", [userId]);
  return rows;
}

export async function listAllInvestments(connection = getPool()) {
  const [rows] = await connection.query("SELECT * FROM investments ORDER BY id DESC");
  return rows;
}
