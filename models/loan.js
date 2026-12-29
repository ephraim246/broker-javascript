import { getPool } from "../database/pool.js";

export async function findLoanById(id, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM loans WHERE id = ? LIMIT 1", [id]);
 return rows[0] || null;
}
export async function listLoan(connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM loans ORDER BY id DESC");
 return rows;
}
export async function listUserLoans(userId, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM loans WHERE user = ? ORDER BY id DESC", [userId]);
 return rows;
}
