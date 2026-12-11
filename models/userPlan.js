import { getPool } from "../database/pool.js";

export async function findUserPlanById(id, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM user_plans WHERE id = ? LIMIT 1", [id]);
 return rows[0] || null;
}
export async function listUserPlan(connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM user_plans ORDER BY id DESC");
 return rows;
}
export function calculateUserPlanProgress(plan, now = new Date()) {
 const start = plan.activated_at ? new Date(plan.activated_at) : null;
 const end = plan.expires_at ? new Date(plan.expires_at) : null;
 if (!start || !end || end <= start) return { remaining_days: 0, progress_percentage: 0, matured: Boolean(end && now >= end) };
 const total = (end - start) / 86400000;
 const elapsed = Math.max(0, (now - start) / 86400000);
 return {
  remaining_days: plan.status === "active" ? Math.max(0, Math.ceil((end - now) / 86400000)) : 0,
  progress_percentage: Number(Math.min(100, (elapsed / total) * 100).toFixed(2)),
  matured: now >= end
 };
}
