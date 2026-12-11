import { getPool } from "../database/pool.js";

export async function findTaskById(id, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM tasks WHERE id = ? LIMIT 1", [id]);
 return rows[0] || null;
}
export async function listTasks(connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM tasks ORDER BY id DESC");
 return rows;
}
export async function listTasksAssignedToAdmin(adminId, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM tasks WHERE designation = ? ORDER BY id DESC", [adminId]);
 return rows;
}
