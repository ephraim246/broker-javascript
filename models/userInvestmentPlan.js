import { getPool } from "../database/pool.js";

export async function findUserInvestmentPlanById(id, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM user_investment_plans WHERE id = ? LIMIT 1", [id]);
 return rows[0] || null;
}
export async function listUserInvestmentPlan(connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM user_investment_plans ORDER BY id DESC");
 return rows;
}

