import { getPool } from "../database/pool.js";
import { encryptMt4Password } from "../services/credentialEncryption.js";
import { sendMt4SubscriptionEmail } from "../services/mailer.js";

function flash(req, type, message) { req.session.flash = { [type]: message }; }

export async function saveTradingAccount(req, res, next) {
  const duration = String(req.body.duration || "");
  const required = ["userid", "pswrd", "acntype", "currency", "leverage", "server"];
  if (required.some(function (key) { return !String(req.body[key] || "").trim(); })) {
    flash(req, "message", "Complete all MT4 account details.");
    return res.redirect("/dashboard/subtrade");
  }
  if (!["Monthly", "Quaterly", "Yearly"].includes(duration)) {
    flash(req, "message", "Choose a valid subscription duration.");
    return res.redirect("/dashboard/subtrade");
  }
  if (!["Demo", "Real"].includes(String(req.body.acntype || ""))) {
    flash(req, "message", "Choose Demo or Real as the account type.");
    return res.redirect("/dashboard/subtrade");
  }
  let encryptedPassword;
  try { encryptedPassword = encryptMt4Password(req.body.pswrd); }
  catch (error) {
    flash(req, "message", error.message || "MT4 credential encryption is not configured.");
    return res.redirect("/dashboard/subtrade");
  }
  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    const [[user]] = await connection.query("SELECT id, name, email, account_bal FROM users WHERE id = ? FOR UPDATE", [req.user.id]);
    const [[settings]] = await connection.query("SELECT monthlyfee, quarterlyfee, yearlyfee, contact_email, site_name FROM settings WHERE id = 1 LIMIT 1 FOR UPDATE");
    if (!user || !settings) throw new Error("User or subscription pricing settings not found.");
    const amount = Number(duration === "Monthly" ? settings.monthlyfee : duration === "Quaterly" ? settings.quarterlyfee : settings.yearlyfee);
    if (!Number.isFinite(amount) || amount < 0) throw new Error("The selected subscription fee is not configured correctly.");
    if (Number(user.account_bal || 0) < amount) {
      await connection.rollback();
      flash(req, "message", "Your account balance is insufficient for this subscription. Please make a deposit.");
      return res.redirect("/dashboard/subtrade");
    }
    await connection.query("UPDATE users SET account_bal = account_bal - ?, updated_at = NOW() WHERE id = ?", [amount, user.id]);
    await connection.query(
      "INSERT INTO mt4_details (client_id, mt4_id, mt4_password, account_type, account_name, currency, leverage, server, duration, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', NOW(), NOW())",
      [user.id, String(req.body.userid).trim(), encryptedPassword, String(req.body.acntype), String(req.body.name || "").trim().slice(0, 255) || null, String(req.body.currency).trim().slice(0, 20), String(req.body.leverage).trim().slice(0, 30), String(req.body.server).trim().slice(0, 255), duration]
    );
    await connection.query("INSERT INTO tp__transactions (user, plan, amount, type, created_at, updated_at) VALUES (?, 'Subscribed MT4 Trading', ?, 'MT4 Trading', NOW(), NOW())", [user.id, amount]);
    await connection.commit();
    if (settings.contact_email) {
      try {
        await sendMt4SubscriptionEmail({
          to: settings.contact_email,
          subject: "MT4 account details submitted",
          message: (user.name || "A customer") + " submitted MT4 account " + String(req.body.userid).trim() + " for review. Please sign in to the admin dashboard to process it."
        });
      } catch (mailError) { console.error("MT4 submission notification failed:", mailError.message); }
    }
    flash(req, "success", "MT4 details submitted. The configured subscription fee was charged. Please wait for validation.");
    return res.redirect("/dashboard/subtrade");
  } catch (error) {
    try { await connection.rollback(); } catch {}
    next(error);
  } finally { connection.release(); }
}

