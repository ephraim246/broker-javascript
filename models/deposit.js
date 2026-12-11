import { getPool } from "../database/pool.js";

export async function findDepositById(id, connection = getPool()) {
  const [rows] = await connection.query("SELECT * FROM deposits WHERE id = ? LIMIT 1", [id]);
  return rows[0] || null;
}

export async function listDepositsForUser(userId, connection = getPool()) {
  const [rows] = await connection.query("SELECT * FROM deposits WHERE user = ? ORDER BY id DESC", [userId]);
  return rows;
}

export async function listAllDeposits(connection = getPool()) {
  const [rows] = await connection.query("SELECT * FROM deposits ORDER BY id DESC");
  return rows;
}
