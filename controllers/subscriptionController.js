import { getPool } from "../database/pool.js";

function flash(req, type, message) { req.session.flash = { [type]: message }; }

export async function saveTradingAccount(req, res, next) {
  const amount = Math.max(0, Number(req.body.amount || 0));
  if (!Number.isFinite(amount)) {
    flash(req, "message", "Enter a valid subscription amount.");
    return res.redirect("/dashboard/subtrade");
  }
  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    const [[user]] = await connection.query("SELECT id, account_bal FROM users WHERE id = ? FOR UPDATE", [req.user.id]);
    if (!user || Number(user.account_bal || 0) < amount) {
      await connection.rollback();
      flash(req, "message", "Sorry, your account balance is insufficient for this request.");
      return res.redirect("/dashboard/subtrade");
    }
    const required = ["userid", "pswrd", "acntype", "currency", "leverage", "server", "duration"];
    if (required.some(key => !String(req.body[key] || "").trim())) {
      await connection.rollback();
      flash(req, "message", "Complete all MT4 account details.");
      return res.redirect("/dashboard/subtrade");
    }
    if (amount > 0) await connection.query("UPDATE users SET account_bal = account_bal - ?, updated_at = NOW() WHERE id = ?", [amount, user.id]);
    await connection.query(
      "INSERT INTO mt4_details (client_id, mt4_id, mt4_password, account_type, currency, leverage, server, duration, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Pending', NOW(), NOW())",
      [user.id, String(req.body.userid), String(req.body.pswrd), String(req.body.acntype), String(req.body.currency), String(req.body.leverage), String(req.body.server), String(req.body.duration)]
    );
    await connection.query("INSERT INTO tp__transactions (user, plan, amount, type, created_at, updated_at) VALUES (?, 'Subscribed MT4 Trading', ?, 'MT4 Trading', NOW(), NOW())", [user.id, amount]);
    await connection.commit();
    flash(req, "success", "MT4 details submitted. Please wait for validation.");
    return res.redirect("/dashboard/subtrade");
  } catch (error) {
    try { await connection.rollback(); } catch {}
    next(error);
  } finally { connection.release(); }
}

export async function deleteTradingAccount(req, res, next) {
  try {
    const [result] = await getPool().query("DELETE FROM mt4_details WHERE id = ? AND client_id = ?", [req.params.id, req.user.id]);
    flash(req, result.affectedRows ? "success" : "message", result.affectedRows ? "MT4 details deleted." : "Trading account not found.");
    return res.redirect("/dashboard/subtrade");
  } catch (error) { next(error); }
}

export async function renewTradingAccount(req, res, next) {
  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    const [[account]] = await connection.query("SELECT * FROM mt4_details WHERE id = ? AND client_id = ? FOR UPDATE", [req.params.id, req.user.id]);
    const [[user]] = await connection.query("SELECT id, account_bal FROM users WHERE id = ? FOR UPDATE", [req.user.id]);
    const [[settings]] = await connection.query("SELECT monthlyfee, quarterlyfee, yearlyfee FROM settings WHERE id = 1 LIMIT 1");
    if (!account || !user || !settings) throw new Error("Trading account or subscription settings not found.");
    const months = account.duration === "Monthly" ? 1 : account.duration === "Quaterly" ? 4 : account.duration === "Yearly" ? 12 : 0;
    const amount = Number(account.duration === "Monthly" ? settings.monthlyfee : account.duration === "Quaterly" ? settings.quarterlyfee : account.duration === "Yearly" ? settings.yearlyfee : 0);
    if (!months || !Number.isFinite(amount) || amount < 0) throw new Error("Unsupported subscription duration.");
    if (Number(user.account_bal || 0) < amount) {
      await connection.rollback();
      flash(req, "message", "Your account balance is insufficient to renew your subscription. Please make a deposit.");
      return res.redirect("/dashboard/subtrade");
    }
    const previousEnd = account.end_date && new Date(account.end_date) > new Date() ? new Date(account.end_date) : new Date();
    previousEnd.setMonth(previousEnd.getMonth() + months);
    const reminder = new Date(previousEnd);
    reminder.setDate(reminder.getDate() - 10);
    await connection.query("UPDATE users SET account_bal = account_bal - ?, updated_at = NOW() WHERE id = ?", [amount, user.id]);
    await connection.query("UPDATE mt4_details SET start_date = NOW(), end_date = ?, reminded_at = ?, status = 'Active', updated_at = NOW() WHERE id = ?", [previousEnd, reminder, account.id]);
    await connection.query("INSERT INTO tp__transactions (user, plan, amount, type, created_at, updated_at) VALUES (?, ?, ?, 'MT4 Trading Renewal', NOW(), NOW())", [user.id, "Renewed MT4 " + account.mt4_id, amount]);
    await connection.commit();
    flash(req, "success", "Your trading subscription has been renewed.");
    return res.redirect("/dashboard/subtrade");
  } catch (error) {
    try { await connection.rollback(); } catch {}
    next(error);
  } finally { connection.release(); }
}