export async function deleteTradingAccount(req, res, next) {
  try {
    const [result] = await getPool().query("DELETE FROM mt4_details WHERE id = ? AND client_id = ? AND status <> 'Processing'", [req.params.id, req.user.id]);
    flash(req, result.affectedRows ? "success" : "message", result.affectedRows ? "MT4 details deleted." : "Trading account not found.");
    return res.redirect("/dashboard/subtrade");
  } catch (error) { next(error); }
}

export async function renewTradingAccount(req, res, next) {
  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    const [[account]] = await connection.query("SELECT * FROM mt4_details WHERE id = ? AND client_id = ? FOR UPDATE", [req.params.id, req.user.id]);
    const [[user]] = await connection.query("SELECT id, name, email, account_bal FROM users WHERE id = ? FOR UPDATE", [req.user.id]);
    const [[settings]] = await connection.query("SELECT monthlyfee, quarterlyfee, yearlyfee, contact_email, site_name FROM settings WHERE id = 1 LIMIT 1");
    if (!account || !user || !settings) throw new Error("Trading account or subscription settings not found.");
    if (!["Active", "Expired"].includes(String(account.status))) throw new Error("Only active or expired MT4 subscriptions can be renewed.");
    const months = account.duration === "Monthly" ? 1 : account.duration === "Quaterly" ? 4 : account.duration === "Yearly" ? 12 : 0;
    const amount = Number(account.duration === "Monthly" ? settings.monthlyfee : account.duration === "Quaterly" ? settings.quarterlyfee : account.duration === "Yearly" ? settings.yearlyfee : NaN);
    if (!months || !Number.isFinite(amount) || amount < 0) throw new Error("Unsupported subscription duration.");
    if (Number(user.account_bal || 0) < amount) {
      await connection.rollback();
      flash(req, "message", "Your account balance is insufficient to renew your subscription. Please make a deposit.");
      return res.redirect("/dashboard/subtrade");
    }
    const previousEnd = account.end_date && new Date(account.end_date) > new Date() ? new Date(account.end_date) : new Date();
    const originalDay = previousEnd.getDate();
    previousEnd.setDate(1);
    previousEnd.setMonth(previousEnd.getMonth() + months);
    const lastDay = new Date(previousEnd.getFullYear(), previousEnd.getMonth() + 1, 0).getDate();
    previousEnd.setDate(Math.min(originalDay, lastDay));
    const reminder = new Date(previousEnd);
    reminder.setDate(reminder.getDate() - 10);
    await connection.query("UPDATE users SET account_bal = account_bal - ?, updated_at = NOW() WHERE id = ?", [amount, user.id]);
    await connection.query("UPDATE mt4_details SET start_date = NOW(), end_date = ?, reminded_at = ?, status = 'Active', updated_at = NOW() WHERE id = ?", [previousEnd, reminder, account.id]);
    await connection.query("INSERT INTO tp__transactions (user, plan, amount, type, created_at, updated_at) VALUES (?, ?, ?, 'MT4 Trading Renewal', NOW(), NOW())", [user.id, "Renewed MT4 " + account.mt4_id, amount]);
    await connection.commit();
    try {
      await sendMt4SubscriptionEmail({
        to: user.email,
        subject: "Your MT4 subscription has been renewed",
        message: "Your MT4 subscription for account " + account.mt4_id + " has been renewed successfully."
      });
      if (settings.contact_email) {
        await sendMt4SubscriptionEmail({
          to: settings.contact_email,
          subject: "MT4 subscription renewed",
          message: "The MT4 subscription for account " + account.mt4_id + " belonging to " + (user.name || "a customer") + " has been renewed."
        });
      }
    } catch (mailError) { console.error("MT4 renewal notification failed:", mailError.message); }
    flash(req, "success", "Your trading subscription has been renewed.");
    return res.redirect("/dashboard/subtrade");
  } catch (error) {
    try { await connection.rollback(); } catch {}
    next(error);
  } finally { connection.release(); }
}
