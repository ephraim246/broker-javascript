import { calculateLegacyPlanPurchaseBalance } from "../services/investmentAccounting.js";
import { getPool } from "../database/pool.js";
import { notifyUserAndAdmins, notifyPlanPurchase } from "../services/notificationService.js";
import { sendUserNotificationEmail } from "../services/mailer.js";

function flash(req, key, value) { req.session.flash = { [key]: value }; }
function expirationDate(value) {
  const match = String(value || "").trim().match(/^(\d+)\s+(minutes?|hours?|days?|weeks?|months?)$/i);
  if (!match) return null;
  const n = Number(match[1]);
  const unit = match[2].toLowerCase();
  const date = new Date();
  if (unit.startsWith("minute")) date.setMinutes(date.getMinutes() + n);
  else if (unit.startsWith("hour")) date.setHours(date.getHours() + n);
  else if (unit.startsWith("day")) date.setDate(date.getDate() + n);
  else if (unit.startsWith("week")) date.setDate(date.getDate() + n * 7);
  else if (unit.startsWith("month")) date.setMonth(date.getMonth() + n);
  return date;
}

export async function joinTrade(req, res, next) {
  const amount = Number(req.body.amount);
  const leverage = Number(req.body.leverage);
  const asset = String(req.body.asset || "").trim();
  const symbol = String(req.body.symbol || "").trim();
  const type = String(req.body.order_type || "");
  const duration = String(req.body.expire || "");
  const expiry = expirationDate(duration);
  if (!Number.isFinite(amount) || amount < 1 || !asset || !["Buy", "Sell"].includes(type) || !Number.isFinite(leverage) || leverage < 1 || leverage > 100 || !expiry) {
    flash(req, "message", "Enter valid trade details and a supported expiration period.");
    return res.redirect("back");
  }
  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    const [[user]] = await connection.query("SELECT * FROM users WHERE id = ? FOR UPDATE", [req.user.id]);
    if (!user) throw new Error("User not found.");
    if (Number(user.account_bal || 0) < amount) {
      await connection.rollback();
      flash(req, "message", "Your account balance is insufficient. Please make a deposit.");
      return res.redirect("/dashboard/deposits");
    }
    const now = new Date();
    const [created] = await connection.query(
      "INSERT INTO user_plans (plan, user, amount, active, assets, symbol, leverage, inv_duration, type, expire_date, activated_at, last_growth, created_at, updated_at) VALUES (1, ?, ?, 'yes', ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())",
      [user.id, amount, asset, symbol || null, leverage, duration, type, expiry, now, now]
    );
    await connection.query("UPDATE users SET account_bal = account_bal - ?, trade = 1, user_plan = ?, entered_at = NOW(), updated_at = NOW() WHERE id = ?", [amount, created.insertId, user.id]);
    await connection.query("INSERT INTO tp__transactions (user, plan, amount, type, leverage, user_plan_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, NOW(), NOW())", [user.id, asset, amount, type, leverage, created.insertId]);
    await connection.commit();
    try {
      const [[settings]] = await getPool().query("SELECT currency,contact_email FROM settings WHERE id=1 LIMIT 1");
      await notifyUserAndAdmins({
        userId: user.id,
        userTitle: "Trade Initiated",
        userMessage: "Your trade of " + (settings?.currency || "") + amount + " in " + asset + " has been initiated successfully.",
        adminTitle: "New Trade Activity",
        adminMessage: "User " + user.name + " (" + user.email + ") has initiated a trade of " + (settings?.currency || "") + amount + " in " + asset + " with " + leverage + "x leverage. Order type: " + type,
        type: "trade",
        sourceId: created.insertId,
        sourceType: "App\\Models\\User_plans"
      });
      if (settings?.contact_email) {
        await sendUserNotificationEmail({
          to: settings.contact_email,
          name: "Admin",
          subject: user.name + " just traded " + asset + " asset",
          message: "This is to inform you that " + user.name + " just placed a trade on " + asset + " asset for " + (settings.currency || "") + amount + " with " + leverage + "x leverage. Order type: " + type
        });
      }
    } catch (notificationError) {
      console.error("Trade notification failed:", notificationError.message);
    }
    flash(req, "success", "Your " + asset + " trade has been opened.");
    return res.redirect("back");
  } catch (error) {
    try { await connection.rollback(); } catch {}
    next(error);
  } finally { connection.release(); }
}

