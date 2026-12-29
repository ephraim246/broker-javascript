import { getPool } from "../database/pool.js";

export async function findPlanFeatureById(id, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM plan_features WHERE id = ? LIMIT 1", [id]);
 return rows[0] || null;
}
export async function listPlanFeature(connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM plan_features ORDER BY id DESC");
 return rows;
}
export async function listPlanFeatures(planId, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM plan_features WHERE plan_id = ? ORDER BY sort_order ASC, id ASC", [planId]);
 return rows;
}
