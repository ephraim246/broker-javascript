import { getPool } from "../database/pool.js";

function flash(req, key, value) { req.session.flash = { [key]: value }; }

export async function processWithdrawalPage(req, res, next) {
  try {
    const [[withdrawal]] = await getPool().query(
      "SELECT w.*, u.name AS user_name, u.email AS user_email, u.currency FROM withdrawals w LEFT JOIN users u ON u.id = w.user WHERE w.id = ? LIMIT 1",
      [req.params.id]
    );
    if (!withdrawal) return res.status(404).render("errors/404", { title: "Withdrawal not found" });
    const [[method]] = await getPool().query("SELECT * FROM wdmethods WHERE name = ? LIMIT 1", [withdrawal.payment_mode]);
    return res.render("admin/Withdrawals/pwithrdawal", { title: "Process withdrawal request", withdrawal, method, user: withdrawal });
  } catch (error) { next(error); }
}

export async function decideWithdrawal(req, res, next) {
  const id = Number(req.body.id);
  const action = String(req.body.action || "");
  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    const [[withdrawal]] = await connection.query("SELECT * FROM withdrawals WHERE id = ? FOR UPDATE", [id]);
    if (!withdrawal) {
      await connection.rollback();
      flash(req, "message", "Withdrawal request not found.");
      return res.redirect("/admin/dashboard/mwithdrawals");
    }
    if (!["Pending", "pending"].includes(String(withdrawal.status))) {
      await connection.rollback();
      flash(req, "message", "This withdrawal has already been reviewed.");
      return res.redirect("/admin/dashboard/mwithdrawals");
    }
    const [[user]] = await connection.query("SELECT * FROM users WHERE id = ? FOR UPDATE", [withdrawal.user]);
    const [[settings]] = await connection.query("SELECT * FROM settings WHERE id = 1 LIMIT 1");
    if (!user || !settings) throw new Error("The withdrawal account or settings could not be found.");

    if (action === "Paid") {
      await connection.query("UPDATE withdrawals SET status = 'Processed', updated_at = NOW() WHERE id = ?", [id]);
      if (settings.deduction_option === "AdminApprove") {
        await connection.query("UPDATE users SET roi = COALESCE(roi,0) - ?, updated_at = NOW() WHERE id = ?", [Number(withdrawal.to_deduct || withdrawal.amount), user.id]);
      }
      flash(req, "success", "Withdrawal marked as processed. Confirm that the funds were sent outside this system.");
    } else if (action === "Reject") {
      if (settings.deduction_option === "userRequest") {
        await connection.query("UPDATE users SET roi = COALESCE(roi,0) + ?, updated_at = NOW() WHERE id = ?", [Number(withdrawal.to_deduct || withdrawal.amount), user.id]);
      }
      await connection.query("UPDATE withdrawals SET status = 'Rejected', updated_at = NOW() WHERE id = ?", [id]);
      flash(req, "success", "Withdrawal rejected and the original configured balance adjustment was applied.");
    } else {
      await connection.rollback();
      flash(req, "message", "Choose Paid or Reject.");
      return res.redirect("/admin/dashboard/mwithdrawals");
    }
    await connection.commit();
    return res.redirect("/admin/dashboard/mwithdrawals");
  } catch (error) {
    try { await connection.rollback(); } catch {}
    next(error);
  } finally { connection.release(); }
}

export async function listWithdrawals(req, res, next) {
  try {
    const [withdrawals] = await getPool().query(
      "SELECT w.*, u.name AS user_name, u.email AS user_email, u.currency FROM withdrawals w LEFT JOIN users u ON u.id = w.user ORDER BY w.id DESC"
    );
    return res.render("admin/Withdrawals/withdrawals", { title: "Manage Withdrawals", withdrawals });
  } catch (error) { next(error); }
}

export async function listDeposits(req, res, next) {
  try {
    const [deposits] = await getPool().query(
      "SELECT d.*, u.name AS user_name, u.email AS user_email, u.currency FROM deposits d LEFT JOIN users u ON u.id = d.user ORDER BY d.id DESC"
    );
    return res.render("admin/Deposits/deposits", { title: "Manage Deposits", deposits });
  } catch (error) { next(error); }
}

export async function deleteDeposit(req, res, next) {
  try {
    const [result] = await getPool().query("DELETE FROM deposits WHERE id = ?", [req.params.id]);
    flash(req, result.affectedRows ? "success" : "message", result.affectedRows ? "Deposit history deleted." : "Deposit not found.");
    return res.redirect("/admin/dashboard/mdeposits");
  } catch (error) { next(error); }
}

export async function processDeposit(req, res) {
  // Laravel calls the separate earnings service before crediting funds and referral commissions.
  // Until that service and its response contract are ported, approving here would risk losing those side effects.
  flash(req, "message", "Deposit approval is not enabled yet. The original earnings/referral service must be ported first; no balance was changed.");
  return res.redirect("/admin/dashboard/mdeposits");
}
