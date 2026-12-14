import { getPool } from "../database/pool.js";
import { notifyPlanPurchase } from "../services/notificationService.js";
import { sendUserNotificationEmail } from "../services/mailer.js";

function flash(req, key, value) { req.session.flash = { [key]: value }; }
function durationDays(plan) {
  const n = Number(plan.duration || 1);
  const unit = String(plan.duration_type || "days").toLowerCase();
  const multiplier = unit === "weeks" ? 7 : unit === "months" ? 30 : unit === "years" ? 365 : 1;
  return Math.max(1, Math.round(n * multiplier));
}
function expectedReturn(plan, amount) {
  const rate = (Number(plan.min_return || 0) + Number(plan.max_return || 0)) / 2;
  return String(plan.return_type || "percentage") === "percentage"
    ? amount + amount * rate / 100
    : amount + Number(plan.price || 0);
}

export async function browseModernPlans(req, res, next) {
  try {
    const categoryId = req.query.category ? Number(req.query.category) : null;
    const [categories] = await getPool().query(
      "SELECT pc.id, pc.name, pc.description, (SELECT COUNT(*) FROM plan_plan_category pivot WHERE pivot.plan_category_id = pc.id) AS plans_count FROM plan_categories pc WHERE pc.active = 1 ORDER BY pc.sort_order, pc.name"
    );
    let sql = "SELECT p.*, (SELECT COUNT(*) FROM plan_features f WHERE f.plan_id=p.id) AS feature_count FROM plans p WHERE p.active=1 AND p.deleted_at IS NULL ORDER BY p.featured DESC, p.sort_order, p.id DESC";
    let plans;
    if (categoryId && Number.isInteger(categoryId)) {
      [plans] = await getPool().query(
        "SELECT DISTINCT p.*, (SELECT COUNT(*) FROM plan_features f WHERE f.plan_id=p.id) AS feature_count FROM plans p INNER JOIN plan_plan_category pc ON pc.plan_id=p.id WHERE p.active=1 AND p.deleted_at IS NULL AND pc.plan_category_id=? ORDER BY p.featured DESC, p.sort_order, p.id DESC",
        [categoryId]
      );
    } else {
      [plans] = await getPool().query(sql);
    }
    return res.render("user/plan/index", { title: "Investment plans", plans, categories, categoryId });
  } catch (error) { return next(error); }
}

export async function showModernPlan(req, res, next) {
  try {
    const [[plan]] = await getPool().query(
      "SELECT * FROM plans WHERE id=? AND active=1 AND deleted_at IS NULL LIMIT 1", [req.params.id]
    );
    if (!plan) return res.status(404).send("Investment plan not found.");
    const [features] = await getPool().query(
      "SELECT feature, included, icon FROM plan_features WHERE plan_id=? ORDER BY sort_order, id", [plan.id]
    );
    const minAmount = Number(plan.min_price);
    const maxAmount = Number(plan.max_price);
    const examples = [minAmount, (minAmount + maxAmount) / 2, maxAmount].map(function (investment) {
      const totalReturn = expectedReturn(plan, investment);
      return { investment, totalReturn, profit: totalReturn - investment };
    });
    return res.render("user/plan/show", { title: plan.name, plan, features, examples });
  } catch (error) { return next(error); }
}

