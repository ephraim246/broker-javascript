import multer from "multer";
import path from "node:path";
import fs from "node:fs";
import { randomBytes } from "node:crypto";
import { getPool } from "../database/pool.js";
import { sendDepositStatusEmail } from "../services/mailer.js";
import { notifyDepositReceived } from "../services/notificationService.js";
import { createStripePaymentIntent, retrieveStripePaymentIntent, creditStripePaymentIntent, verifyStripeWebhookSignature } from "../services/stripePayments.js";
import { createCoinPaymentsDeposit, getCoinPaymentsConfig, getCoinPaymentsTransactionInfo, verifyCoinPaymentsIpnSignature } from "../services/coinpayments.js";
import { createPayPalOrder, capturePayPalOrder, getPayPalOrder } from "../services/paypalPayments.js";

const uploadDir = path.resolve("storage/private/deposit-proofs");
fs.mkdirSync(uploadDir, { recursive: true });
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadDir),
  filename: (_req, file, cb) => cb(null, randomBytes(18).toString("hex") + (file.mimetype === "image/png" ? ".png" : ".jpg"))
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

function redirectAfterSessionSave(req, res, next, destination) {
  req.session.save(function (sessionError) {
    if (sessionError) return next(sessionError);
    return res.redirect(destination);
  });
}

function setDepositResult(req, result) {
  req.session.depositResult = {
    status: result.status,
    amount: Number(result.amount || 0),
    currency: String(result.currency || req.user?.currency || ""),
    reference: String(result.reference || ""),
    message: String(result.message || "")
  };
}

export function depositSuccessPage(req, res) {
  const result = req.session.depositResult;
  if (!result) return res.redirect("/dashboard/deposits");
  delete req.session.depositResult;
  return res.render("user/deposit-success", {
    title: "Deposit Status",
    depositResult: result,
    user: req.user
  });
}

