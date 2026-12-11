import { getPool } from "../database/pool.js";
function flash(req, type, message) { req.session.flash = { [type]: message }; }
function back(req, res, type, message) { flash(req, type, message); return res.redirect("back"); }

export async function fetchUsers(req, res, next) {
  try {
    const [users] = await getPool().query("SELECT id, name, email, username, country, phone, status, account_bal, created_at FROM users ORDER BY id DESC");
    return res.json({ message: "Success", data: users, code: 200 });
  } catch (error) { next(error); }
}
export async function loginActivity(req, res, next) {
  try {
    const [[user]] = await getPool().query("SELECT id, name FROM users WHERE id = ?", [req.params.id]);
    if (!user) return res.status(404).render("errors/404", { title: "User not found" });
    const [activities] = await getPool().query("SELECT * FROM activities WHERE user = ? ORDER BY id DESC", [user.id]);
    return res.render("admin/Users/loginactivity", { title: user.name + " login activities", user, activities });
  } catch (error) { next(error); }
}
export async function clearActivity(req, res, next) {
  try {
    const [result] = await getPool().query("DELETE FROM activities WHERE user = ?", [req.params.id]);
    return back(req, res, result.affectedRows ? "success" : "message", result.affectedRows ? "Activity cleared successfully." : "No activity to clear.");
  } catch (error) { next(error); }
}
export async function addReferral(req, res, next) {
  const userId = Number(req.body.user_id), refId = Number(req.body.ref_id);
  if (!userId || !refId || userId === refId) return back(req, res, "error", "Choose two different valid users.");
  try {
    const connection = await getPool().getConnection();
    try {
      await connection.beginTransaction();
      const [[owner]] = await connection.query("SELECT id, name FROM users WHERE id = ? FOR UPDATE", [userId]);
      const [[referred]] = await connection.query("SELECT id, name FROM users WHERE id = ? FOR UPDATE", [refId]);
      if (!owner || !referred) throw new Error("User not found.");
      await connection.query("UPDATE users SET ref_by = ?, updated_at = NOW() WHERE id = ?", [owner.id, referred.id]);
      await connection.commit();
      return back(req, res, "success", referred.name + " is now referred by " + owner.name + ".");
    } catch (error) { try { await connection.rollback(); } catch {} throw error; }
    finally { connection.release(); }
  } catch (error) { next(error); }
}
export async function updateUser(req, res, next) {
  const fields = ["name", "email", "country", "username", "phone", "ref_link", "currency", "s_currency"];
  const updates = fields.filter(field => req.body[field] !== undefined);
  if (!req.body.user_id || !updates.length) return back(req, res, "error", "No user details were provided.");
  try {
    const values = updates.map(field => req.body[field]);
    const assignments = updates.map(field => "`" + field + "` = ?");
    values.push(req.body.user_id);
    const [result] = await getPool().query("UPDATE users SET " + assignments.join(", ") + ", updated_at = NOW() WHERE id = ?", values);
    return back(req, res, result.affectedRows ? "success" : "message", result.affectedRows ? "User details updated successfully." : "User not found or no changes made.");
  } catch (error) { next(error); }
}
const allowedFlags = {
  status: ["active", "blocked"], mem_plan_status: ["on", "off"], upgrade_fee_lock: ["on", "off"],
  withdrawal_fee_lock: ["on", "off"], commision_fee_lock: ["on", "off"], tradetype: ["Profit", "Loss"],
  signal_status: ["on", "off"], plan_status: ["on", "off"]
};
export async function setUserFlag(req, res, next) {
  const { field, value } = req.params;
  if (!allowedFlags[field] || !allowedFlags[field].includes(value)) return res.status(400).send("Invalid user setting.");
  try {
    const [result] = await getPool().query("UPDATE users SET `" + field + "` = ?, updated_at = NOW() WHERE id = ?", [value, req.params.id]);
    return back(req, res, result.affectedRows ? "success" : "message", result.affectedRows ? "User setting updated." : "User not found.");
  } catch (error) { next(error); }
}
export async function verifyUserEmail(req, res, next) {
  try {
    const [result] = await getPool().query("UPDATE users SET email_verified_at = NOW(), updated_at = NOW() WHERE id = ?", [req.params.id]);
    return back(req, res, result.affectedRows ? "success" : "message", result.affectedRows ? "User email verified." : "User not found.");
  } catch (error) { next(error); }
}
export async function clearUserAccount(req, res, next) {
  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    const [[user]] = await connection.query("SELECT id FROM users WHERE id = ? FOR UPDATE", [req.params.id]);
    if (!user) throw new Error("User not found.");
    await connection.query("DELETE FROM deposits WHERE user = ?", [user.id]);
    await connection.query("DELETE FROM withdrawals WHERE user = ?", [user.id]);
    await connection.query("UPDATE users SET account_bal = 0, roi = 0, bonus = 0, ref_bonus = 0, updated_at = NOW() WHERE id = ?", [user.id]);
    await connection.commit();
    return back(req, res, "success", "User balances and deposit/withdrawal records cleared.");
  } catch (error) { try { await connection.rollback(); } catch {} next(error); }
  finally { connection.release(); }
}

export async function setRelatedStatus(req, res, next) {
  const config = {
    plan: { table: "user_plans", column: "active", values: ["yes", "no", "expired", "cancelled"] },
    loan: { table: "loans", column: "active", values: ["yes", "no", "active", "inactive"] },
    signal: { table: "user_signals", column: "status", values: ["ongoing", "completed", "cancelled", "yes", "no"] }
  };
  const item = config[req.params.kind], value = String(req.params.status);
  if (!item || !item.values.includes(value)) return res.status(400).send("Invalid status.");
  try {
    const [result] = await getPool().query("UPDATE `" + item.table + "` SET `" + item.column + "` = ?, updated_at = NOW() WHERE id = ?", [value, req.params.id]);
    return back(req, res, result.affectedRows ? "success" : "message", result.affectedRows ? "Record status updated." : "Record not found.");
  } catch (error) { next(error); }
}
