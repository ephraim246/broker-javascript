import { getPool } from "../database/pool.js";

export async function findMemPlanById(id, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM mem_plans WHERE id = ? LIMIT 1", [id]);
 return rows[0] || null;
}
export async function listMemPlan(connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM mem_plans ORDER BY id DESC");
 return rows;
}

