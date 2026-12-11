import { getPool } from "../database/pool.js";

export async function membershipDepositPage(req, res, next) {
  try {
    const planId = Number(req.body.mem_plan_id || req.query.mem_plan_id);
    if (!Number.isInteger(planId) || planId <= 0) {
      req.session.flash = { message: "Choose a valid membership plan first." };
      return res.redirect("/dashboard/membership");
    }
    const [[plan]] = await getPool().query("SELECT * FROM mem_plans WHERE id = ? AND status = 'enabled' LIMIT 1", [planId]);
    if (!plan) {
      req.session.flash = { message: "That membership plan is not available." };
      return res.redirect("/dashboard/membership");
    }
    const [dmethods] = await getPool().query(
      "SELECT * FROM wdmethods WHERE (type = 'deposit' OR type = 'both') AND status = 'enabled' ORDER BY id DESC"
    );
    const [deposits] = await getPool().query("SELECT * FROM deposits WHERE user = ? ORDER BY id DESC", [req.user.id]);
    const [[sum]] = await getPool().query(
      "SELECT COALESCE(SUM(amount),0) AS total FROM deposits WHERE user = ? AND status = 'Processed'", [req.user.id]
    );
    res.render("user.mem_deposit", {
      title: "Fund Your Membership",
      mem_Plans: plan,
      dmethods,
      deposits,
      deposited: Number(sum.total || 0),
      user: req.user
    });
  } catch (error) { next(error); }
}
