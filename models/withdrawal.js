import { getPool } from "../database/pool.js";

export async function findWithdrawalById(id, connection = getPool()) {
  const [rows] = await connection.query("SELECT * FROM withdrawals WHERE id = ? LIMIT 1", [id]);
  return rows[0] || null;
}

export async function listWithdrawalsForUser(userId, connection = getPool()) {
  const [rows] = await connection.query("SELECT * FROM withdrawals WHERE user = ? ORDER BY id DESC", [userId]);
  return rows;
}

export async function listAllWithdrawals(connection = getPool()) {
  const [rows] = await connection.query("SELECT * FROM withdrawals ORDER BY id DESC");
  return rows;
}