export async function coinPaymentsDepositStatus(req, res, next) {
  try {
    const transactionId = String(req.params.transactionId || "").trim();
    const [[deposit]] = await getPool().query(
      "SELECT id, amount, status, txn_id FROM deposits WHERE txn_id = ? AND user = ? AND payment_mode = 'CoinPayments' LIMIT 1",
      [transactionId, req.user.id]
    );
    if (!deposit) return res.status(404).json({ error: "Deposit transaction not found." });
    if (String(deposit.status || "").toLowerCase() === "processed") {
      req.session.depositResult = {
        status: "Successful",
        amount: Number(deposit.amount),
        currency: req.user.currency || "",
        reference: deposit.txn_id,
        message: "Your CoinPayments transaction was verified and credited to your account."
      };
      return req.session.save(function (sessionError) {
        if (sessionError) return next(sessionError);
        return res.json({ status: "Successful", redirect: "/dashboard/deposit-success" });
      });
    }
    return res.json({ status: deposit.status || "Pending" });
  } catch (error) { next(error); }
}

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
    if (method.methodtype === "crypto") {
      const coinByMethod = { Bitcoin: "BTC", Ethereum: "ETH", Litecoin: "LTC", BUSD: "BUSD", USDT: "USDT.TRC20" };
      const configuredCoin = String(method.network || method.wallettype || "").trim().toUpperCase();
      const coin = configuredCoin === "TRC20" || configuredCoin === "ERC20" || configuredCoin === "BEP20"
        ? "USDT." + configuredCoin
        : configuredCoin || coinByMethod[name] || "";
      if (!coin) {
        flash(req, "message", "The selected crypto payment method has no CoinPayments currency configured.");
        return res.redirect("/dashboard/deposits");
      }
      const appUrl = String(process.env.APP_URL || "").replace(/\/$/, "");
      // Local development and installations without a public HTTPS URL can still
      // accept a manual crypto deposit using the wallet/address instructions
      // configured for this payment method. CoinPayments IPN is only available
      // when a public HTTPS callback URL has been configured.
      if (!appUrl || !/^https:\/\//i.test(appUrl)) {
        req.session.deposit = {
          amount,
          paymentMode: method.name,
          asset: req.body.asset || "",
          memPlanId: req.body.mem_plan_id || null
        };
        return redirectAfterSessionSave(req, res, next, "/dashboard/payment");
      }
      const [[settings]] = await getPool().query("SELECT s_currency, deposit_bonus FROM settings WHERE id = 1 LIMIT 1");
      const payment = await createCoinPaymentsDeposit({
        amount,
        currency1: settings?.s_currency || req.user.s_currency || "USD",
        currency2: coin,
        buyerEmail: req.user.email,
        buyerName: req.user.name,
        address: method.wallet_address || "",
        ipnUrl: appUrl + "/coinpayments/ipn"
      });
      await getPool().query(
        "INSERT INTO cp_transactions (txn_id, item_name, type, amount_paid, user_id, status, currency1, currency2, created_at, updated_at) VALUES (?, 'Account deposit', 'Deposit', ?, ?, NULL, ?, ?, NOW(), NOW())",
        [payment.transactionId, String(amount), req.user.id, settings?.s_currency || req.user.s_currency || "USD", coin]
      );
      await getPool().query(
        "INSERT INTO deposits (txn_id, user, amount, payment_mode, plan, status, proof, created_at, updated_at) VALUES (?, ?, ?, 'CoinPayments', 0, 'Pending', 'CoinPayments', NOW(), NOW())",
        [payment.transactionId, req.user.id, String(amount)]
      );
      return res.render("user/coinpayment", {
        title: "Complete CoinPayments Deposit",
        amount: payment.amount,
        requestedAmount: amount,
        fiatCurrency: settings?.s_currency || req.user.s_currency || "USD",
        coin,
        address: payment.address,
        qrCodeUrl: payment.qrCodeUrl,
        transactionId: payment.transactionId,
        timeout: payment.timeout,
        user: req.user
      });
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
    if (name.toLowerCase() === "paypal") {
      const [[settings]] = await getPool().query("SELECT pp_ci, pp_cs, s_currency, currency FROM settings WHERE id = 1 LIMIT 1");
      if (!(process.env.PAYPAL_CLIENT_ID || settings?.pp_ci) || !(process.env.PAYPAL_CLIENT_SECRET || settings?.pp_cs)) {
        flash(req, "message", "PayPal is not configured. Save the PayPal client ID and secret in Admin > Payment Settings.");
        return res.redirect("/dashboard/deposits");
      }
      req.session.deposit = {
        amount,
        paymentMode: method.name,
        asset: req.body.asset || "",
        memPlanId: req.body.mem_plan_id || null,
        paypalReference: randomBytes(12).toString("hex"),
        paypalCurrency: String(settings.s_currency || settings.currency || "USD").toUpperCase()
      };
      return redirectAfterSessionSave(req, res, next, "/dashboard/payment");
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
      return redirectAfterSessionSave(req, res, next, "/dashboard/payment");
    }
    req.session.deposit = { amount, paymentMode: method.name, asset: req.body.asset || "", memPlanId: req.body.mem_plan_id || null };
    return redirectAfterSessionSave(req, res, next, "/dashboard/payment");
  } catch (error) { next(error); }
}

export async function legacyCoinPaymentsStart(req, res, next) {
  const requestedUserId = String(req.params.ui || "");
  if (requestedUserId !== String(req.user?.id || "")) {
    return res.status(403).send("The CoinPayments account reference does not match your signed-in account.");
  }
  if (String(req.params.msg || "") !== "new") {
    return res.status(410).send("Legacy client-side CoinPayments credit callbacks are disabled. Deposits are credited only after a verified CoinPayments IPN.");
  }
  const amount = Number(req.params.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    return res.status(400).send("Invalid deposit amount.");
  }
  const methods = { BTC: "Bitcoin", ETH: "Ethereum", LTC: "Litecoin", BUSD: "BUSD", USDT: "USDT" };
  const method = methods[String(req.params.coin || "").toUpperCase()];
  if (!method) return res.status(400).send("Unsupported CoinPayments currency.");
  req.body = Object.assign({}, req.body || {}, { amount: String(amount), payment_method: method });
  return startDeposit(req, res, next);
}