export async function purchaseModernPlan(req, res, next) {
  const planId = Number(req.params.id);
  const amount = Number(req.body.amount);
  const method = String(req.body.payment_method || "");
  if (!Number.isInteger(planId) || !Number.isFinite(amount) || amount <= 0 ||
      !["balance", "bitcoin", "ethereum", "bank_transfer"].includes(method)) {
    flash(req, "error", "Enter a valid investment amount and payment method.");
    return res.redirect("back");
  }
  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    const [[user]] = await connection.query("SELECT id, account_bal FROM users WHERE id=? FOR UPDATE", [req.user.id]);
    const [[plan]] = await connection.query("SELECT * FROM plans WHERE id=? AND active=1 AND deleted_at IS NULL LIMIT 1 FOR UPDATE", [planId]);
    if (!user || !plan) throw new Error("The user or selected plan could not be found.");
    if (amount < Number(plan.min_price) || amount > Number(plan.max_price)) {
      throw new Error("Investment amount must be between " + plan.min_price + " and " + plan.max_price + ".");
    }
    const status = method === "balance" ? "active" : "pending";
    if (method === "balance" && Number(user.account_bal || 0) < amount) {
      throw new Error("Your account balance is insufficient. Please make a deposit.");
    }
    if (!Number.isFinite(Number(plan.duration)) || Number(plan.duration) <= 0 ||
        !["days", "weeks", "months", "years"].includes(String(plan.duration_type || "").toLowerCase())) {
      throw new Error("This investment plan has an invalid duration. Please contact support.");
    }
    const expiry = new Date(Date.now() + durationDays(plan) * 86400000);
    const roi = (Number(plan.min_return || 0) + Number(plan.max_return || 0)) / 2;
    const total = expectedReturn(plan, amount);
    const compoundingEnabled = Boolean(plan.allow_compounding) &&
      ["1", "true", "on"].includes(String(req.body.compounding || "").toLowerCase());
    const compoundingPercentage = compoundingEnabled ? Number(req.body.compounding_percentage) : null;
    if (compoundingEnabled && (!Number.isFinite(compoundingPercentage) || compoundingPercentage < 1 || compoundingPercentage > 100)) {
      throw new Error("Compounding percentage must be between 1 and 100.");
    }
    if (method === "balance") {
      await connection.query("UPDATE users SET account_bal=account_bal-?, updated_at=NOW() WHERE id=?", [amount, user.id]);
    }
    const [created] = await connection.query(
      "INSERT INTO user_plans (user_id, plan_id, invested_amount, current_value, roi_percentage, expected_return, total_profit, status, activated_at, expires_at, compounding_enabled, compounding_percentage, payment_method, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, NOW(), NOW())",
      [user.id, plan.id, amount, amount, roi, total, status, status === "active" ? new Date() : null, status === "active" ? expiry : null, compoundingEnabled ? 1 : 0, compoundingPercentage, method]
    );
    if (method === "balance") {
      await connection.query(
        "INSERT INTO tp__transactions (user, plan, amount, type, created_at, updated_at) VALUES (?, ?, ?, 'Plan purchase', NOW(), NOW())",
        [user.id, plan.name, amount]
      );
    }
    await connection.commit();
    try {
      const [[details]] = await getPool().query(
        "SELECT u.name,u.email,p.name AS plan_name FROM users u JOIN plans p ON p.id=? WHERE u.id=? LIMIT 1",
        [plan.id, user.id]
      );
      const [[settings]] = await getPool().query("SELECT currency,contact_email,site_name FROM settings WHERE id=1 LIMIT 1");
      if (details) {
        await notifyPlanPurchase({
          userId: user.id,
          userName: details.name,
          userEmail: details.email,
          planName: details.plan_name,
          amount,
          currency: settings?.currency || "",
          planId: created.insertId,
          status
        });
        if (settings?.contact_email) {
          await sendUserNotificationEmail({
            to: settings.contact_email,
            name: "Admin",
            subject: details.name + " purchased " + details.plan_name + " Plan",
            message: "This is to inform you that " + details.name + " just purchased the " + details.plan_name + " investment plan for " + (settings.currency || "") + amount + "."
          });
        }
      }
    } catch (notificationError) {
      console.error("Investment plan notification failed:", notificationError.message);
    }
    flash(req, "success", status === "active" ? "Your investment plan is now active." : "Your plan request was created. Complete the payment details.");
    return res.redirect(status === "active" ? "/dashboard/new-plans/mine" : "/dashboard/new-plans/payment/" + created.insertId);
  } catch (error) {
    try { await connection.rollback(); } catch {}
    flash(req, "error", error.message || "Unable to create the investment.");
    return res.redirect("back");
  } finally { connection.release(); }
}

export async function myModernPlans(req, res, next) {
  try {
    const status = String(req.query.status || "all");
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const params = [req.user.id];
    let where = " WHERE up.user_id=?";
    if (["pending", "active", "completed", "cancelled"].includes(status)) {
      where += " AND up.status=?"; params.push(status);
    }
    const [[countRow]] = await getPool().query("SELECT COUNT(*) AS total FROM user_plans up" + where, params);
    const total = Number(countRow.total || 0);
    const pageCount = Math.max(1, Math.ceil(total / 10));
    const currentPage = Math.min(page, pageCount);
    const sql = "SELECT up.*, p.name AS plan_name, p.duration, p.duration_type FROM user_plans up LEFT JOIN plans p ON p.id=up.plan_id" + where + " ORDER BY up.created_at DESC LIMIT 10 OFFSET ?";
    const [plans] = await getPool().query(sql, [...params, (currentPage - 1) * 10]);
    const [[stats]] = await getPool().query(
      "SELECT SUM(status='active') AS active, SUM(status='completed') AS completed, SUM(status='pending') AS pending, COALESCE(SUM(invested_amount),0) AS total_invested, COALESCE(SUM(total_profit),0) AS total_profit FROM user_plans WHERE user_id=?",
      [req.user.id]
    );
    return res.render("user/plan/my-plans", { title: "My investment plans", plans, status, stats, page: currentPage, pageCount, total });
  } catch (error) { return next(error); }
}

