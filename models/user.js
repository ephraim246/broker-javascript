import { getPool } from "../database/pool.js";

/**
 * JavaScript repository equivalent of the Laravel App\\Models\\User model.
 * Passwords and two-factor secrets must never be included in public responses.
 */
const PUBLIC_FIELDS = [
  "id", "name", "l_name", "username", "email", "phone", "country",
  "status", "currency", "notify", "email_verified_at", "account_bal",
  "roi", "bonus", "ref_bonus", "created_at", "updated_at"
];

export function toPublicUser(user) {
  if (!user) return null;
  const safeUser = {};
  for (const field of PUBLIC_FIELDS) {
    if (Object.hasOwn(user, field)) safeUser[field] = user[field];
  }
  return safeUser;
}

export async function findUserById(id, connection = getPool()) {
  const [rows] = await connection.query(
    "SELECT * FROM users WHERE id = ? LIMIT 1",
    [id]
  );
  return rows[0] || null;
}

export async function findUserByEmail(email, connection = getPool()) {
  const normalizedEmail = String(email || "").trim().toLowerCase();
  if (!normalizedEmail) return null;

  const [rows] = await connection.query(
    "SELECT * FROM users WHERE email = ? LIMIT 1",
    [normalizedEmail]
  );
  return rows[0] || null;
}

export async function searchUsers(search = "", connection = getPool()) {
  const term = String(search || "").trim();
  if (!term) {
    const [rows] = await connection.query(
      "SELECT * FROM users ORDER BY id DESC"
    );
    return rows;
  }

  const pattern = `%${term}%`;
  const [rows] = await connection.query(
    "SELECT * FROM users WHERE CAST(id AS CHAR) LIKE ? OR name LIKE ? OR username LIKE ? OR email LIKE ? ORDER BY id DESC",
    [pattern, pattern, pattern, pattern]
  );
  return rows;
}

export async function getUserDeposits(userId, connection = getPool()) {
  const [rows] = await connection.query(
    "SELECT * FROM deposits WHERE user = ? ORDER BY id DESC",
    [userId]
  );
  return rows;
}

export async function getUserWithdrawals(userId, connection = getPool()) {
  const [rows] = await connection.query(
    "SELECT * FROM withdrawals WHERE user = ? ORDER BY id DESC",
    [userId]
  );
  return rows;
}

export async function getUserPlans(userId, connection = getPool()) {
  const [rows] = await connection.query(
    "SELECT * FROM user_plans WHERE user = ? ORDER BY id DESC",
    [userId]
  );
  return rows;
}

export async function getUserInvestments(userId, connection = getPool()) {
  const [rows] = await connection.query(
    "SELECT * FROM investments WHERE user = ? ORDER BY id DESC",
    [userId]
  );
  return rows;
}
