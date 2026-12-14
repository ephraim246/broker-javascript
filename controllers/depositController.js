import multer from "multer";
import path from "node:path";
import fs from "node:fs";
import { randomBytes } from "node:crypto";
import { getPool } from "../database/pool.js";

const uploadDir = path.resolve("public/uploads");
fs.mkdirSync(uploadDir, { recursive: true });
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadDir),
  filename: (_req, file, cb) => cb(null, randomBytes(18).toString("hex") + path.extname(file.originalname).toLowerCase())
});
export const uploadDepositProof = multer({
  storage,
  limits: { fileSize: 1_000_000 },
  fileFilter: (_req, file, cb) => {
    const allowed = ["image/jpeg", "image/png", "image/jpg"];
    cb(allowed.includes(file.mimetype) ? null : new Error("Only JPG and PNG proof images are accepted."), allowed.includes(file.mimetype));
  }
}).single("proof");

function flash(req, type, text) { req.session.flash = { [type]: text }; }

export async function getDepositMethod(req, res, next) {
  try {
    const [rows] = await getPool().query("SELECT name FROM wdmethods WHERE id = ? LIMIT 1", [req.params.id]);
    if (!rows[0]) return res.status(404).json({ error: "Payment method not found" });
    return res.json(rows[0].name);
  } catch (error) { next(error); }
}

export async function startDeposit(req, res, next) {
  try {
    const amount = Number(req.body.amount);
    const name = String(req.body.payment_method || "Bitcoin").trim();
    if (!Number.isFinite(amount) || amount <= 0) {
      flash(req, "message", "Enter a valid deposit amount.");
      return res.redirect("/dashboard/deposits");
    }
    const [rows] = await getPool().query("SELECT * FROM wdmethods WHERE name = ? AND (type = 'deposit' OR type = 'both') AND status = 'enabled' LIMIT 1", [name]);
    const method = rows[0];
    if (!method) {
      flash(req, "message", "That payment method is not available.");
      return res.redirect("/dashboard/deposits");
    }
    if (method.minimum && amount < Number(method.minimum)) {
      flash(req, "message", "The minimum deposit for this method is " + method.minimum + ".");
      return res.redirect("/dashboard/deposits");
    }
    if (method.maximum && Number(method.maximum) > 0 && amount > Number(method.maximum)) {
      flash(req, "message", "The maximum deposit for this method is " + method.maximum + ".");
      return res.redirect("/dashboard/deposits");
    }
    if (req.body.mem_plan_id) {
      const memPlanId = Number(req.body.mem_plan_id);
      if (!Number.isSafeInteger(memPlanId) || memPlanId <= 0) {
        flash(req, "message", "Choose a valid membership plan.");
        return res.redirect("/dashboard/membership");
      }
      const [[membershipPlan]] = await getPool().query(
        "SELECT id FROM mem_plans WHERE id = ? LIMIT 1", [memPlanId]
      );
      if (!membershipPlan) {
        flash(req, "message", "That membership plan does not exist.");
        return res.redirect("/dashboard/membership");
      }
    }
    if (name === "Credit Card") {
      flash(req, "message", "Card payments require the original payment gateway integration. No payment has been taken.");
      return res.redirect("/dashboard/deposits");
    }
    req.session.deposit = { amount, paymentMode: method.name, asset: req.body.asset || "", memPlanId: req.body.mem_plan_id || null };
    return res.redirect("/dashboard/payment");
  } catch (error) { next(error); }
}

export async function showPayment(req, res, next) {
  try {
    const deposit = req.session.deposit;
    if (!deposit) return res.redirect("/dashboard/deposits");
    const [rows] = await getPool().query("SELECT * FROM wdmethods WHERE name = ? LIMIT 1", [deposit.paymentMode]);
    if (!rows[0]) return res.redirect("/dashboard/deposits");
    res.render("user/payment", {
      title: "Make Payment",
      amount: deposit.amount,
      payment_mode: rows[0],
      intent: "",
      mem_plan_id: deposit.memPlanId,
      asset: deposit.asset,
      user: req.user
    });
  } catch (error) { next(error); }
}

export async function saveDeposit(req, res, next) {
  try {
    const deposit = req.session.deposit;
    if (!deposit) {
      flash(req, "message", "Your deposit session expired. Please start again.");
      return res.redirect("/dashboard/deposits");
    }
    if (!req.file) {
      flash(req, "message", "Upload a clear payment proof image before submitting.");
      return res.redirect("/dashboard/payment");
    }
    const connection = await getPool().getConnection();
    try {
      await connection.beginTransaction();
      const [[method]] = await connection.query("SELECT * FROM wdmethods WHERE name = ? AND status = 'enabled' LIMIT 1 FOR UPDATE", [deposit.paymentMode]);
      if (!method) throw new Error("This payment method is no longer available.");
      const [created] = await connection.query(
        "INSERT INTO deposits (txn_id, user, amount, payment_mode, status, proof, mem_plan_id, signals, created_at, updated_at) VALUES (?, ?, ?, ?, 'Pending', ?, ?, ?, NOW(), NOW())",
        [randomBytes(12).toString("hex"), req.user.id, String(deposit.amount), deposit.paymentMode, "uploads/" + req.file.filename, deposit.memPlanId, deposit.asset || null]
      );
      if (deposit.memPlanId) {
        const [[membershipPlan]] = await connection.query(
          "SELECT id FROM mem_plans WHERE id = ? LIMIT 1 FOR UPDATE", [deposit.memPlanId]
        );
        if (!membershipPlan) throw new Error("The selected membership plan is no longer available.");
      }
      if (deposit.memPlanId) {
        await connection.query("UPDATE users SET mem_plan_id = ?, updated_at = NOW() WHERE id = ?", [deposit.memPlanId, req.user.id]);
      }
      await connection.commit();
      delete req.session.deposit;
      flash(req, "success", "Your deposit proof was submitted as pending review. Funds have not been credited.");
      return res.redirect("/dashboard/deposits");
    } catch (error) {
      await connection.rollback();
      if (req.file) fs.unlink(path.join(uploadDir, req.file.filename), () => {});
      throw error;
    } finally { connection.release(); }
  } catch (error) { next(error); }
}