export async function modernPlanPayment(req, res, next) {
  try {
    const [[userPlan]] = await getPool().query(
      "SELECT up.*, p.name AS plan_name FROM user_plans up JOIN plans p ON p.id=up.plan_id WHERE up.id=? AND up.user_id=? AND up.status='pending' LIMIT 1",
      [req.params.id, req.user.id]
    );
    if (!userPlan) return res.status(404).send("Pending investment not found.");
    return res.render("user/plan/payment", { title: "Complete investment payment", userPlan });
  } catch (error) { return next(error); }
}

export async function submitModernPlanPayment(req, res, next) {
  const reference = String(req.body.transaction_id || "").trim();
  if (!reference || reference.length > 255) {
    flash(req, "error", "Enter a valid payment reference.");
    return res.redirect("back");
  }
  try {
    const [result] = await getPool().query(
      "UPDATE user_plans SET payment_reference=?, notes=?, updated_at=NOW() WHERE id=? AND user_id=? AND status='pending'",
      [reference, req.file ? "Payment proof uploaded: payment_proofs/" + req.file.filename : null, req.params.id, req.user.id]
    );
    if (!result.affectedRows) return res.status(404).send("Pending investment not found.");
    flash(req, "success", "Payment details submitted. The administrator must verify the payment.");
    return res.redirect("/dashboard/new-plans/mine");
  } catch (error) { return next(error); }
}

export async function cancelModernPlan(req, res, next) {
  try {
    const [result] = await getPool().query(
      "UPDATE user_plans SET status='cancelled', updated_at=NOW() WHERE id=? AND user_id=? AND status='pending'",
      [req.params.id, req.user.id]
    );
    if (!result.affectedRows) {
      flash(req, "error", "Only your pending investment plans can be cancelled.");
    } else flash(req, "success", "Your pending investment was cancelled.");
    return res.redirect("/dashboard/new-plans/mine");
  } catch (error) { return next(error); }
}

export async function toggleModernPlanCompounding(req, res, next) {
  const enabled = req.body.compounding === "1" ? 1 : 0;
  const percentage = enabled ? Number(req.body.compounding_percentage) : null;
  if (enabled && (!Number.isFinite(percentage) || percentage < 1 || percentage > 100)) {
    flash(req, "error", "Compounding percentage must be between 1 and 100.");
    return res.redirect("back");
  }
  try {
    const [result] = await getPool().query(
      "UPDATE user_plans up JOIN plans p ON p.id=up.plan_id SET up.compounding_enabled=?, up.compounding_percentage=?, up.updated_at=NOW() WHERE up.id=? AND up.user_id=? AND up.status='active' AND p.allow_compounding=1",
      [enabled, percentage, req.params.id, req.user.id]
    );
    if (!result.affectedRows) flash(req, "error", "This plan cannot be changed or does not allow compounding.");
    else flash(req, "success", "Compounding settings updated.");
    return res.redirect("back");
  } catch (error) { return next(error); }
}


export async function modernPlanDetails(req, res, next) {
  try {
    const [[userPlan]] = await getPool().query(
      "SELECT up.*, p.name AS plan_name, p.allow_compounding FROM user_plans up JOIN plans p ON p.id=up.plan_id WHERE up.id=? AND up.user_id=? LIMIT 1",
      [req.params.id, req.user.id]
    );
    if (!userPlan) return res.status(404).send("Investment plan not found.");
    const [payouts] = await getPool().query(
      "SELECT amount, roi_percentage, type, status, processed_at, remarks FROM plan_payouts WHERE user_plan_id=? AND user_id=? AND status='processed' ORDER BY processed_at DESC LIMIT 5",
      [userPlan.id, req.user.id]
    );
    return res.render("user/plan/plan-details", { title: userPlan.plan_name, userPlan, payouts });
  } catch (error) { return next(error); }
}


export async function modernPlanContract(req, res, next) {
  try {
    const [[userPlan]] = await getPool().query(
      `SELECT up.*, p.name AS plan_name, p.description AS plan_description,
              p.duration, p.duration_type, p.payout_interval, p.return_type,
              p.min_return, p.max_return, p.profit_calculation,
              u.name AS investor_name, u.email AS investor_email,
              u.address AS investor_address
       FROM user_plans up
       JOIN plans p ON p.id = up.plan_id
       JOIN users u ON u.id = up.user_id
       WHERE up.id = ? AND up.user_id = ? LIMIT 1`,
      [req.params.id, req.user.id]
    );
    if (!userPlan) return res.status(404).send("Investment contract not found.");
    return res.render("user/plan/contract", {
      title: "Investment agreement",
      userPlan,
      contractId: String(userPlan.id).padStart(8, "0")
    });
  } catch (error) { return next(error); }
}
