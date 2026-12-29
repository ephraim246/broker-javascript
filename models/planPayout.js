import { getPool } from "../database/pool.js";

export async function findPlanPayoutById(id, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM plan_payouts WHERE id = ? LIMIT 1", [id]);
 return rows[0] || null;
}
export async function listPlanPayout(connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM plan_payouts ORDER BY id DESC");
 return rows;
}
export async function listUserPlanPayouts(userPlanId, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM plan_payouts WHERE user_plan_id = ? ORDER BY id DESC", [userPlanId]);
 return rows;
}
export async function listPendingPlanPayouts(connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM plan_payouts WHERE status = 'pending' ORDER BY id ASC");
 return rows;
}
