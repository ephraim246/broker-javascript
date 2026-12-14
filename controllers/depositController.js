import multer from "multer";
import path from "node:path";
import fs from "node:fs";
import { randomBytes } from "node:crypto";
import { getPool } from "../database/pool.js";
import { sendDepositStatusEmail } from "../services/mailer.js";
import { notifyDepositReceived } from "../services/notificationService.js";
import { createStripePaymentIntent, retrieveStripePaymentIntent, creditStripePaymentIntent, verifyStripeWebhookSignature } from "../services/stripePayments.js";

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
      const [[settings]] = await getPool().query(
        "SELECT * FROM settings WHERE id = 1 LIMIT 1"
      );
      if (String(settings?.credit_card_provider || "Stripe") !== "Stripe" || !settings?.s_s_k || !settings?.s_p_k) {
        flash(req, "message", "Stripe card payments are not fully configured. No payment has been taken.");
        return res.redirect("/dashboard/deposits");
      }
      const currency = String(settings.s_currency || settings.scurrency || settings.currency || "USD").toLowerCase();
      const intent = await createStripePaymentIntent({
        secretKey: settings.s_s_k,
        amount,
        currency,
        userId: req.user.id
      });
      await getPool().query(
        "INSERT INTO deposits (txn_id, user, amount, payment_mode, plan, status, proof, mem_plan_id, created_at, updated_at) VALUES (?, ?, ?, 'Stripe', 0, 'Pending', 'Credit Card', ?, NOW(), NOW())",
        [intent.id, req.user.id, String(amount), req.body.mem_plan_id || null]
      );
      req.session.deposit = {
        amount,
        paymentMode: method.name,
        asset: req.body.asset || "",
        memPlanId: req.body.mem_plan_id || null,
        stripePaymentIntentId: intent.id,
        stripeClientSecret: intent.client_secret,
        stripeCurrency: currency
      };
      return res.redirect("/dashboard/payment");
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
    const [[settings]] = await getPool().query("SELECT s_p_k FROM settings WHERE id = 1 LIMIT 1");
    res.render("user/payment", {
      title: "Make Payment",
      amount: deposit.amount,
      payment_mode: rows[0],
      intent: deposit.stripeClientSecret || "",
      stripePublishableKey: settings?.s_p_k || "",
      stripeCurrency: deposit.stripeCurrency || settings?.scurrency || settings?.currency || "",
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
      try {
        const [[settings]] = await getPool().query("SELECT contact_email,site_name FROM settings WHERE id=1 LIMIT 1");
        await sendDepositStatusEmail({
          to: req.user.email,
          name: req.user.name,
          amount: deposit.amount,
          currency: req.user.currency || "",
          reference: created.insertId,
          siteName: settings?.site_name || "Broker",
          status: "Pending"
        });
        if (settings?.contact_email) {
          await sendDepositStatusEmail({
            to: settings.contact_email,
            name: req.user.name,
            amount: deposit.amount,
            currency: req.user.currency || "",
            reference: created.insertId,
            siteName: settings.site_name || "Broker",
            forAdmin: true,
            status: "Pending"
          });
        }
      } catch (mailError) {
        console.error("Pending deposit notification email failed:", mailError.message);
      }
      try {
        await notifyDepositReceived({
          userId: req.user.id,
          userName: req.user.name,
          userEmail: req.user.email,
          amount: deposit.amount,
          currency: req.user.currency || "",
          depositId: created.insertId
        });
      } catch (notificationError) {
        console.error("Pending deposit notification creation failed:", notificationError.message);
      }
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


export async function completeStripeDeposit(req, res, next) {
  try {
    const intentId = String(req.body?.payment_intent_id || req.query?.payment_intent || "").trim();
    if (!/^pi_[A-Za-z0-9]+$/.test(intentId)) {
      if (req.method === "GET") {
        flash(req, "message", "The Stripe payment reference is invalid.");
        return res.redirect("/dashboard/deposits");
      }
      return res.status(400).json({ error: "Invalid Stripe payment reference." });
    }
    const sessionDeposit = req.session.deposit;
    if (sessionDeposit?.stripePaymentIntentId && sessionDeposit.stripePaymentIntentId !== intentId) {
      return res.status(403).json({ error: "This payment does not match your current deposit session." });
    }
    const [[settings]] = await getPool().query("SELECT s_s_k FROM settings WHERE id = 1 LIMIT 1");
    if (!settings?.s_s_k) throw new Error("Stripe secret key is not configured.");
    const paymentIntent = await retrieveStripePaymentIntent(settings.s_s_k, intentId);
    const result = await creditStripePaymentIntent(paymentIntent, req.user.id);
    if (sessionDeposit?.stripePaymentIntentId === intentId) delete req.session.deposit;
    if (req.method === "GET") {
      flash(req, "success", result.alreadyProcessed ? "Your card deposit has already been credited." : "Your card payment was verified and credited to your account.");
      return res.redirect("/dashboard/deposits");
    }
    return res.json({ success: true, already_processed: result.alreadyProcessed, message: "Your card payment was verified and credited." });
  } catch (error) {
    if (req.method === "GET") {
      flash(req, "message", error.message || "Stripe could not verify this payment.");
      return res.redirect("/dashboard/payment");
    }
    return res.status(400).json({ error: error.message || "Stripe could not verify this payment." });
  }
}

export async function stripeWebhook(req, res) {
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!webhookSecret) return res.status(503).json({ error: "Stripe webhook signing secret is not configured." });
  if (!verifyStripeWebhookSignature(req.rawBody, req.headers["stripe-signature"], webhookSecret)) {
    return res.status(400).json({ error: "Invalid Stripe webhook signature." });
  }
  let event;
  try { event = JSON.parse(req.rawBody.toString("utf8")); }
  catch { return res.status(400).json({ error: "Invalid Stripe event payload." }); }
  try {
    if (event.type === "payment_intent.succeeded") {
      await creditStripePaymentIntent(event.data?.object);
    }
    return res.status(200).json({ received: true });
  } catch (error) {
    console.error("Stripe webhook processing failed:", error.message);
    return res.status(500).json({ error: "Stripe payment event could not be processed." });
  }
}
