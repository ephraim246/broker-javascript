import { getPool } from "../database/pool.js";

export async function dashboard(req, res, next) {
  try {
    const pool = getPool();
    const [
      [[totalDeposited]], [[pendingDeposited]], [[totalWithdrawn]], [[pendingWithdrawn]],
      [[userCount]], [[activeUsers]], [[blockedUsers]], [[planCount]], [[unverifiedUsers]],
      [[chartDeposits]], [[chartPendingDeposits]], [[chartWithdrawals]], [[chartPendingWithdrawals]], [[chartTransactions]]
    ] = await Promise.all([
      pool.query("SELECT COALESCE(SUM(amount),0) AS total FROM deposits WHERE status='Processed'"),
      pool.query("SELECT COALESCE(SUM(amount),0) AS total FROM deposits WHERE status='Pending'"),
      pool.query("SELECT COALESCE(SUM(amount),0) AS total FROM withdrawals WHERE status='Processed'"),
      pool.query("SELECT COALESCE(SUM(amount),0) AS total FROM withdrawals WHERE status='Pending'"),
      pool.query("SELECT COUNT(*) AS total FROM users"),
      pool.query("SELECT COUNT(*) AS total FROM users WHERE status='active'"),
      pool.query("SELECT COUNT(*) AS total FROM users WHERE status='blocked'"),
      pool.query("SELECT COUNT(*) AS total FROM plans"),
      pool.query("SELECT COUNT(*) AS total FROM users WHERE account_verify != 'yes'"),
      pool.query("SELECT COALESCE(SUM(amount),0) AS total FROM deposits WHERE status='Processed'"),
      pool.query("SELECT COALESCE(SUM(amount),0) AS total FROM deposits WHERE status='Pending'"),
      pool.query("SELECT COALESCE(SUM(amount),0) AS total FROM withdrawals WHERE status='Processed'"),
      pool.query("SELECT COALESCE(SUM(amount),0) AS total FROM withdrawals WHERE status='Pending'"),
      pool.query("SELECT COALESCE(SUM(amount),0) AS total FROM tp__transactions")
    ]);
    res.render("admin/dashboard", {
      title: "Admin Dashboard",
      total_deposited: [{ count: totalDeposited.total }],
      pending_deposited: [{ count: pendingDeposited.total }],
      total_withdrawn: [{ count: totalWithdrawn.total }],
      pending_withdrawn: [{ count: pendingWithdrawn.total }],
      user_count: userCount.total,
      plans: planCount.total,
      chart_pdepsoit: chartDeposits.total,
      chart_pendepsoit: chartPendingDeposits.total,
      chart_pwithdraw: chartWithdrawals.total,
      chart_pendwithdraw: chartPendingWithdrawals.total,
      chart_trans: chartTransactions.total,
      activeusers: activeUsers.total,
      blockeusers: blockedUsers.total,
      unverifiedusers: unverifiedUsers.total
    });
  } catch (error) { next(error); }
}

export async function plans(req, res, next) {
  try {
    const [mainPlans] = await getPool().query("SELECT * FROM plans WHERE type='Main' ORDER BY created_at ASC");
    const [promoPlans] = await getPool().query("SELECT * FROM plans WHERE type='Promo'");
    res.render("admin/Plans/plans", { title: "System Plans", plans: mainPlans, pplans: promoPlans });
  } catch (error) { next(error); }
}

export async function investments(req, res, next) {
  try {
    const [plans] = await getPool().query(
      "SELECT i.*, p.name AS plan_name, u.name AS user_name, u.currency AS user_currency FROM investments i LEFT JOIN plans p ON p.id = i.plan LEFT JOIN users u ON u.id = i.user WHERE i.active = 'yes' ORDER BY i.id DESC"
    );
    return res.render("admin/Plans/investment", { title: "Active investment plans", plans });
  } catch (error) {
    return next(error);
  }
}

export async function activeInvestments(req, res, next) {
  try {
    const [plans] = await getPool().query(
      "SELECT up.*, p.name AS plan_name, u.name AS user_name, u.currency AS user_currency FROM user_plans up LEFT JOIN plans p ON p.id = up.plan LEFT JOIN users u ON u.id = up.user WHERE up.active='yes' ORDER BY up.id DESC"
    );
    res.render("admin/Plans/activeinv", { title: "Active Trades plans", plans });
  } catch (error) { next(error); }
}

export async function signals(req, res, next) {
  try {
    const [main] = await getPool().query("SELECT * FROM signals WHERE type='Main' ORDER BY created_at ASC");
    const [promo] = await getPool().query("SELECT * FROM signals WHERE type='Promo'");
    res.render("admin/Signals/signals", { title: "System Signals", signals: main, ssignals: promo });
  } catch (error) { next(error); }
}

export async function activeSignals(req, res, next) {
  try {
    const [signals] = await getPool().query(
      "SELECT us.*, s.name AS signal_name, u.name AS user_name, u.currency AS user_currency FROM user_signals us LEFT JOIN signals s ON s.id = us.signals LEFT JOIN users u ON u.id = us.user ORDER BY us.id DESC"
    );
    res.render("admin/Signals/activesingnals", { title: "Active Trading Signals", signals });
  } catch (error) { next(error); }
}
