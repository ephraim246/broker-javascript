import { getPool } from "../database/pool.js";

export async function findAdminById(id, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM admins WHERE id = ? LIMIT 1", [id]);
 return rows[0] || null;
}

export async function listAdmins(connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM admins ORDER BY id DESC");
 return rows;
}

export async function findAdminByEmail(email, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM admins WHERE email = ? LIMIT 1", [String(email || "").trim().toLowerCase()]);
 return rows[0] || null;
}