export async function showPayment(req, res, next) {
  try {
    const deposit = req.session.deposit;
    if (!deposit) return res.redirect("/dashboard/deposits");
    const [rows] = await getPool().query("SELECT * FROM wdmethods WHERE name = ? LIMIT 1", [deposit.paymentMode]);
    if (!rows[0]) return res.redirect("/dashboard/deposits");
    const [[settings]] = await getPool().query("SELECT s_p_k, pp_ci, s_currency, currency FROM settings WHERE id = 1 LIMIT 1");
    res.render("user/payment", {
      title: "Make Payment",
      amount: deposit.amount,
      payment_mode: rows[0],
      intent: deposit.stripeClientSecret || "",
      stripePublishableKey: settings?.s_p_k || "",
      stripeCurrency: deposit.stripeCurrency || settings?.scurrency || settings?.currency || "",
      paypalClientId: process.env.PAYPAL_CLIENT_ID || settings?.pp_ci || "",
      paypalCurrency: String(deposit.paypalCurrency || settings?.s_currency || settings?.currency || "USD").toUpperCase(),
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
        [randomBytes(12).toString("hex"), req.user.id, String(deposit.amount), deposit.paymentMode, "deposit-proofs/" + req.file.filename, deposit.memPlanId, deposit.asset || null]
      );
      if (deposit.memPlanId) {
        const [[membershipPlan]] = await connection.query(
          "SELECT id FROM mem_plans WHERE id = ? LIMIT 1 FOR UPDATE", [deposit.memPlanId]
        );
        if (!membershipPlan) throw new Error("The selected membership plan is no longer available.");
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
      setDepositResult(req, {
        status: "Pending",
        amount: deposit.amount,
        reference: created.insertId,
        message: "Your deposit request has been submitted successfully."
      });

      return req.session.save(function (sessionError) {
        if (sessionError) return next(sessionError);
        return res.redirect("/dashboard/deposit-success");
      });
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
    setDepositResult(req, {
      status: "Successful",
      amount: sessionDeposit?.amount || paymentIntent.amount_received / 100,
      currency: sessionDeposit?.stripeCurrency || paymentIntent.currency,
      reference: intentId,
      message: result.alreadyProcessed ? "This card deposit has already been credited." : "Your card payment was verified and credited."
    });
    if (req.method === "GET") return res.redirect("/dashboard/deposit-success");
    return res.json({ success: true, already_processed: result.alreadyProcessed, redirect: "/dashboard/deposit-success", message: "Your card payment was verified and credited." });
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


export async function coinPaymentsIpn(req, res) {
  let connection;
  try {
    const config = await getCoinPaymentsConfig();
    const signature = req.get("HMAC") || req.get("hmac") || "";
    if (!verifyCoinPaymentsIpnSignature(req.rawBody, signature, config.ipnSecret)) {
      return res.status(400).send("Invalid CoinPayments signature.");
    }
    const ipn = req.body || {};
    if (String(ipn.merchant || "") !== String(config.merchantId)) {
      return res.status(400).send("Invalid CoinPayments merchant.");
    }
    const transactionId = String(ipn.txn_id || "").trim();
    if (!transactionId) return res.status(400).send("Missing transaction ID.");

    connection = await getPool().getConnection();
    await connection.beginTransaction();
    const [[stored]] = await connection.query(
      "SELECT * FROM cp_transactions WHERE txn_id = ? AND type = 'Deposit' LIMIT 1 FOR UPDATE",
      [transactionId]
    );
    if (!stored) {
      await connection.rollback();
      return res.status(404).send("Unknown CoinPayments transaction.");
    }
    if (stored.status !== null && stored.status !== "") {
      await connection.commit();
      return res.status(200).send("Already processed.");
    }

    const expectedAmount = Number(stored.amount_paid);
    const notifiedAmount = Number(ipn.amount1);
    const expectedCurrency = String(stored.currency1 || "").toUpperCase();
    if (!Number.isFinite(expectedAmount) || !Number.isFinite(notifiedAmount) ||
        Math.abs(expectedAmount - notifiedAmount) > 0.01 ||
        String(ipn.currency1 || "").toUpperCase() !== expectedCurrency ||
        String(ipn.currency2 || "").toUpperCase() !== String(stored.currency2 || "").toUpperCase()) {
      await connection.rollback();
      return res.status(400).send("Payment amount or currency does not match.");
    }

    const gateway = await getCoinPaymentsTransactionInfo(transactionId);
    const gatewayStatus = Number(gateway.status);
    const paidAmount = Number(gateway.amount1 || ipn.amount1 || expectedAmount);
    if (!Number.isFinite(gatewayStatus) || !(gatewayStatus >= 100 || gatewayStatus === 2) ||
        Math.abs(paidAmount - expectedAmount) > 0.01 ||
        String(gateway.currency1 || expectedCurrency).toUpperCase() !== expectedCurrency ||
        String(gateway.currency2 || stored.currency2).toUpperCase() !== String(stored.currency2).toUpperCase()) {
      await connection.rollback();
      return res.status(200).send("Payment is not confirmed yet.");
    }

    if (gateway.txn_id && String(gateway.txn_id) !== transactionId) {
      await connection.rollback();
      return res.status(400).send("CoinPayments transaction reference mismatch.");
    }
    const [[deposit]] = await connection.query(
      "SELECT * FROM deposits WHERE txn_id = ? AND user = ? LIMIT 1 FOR UPDATE",
      [transactionId, stored.user_id]
    );
    if (!deposit) {
      await connection.rollback();
      return res.status(404).send("Matching deposit record not found.");
    }
    if (String(deposit.status).toLowerCase() === "processed") {
      await connection.query(
        "UPDATE cp_transactions SET status = ?, status_text = ?, updated_at = NOW() WHERE id = ?",
        [String(gateway.status), String(gateway.status_text || "Payment confirmed"), stored.id]
      );
      await connection.commit();
      return res.status(200).send("Already credited.");
    }
    const [[user]] = await connection.query("SELECT * FROM users WHERE id = ? LIMIT 1 FOR UPDATE", [stored.user_id]);
    const [[settings]] = await connection.query("SELECT * FROM settings WHERE id = 1 LIMIT 1");
    if (!user || !settings) {
      await connection.rollback();
      return res.status(404).send("Deposit owner or platform settings not found.");
    }
    const bonusRateValue = Number(settings.deposit_bonus || 0);
    const bonusRate = Number.isFinite(bonusRateValue) ? Math.max(0, bonusRateValue) : 0;
    const bonus = expectedAmount * bonusRate / 100;
    await connection.query(
      "UPDATE users SET account_bal = COALESCE(account_bal,0) + ?, bonus = COALESCE(bonus,0) + ?, cstatus = 'Customer', updated_at = NOW() WHERE id = ?",
      [expectedAmount + bonus, bonus, user.id]
    );
    if (bonus > 0) {
      await connection.query(
        "INSERT INTO tp__transactions (user, plan, amount, type, created_at, updated_at) VALUES (?, ?, ?, 'Bonus', NOW(), NOW())",
        [user.id, "Deposit Bonus for " + expectedAmount + " deposited", String(bonus)]
      );
    }
    let parentId = Number(user.ref_by || 0);
    const visited = new Set([Number(user.id)]);
    for (let level = 0; level <= 5 && parentId > 0; level += 1) {
      if (visited.has(parentId)) break;
      visited.add(parentId);
      const [[parent]] = await connection.query(
        "SELECT id, ref_by FROM users WHERE id = ? LIMIT 1 FOR UPDATE",
        [parentId]
      );
      if (!parent) break;
      const rateKey = level === 0 ? "referral_commission" : "referral_commission" + level;
      const rateValue = Number(settings[rateKey] || 0);
      const rate = Number.isFinite(rateValue) ? Math.max(0, rateValue) : 0;
      const commission = expectedAmount * rate / 100;
      if (commission > 0) {
        await connection.query(
          "UPDATE users SET account_bal = COALESCE(account_bal,0) + ?, ref_bonus = COALESCE(ref_bonus,0) + ?, updated_at = NOW() WHERE id = ?",
          [commission, commission, parentId]
        );
        await connection.query(
          "INSERT INTO tp__transactions (user, plan, amount, type, created_at, updated_at) VALUES (?, 'Credit', ?, 'Ref_bonus', NOW(), NOW())",
          [parentId, String(commission)]
        );
      }
      parentId = Number(parent.ref_by || 0);
    }
    await connection.query(
      "UPDATE cp_transactions SET status = ?, status_text = ?, updated_at = NOW() WHERE id = ?",
      [String(gateway.status), String(gateway.status_text || "Payment confirmed"), stored.id]
    );
    await connection.query(
      "UPDATE deposits SET status = 'Processed', updated_at = NOW() WHERE id = ? AND status = 'Pending'",
      [deposit.id]
    );
    await connection.query(
      "INSERT INTO notifications (user_id, admin_id, title, message, type, is_read, created_at, updated_at) VALUES (?, NULL, 'Deposit successful', ?, 'success', 0, NOW(), NOW())",
      [user.id, "Your CoinPayments deposit of " + expectedAmount + " " + expectedCurrency + " has been confirmed and credited."]
    );
    await connection.commit();
    try {
      await sendDepositStatusEmail({
        to: user.email,
        name: user.name,
        amount: expectedAmount,
        currency: user.currency || settings.currency || "",
        reference: transactionId,
        siteName: settings.site_name || "Broker"
      });
      if (settings.contact_email) {
        await sendDepositStatusEmail({
          to: settings.contact_email,
          name: user.name,
          amount: expectedAmount,
          currency: user.currency || settings.currency || "",
          reference: transactionId,
          siteName: settings.site_name || "Broker",
          forAdmin: true
        });
      }
    } catch (mailError) {
      console.error("CoinPayments deposit confirmation email failed:", mailError.message);
    }
    return res.status(200).send("Payment confirmed.");
  } catch (error) {
    if (connection) {
      try { await connection.rollback(); } catch {}
    }
    console.error("CoinPayments IPN processing failed:", error.message);
    return res.status(500).send("CoinPayments notification could not be processed.");
  } finally {
    if (connection) connection.release();
  }
}


export async function createPaypalDepositOrder(req, res, next) {
  try {
    const deposit = req.session.deposit;
    if (!deposit || String(deposit.paymentMode || "").toLowerCase() !== "paypal" || !deposit.paypalReference) {
      return res.status(400).json({ error: "Your PayPal deposit session has expired. Start a new deposit." });
    }
    if (deposit.paypalOrderId) return res.json({ id: deposit.paypalOrderId });
    const order = await createPayPalOrder({
      amount: deposit.amount,
      currency: deposit.paypalCurrency,
      userId: req.user.id,
      depositReference: deposit.paypalReference
    });
    const connection = await getPool().getConnection();
    try {
      await connection.beginTransaction();
      await connection.query(
        "INSERT INTO deposits (txn_id, user, amount, payment_mode, plan, status, proof, mem_plan_id, created_at, updated_at) VALUES (?, ?, ?, 'PayPal', 0, 'Pending', 'PayPal', ?, NOW(), NOW())",
        [order.id, req.user.id, String(deposit.amount), deposit.memPlanId || null]
      );
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
    deposit.paypalOrderId = order.id;
    req.session.deposit = deposit;
    return res.json({ id: order.id });
  } catch (error) {
    return res.status(400).json({ error: error.message || "PayPal could not start this payment." });
  }
}

export async function capturePaypalDeposit(req, res, next) {
  const orderId = String(req.body?.orderID || "").trim();
  const deposit = req.session.deposit;
  if (!deposit || deposit.paymentMode !== "PayPal" || deposit.paypalOrderId !== orderId) {
    return res.status(403).json({ error: "This PayPal order does not match your current deposit." });
  }
  const connection = await getPool().getConnection();
  const lockName = "paypal-deposit:" + orderId;
  let lockAcquired = false;
  try {
    const [[lock]] = await connection.query("SELECT GET_LOCK(?, 15) AS acquired", [lockName]);
    lockAcquired = Number(lock?.acquired) === 1;
    if (!lockAcquired) return res.status(409).json({ error: "This PayPal payment is already being processed. Please retry." });

    const [[existing]] = await connection.query(
      "SELECT id, status FROM deposits WHERE txn_id = ? AND user = ? LIMIT 1",
      [orderId, req.user.id]
    );
    if (!existing) return res.status(404).json({ error: "The pending PayPal deposit was not found." });
    if (String(existing.status).toLowerCase() === "processed") {
      delete req.session.deposit;
      setDepositResult(req, { status: "Successful", amount: deposit.amount, currency: deposit.paypalCurrency, reference: orderId, message: "This PayPal deposit has already been credited." });
      return res.json({ success: true, already_processed: true, redirect: "/dashboard/deposit-success" });
    }
    if (String(existing.status).toLowerCase() !== "pending") {
      return res.status(409).json({ error: "This PayPal deposit is no longer pending." });
    }

    let captured;
    try {
      captured = await capturePayPalOrder(orderId);
    } catch (captureError) {
      const existingOrder = await getPayPalOrder(orderId);
      if (String(existingOrder.status || "").toUpperCase() !== "COMPLETED") throw captureError;
      captured = existingOrder;
    }
    const unit = captured.purchase_units?.[0];
    const capture = unit?.payments?.captures?.[0];
    const capturedAmount = Number(capture?.amount?.value);
    const expectedAmount = Number(deposit.amount);
    const capturedCurrency = String(capture?.amount?.currency_code || "").toUpperCase();
    if (String(captured.id || "") === "" ||
        String(captured.id || "") === "undefined" ||
        String(captured.status || "").toUpperCase() !== "COMPLETED" ||
        String(unit?.custom_id || "") !== String(req.user.id) ||
        String(unit?.reference_id || "") !== String(deposit.paypalReference) ||
        !Number.isFinite(capturedAmount) || Math.abs(capturedAmount - expectedAmount) > 0.000001 ||
        capturedCurrency !== String(deposit.paypalCurrency || "").toUpperCase()) {
      return res.status(400).json({ error: "PayPal did not confirm the expected amount, currency, and account." });
    }

    await connection.beginTransaction();
    const [[lockedDeposit]] = await connection.query(
      "SELECT * FROM deposits WHERE id = ? FOR UPDATE",
      [existing.id]
    );
    if (!lockedDeposit) throw new Error("The PayPal deposit record could not be locked.");
    if (String(lockedDeposit.status).toLowerCase() === "processed") {
      await connection.commit();
      delete req.session.deposit;
      setDepositResult(req, { status: "Successful", amount: deposit.amount, currency: deposit.paypalCurrency, reference: orderId, message: "This PayPal deposit has already been credited." });
      return res.json({ success: true, already_processed: true, redirect: "/dashboard/deposit-success" });
    }
    const [[user]] = await connection.query("SELECT * FROM users WHERE id = ? LIMIT 1 FOR UPDATE", [req.user.id]);
    const [[settings]] = await connection.query("SELECT * FROM settings WHERE id = 1 LIMIT 1");
    if (!user || !settings) throw new Error("The deposit owner or platform settings could not be found.");

    const amount = Number(lockedDeposit.amount);
    const bonusRateValue = Number(settings.deposit_bonus || 0);
    const bonusRate = Number.isFinite(bonusRateValue) ? Math.max(0, bonusRateValue) : 0;
    const bonus = amount * bonusRate / 100;
    if (lockedDeposit.mem_plan_id) {
      const [[membershipPlan]] = await connection.query(
        "SELECT id FROM mem_plans WHERE id = ? LIMIT 1 FOR UPDATE",
        [lockedDeposit.mem_plan_id]
      );
      if (!membershipPlan) throw new Error("The selected membership plan is no longer available.");
      await connection.query("UPDATE users SET mem_plan_id = ?, updated_at = NOW() WHERE id = ?", [lockedDeposit.mem_plan_id, user.id]);
    }
    await connection.query(
      "UPDATE users SET account_bal = COALESCE(account_bal,0) + ?, bonus = COALESCE(bonus,0) + ?, cstatus = 'Customer', updated_at = NOW() WHERE id = ?",
      [amount + bonus, bonus, user.id]
    );
    if (bonus > 0) {
      await connection.query(
        "INSERT INTO tp__transactions (user, plan, amount, type, created_at, updated_at) VALUES (?, ?, ?, 'Bonus', NOW(), NOW())",
        [user.id, "Deposit Bonus for " + amount + " deposited", String(bonus)]
      );
    }
    let parentId = Number(user.ref_by || 0);
    const visited = new Set([Number(user.id)]);
    for (let level = 0; level <= 5 && parentId > 0; level += 1) {
      if (visited.has(parentId)) break;
      visited.add(parentId);
      const [[parent]] = await connection.query("SELECT id, ref_by FROM users WHERE id = ? LIMIT 1 FOR UPDATE", [parentId]);
      if (!parent) break;
      const rateKey = level === 0 ? "referral_commission" : "referral_commission" + level;
      const rateValue = Number(settings[rateKey] || 0);
      const rate = Number.isFinite(rateValue) ? Math.max(0, rateValue) : 0;
      const commission = amount * rate / 100;
      if (commission > 0) {
        await connection.query(
          "UPDATE users SET account_bal = COALESCE(account_bal,0) + ?, ref_bonus = COALESCE(ref_bonus,0) + ?, updated_at = NOW() WHERE id = ?",
          [commission, commission, parentId]
        );
        await connection.query(
          "INSERT INTO tp__transactions (user, plan, amount, type, created_at, updated_at) VALUES (?, 'Credit', ?, 'Ref_bonus', NOW(), NOW())",
          [parentId, String(commission)]
        );
      }
      parentId = Number(parent.ref_by || 0);
    }
    await connection.query("UPDATE deposits SET status = 'Processed', updated_at = NOW() WHERE id = ? AND status = 'Pending'", [lockedDeposit.id]);
    await connection.query(
      "INSERT INTO notifications (user_id, admin_id, title, message, type, is_read, created_at, updated_at) VALUES (?, NULL, 'Deposit successful', ?, 'success', 0, NOW(), NOW())",
      [user.id, "Your PayPal deposit of " + amount + " " + capturedCurrency + " has been confirmed and credited."]
    );
    await connection.commit();

    try {
      await sendDepositStatusEmail({
        to: user.email, name: user.name, amount, currency: user.currency || settings.currency || "",
        reference: orderId, siteName: settings.site_name || "Broker"
      });
      if (settings.contact_email) {
        await sendDepositStatusEmail({
          to: settings.contact_email, name: user.name, amount, currency: user.currency || settings.currency || "",
          reference: orderId, siteName: settings.site_name || "Broker", forAdmin: true
        });
      }
    } catch (mailError) {
      console.error("PayPal deposit confirmation email failed:", mailError.message);
    }
    delete req.session.deposit;
    setDepositResult(req, { status: "Successful", amount: deposit.amount, currency: deposit.paypalCurrency, reference: orderId, message: "Your PayPal payment was verified and credited to your account." });
    return res.json({ success: true, already_processed: false, redirect: "/dashboard/deposit-success" });
  } catch (error) {
    try { await connection.rollback(); } catch {}
    return res.status(400).json({ error: error.message || "PayPal could not verify this payment." });
  } finally {
    if (lockAcquired) {
      try { await connection.query("SELECT RELEASE_LOCK(?)", [lockName]); } catch {}
    }
    connection.release();
  }
}


export function rejectLegacyPayPalVerification(req, res) {
  return res.status(410).json({
    error: "The legacy PayPal callback is disabled because it did not verify the provider transaction. Use the server-side PayPal order and capture flow."
  });
}
