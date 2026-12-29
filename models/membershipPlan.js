import { getPool } from "../database/pool.js";
function parse(value) { if (typeof value !== "string") return value; try { return JSON.parse(value); } catch { return value; } }
export async function findMembershipPlan(id, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM mem_plans WHERE id = ? LIMIT 1", [id]);
 return rows[0] ? { ...rows[0], benefits: parse(rows[0].benefits) } : null;
}
export async function listMembershipPlans(connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM mem_plans ORDER BY id DESC");
 return rows.map(row => ({ ...row, benefits: parse(row.benefits) }));
}