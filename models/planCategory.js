import { getPool } from "../database/pool.js";

export async function findPlanCategoryById(id, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM plan_categories WHERE id = ? LIMIT 1", [id]);
 return rows[0] || null;
}
export async function listPlanCategory(connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM plan_categories ORDER BY id DESC");
 return rows;
}
export async function listActivePlanCategories(connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM plan_categories WHERE active = 1 OR active IS NULL ORDER BY sort_order ASC, id ASC");
 return rows;
}