export async function joinInvestmentPlan(req, res, next) {
  const planId = Number(req.body.id);
  const requestedAmount = Number(req.body.iamount);
  const duration = String(req.body.duration || "");
  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    const [[user]] = await connection.query("SELECT * FROM users WHERE id = ? FOR UPDATE", [req.user.id]);
    const [[plan]] = await connection.query("SELECT * FROM plans WHERE id = ? AND active = 1 LIMIT 1", [planId]);
    if (!user || !plan) {
      await connection.rollback();
      flash(req, "message", "User or investment plan was not found.");
      return res.redirect("back");
    }
    const amount = Number.isFinite(requestedAmount) && requestedAmount > 0 ? requestedAmount : Number(plan.price);
    const expiry = expirationDate(plan.expiration);
    if (!Number.isFinite(amount) || amount < 1 || !expiry || !duration) {
      await connection.rollback();
      flash(req, "message", "The investment amount or plan duration is invalid.");
      return res.redirect("back");
    }
    const gift = Number(plan.gift || 0);
    const balance = Number(user.account_bal || 0);
    if (balance < amount) {
      await connection.rollback();
      flash(req, "message", "Your account balance is insufficient. Please make a deposit.");
      return res.redirect("/dashboard/deposits");
    }
    if (gift > 0) {
      await connection.query("UPDATE users SET bonus = COALESCE(bonus,0) + ? WHERE id = ?", [gift, user.id]);
      await connection.query("INSERT INTO tp__transactions (user, plan, amount, type, created_at, updated_at) VALUES (?, ?, ?, 'Gift Bonus', NOW(), NOW())", [user.id, plan.name, gift]);
    }
    const planStatus = user.user_plan_upgade === plan.name ? "off" : "on";
    const [created] = await connection.query(
      "INSERT INTO investments (plan, user, amount, active, inv_duration, expire_date, activated_at, last_growth, created_at, updated_at) VALUES (?, ?, ?, 'yes', ?, ?, NOW(), NOW(), NOW(), NOW())",
      [plan.id, user.id, amount, duration, expiry]
    );
    const finalBalance = calculateLegacyPlanPurchaseBalance(user.account_bal, gift, amount);
    await connection.query("UPDATE users SET account_bal = ?, plan_status = ?, plan = ?, user_plan = ?, entered_at = NOW(), updated_at = NOW() WHERE id = ?", [finalBalance, planStatus, plan.id, created.insertId, user.id]);
    await connection.query("INSERT INTO tp__transactions (user, plan, amount, type, created_at, updated_at) VALUES (?, ?, ?, 'Plan purchase', NOW(), NOW())", [user.id, plan.name, amount]);
    await connection.commit();
    try {
      const [[settings]] = await getPool().query("SELECT currency,contact_email FROM settings WHERE id=1 LIMIT 1");
      await notifyPlanPurchase({
        userId: user.id,
        userName: user.name,
        userEmail: user.email,
        planName: plan.name,
        amount,
        currency: settings?.currency || "",
        planId: created.insertId,
        status: "active"
      });
      if (settings?.contact_email) {
        await sendUserNotificationEmail({
          to: settings.contact_email,
          name: "Admin",
          subject: user.name + " purchased " + plan.name + " Plan",
          message: "This is to inform you that " + user.name + " just purchased the " + plan.name + " investment plan for " + (settings.currency || "") + amount + "."
        });
      }
    } catch (notificationError) {
      console.error("Investment plan notification failed:", notificationError.message);
    }
    flash(req, "success", "You have successfully purchased " + plan.name + ".");
    return res.redirect("back");
  } catch (error) {
    try { await connection.rollback(); } catch {}
    next(error);
  } finally { connection.release(); }
}

export async function cancelInvestment(req, res, next) {
  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    const [[investment]] = await connection.query("SELECT * FROM investments WHERE id = ? AND user = ? FOR UPDATE", [req.params.id, req.user.id]);
    if (!investment) {
      await connection.rollback();
      flash(req, "message", "Investment plan not found or not owned by your account.");
      return res.redirect("back");
    }
    if (investment.active === "cancelled") {
      await connection.rollback();
      flash(req, "message", "This investment plan is already cancelled.");
      return res.redirect("back");
    }
    await connection.query("UPDATE investments SET active = 'cancelled', updated_at = NOW() WHERE id = ?", [investment.id]);
    await connection.query("UPDATE users SET account_bal = COALESCE(account_bal,0) + ?, updated_at = NOW() WHERE id = ?", [Number(investment.amount || 0), req.user.id]);
    const [[plan]] = await connection.query("SELECT name FROM plans WHERE id = ? LIMIT 1", [investment.plan]);
    await connection.query("INSERT INTO tp__transactions (user, plan, amount, type, created_at, updated_at) VALUES (?, ?, ?, 'Investment capital for cancelled plan', NOW(), NOW())", [req.user.id, plan?.name || "Investment Plan", investment.amount]);
    await connection.commit();
    flash(req, "success", "Investment plan cancelled and its capital returned to your account.");
    return res.redirect("back");
  } catch (error) {
    try { await connection.rollback(); } catch {}
    next(error);
  } finally { connection.release(); }
}
