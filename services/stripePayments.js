import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { getPool } from "../database/pool.js";
import { sendDepositStatusEmail } from "./mailer.js";

const ZERO_DECIMAL = new Set([
  "bif", "clp", "djf", "gnf", "jpy", "kmf", "krw", "mga", "pyg",
  "rwf", "ugx", "isk", "vnd", "vuv", "xaf", "xof", "xpf"
]);
const THREE_DECIMAL = new Set(["bhd", "jod", "kwd", "omr", "tnd"]);

export function stripeMinorAmount(amount, currency) {
  const code = String(currency || "").toLowerCase();
  if (!/^[a-z]{3}$/.test(code)) throw new Error("A valid three-letter Stripe currency is required.");
  const exponent = ZERO_DECIMAL.has(code) ? 0 : THREE_DECIMAL.has(code) ? 3 : 2;
  const value = Number(amount);
  if (!Number.isFinite(value) || value <= 0) throw new Error("Deposit amount must be greater than zero.");
  const scaled = value * (10 ** exponent);
  const minor = Math.round(scaled);
  if (Math.abs(scaled - minor) > 1e-7) throw new Error("Deposit amount has too many decimal places for this currency.");
  if (!Number.isSafeInteger(minor) || minor <= 0) throw new Error("Deposit amount is outside the supported range.");
  return minor;
}

export async function createStripePaymentIntent({ secretKey, amount, currency, userId }) {
  if (!secretKey || !String(secretKey).startsWith("sk_")) {
    throw new Error("Stripe secret key is not configured correctly.");
  }
  const minorAmount = stripeMinorAmount(amount, currency);
  const form = new URLSearchParams();
  form.set("amount", String(minorAmount));
  form.set("currency", String(currency).toLowerCase());
  form.set("payment_method_types[0]", "card");
  form.set("description", "Broker account deposit");
  form.set("metadata[user_id]", String(userId));
  form.set("metadata[deposit_amount]", String(Number(amount)));
  const response = await fetch("https://api.stripe.com/v1/payment_intents", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + secretKey,
      "Content-Type": "application/x-www-form-urlencoded",
      "Idempotency-Key": randomBytes(24).toString("hex")
    },
    body: form,
    signal: AbortSignal.timeout(20000)
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.id || !result.client_secret) {
    throw new Error(result.error?.message || "Stripe could not start this card payment.");
  }
  return result;
}

export async function retrieveStripePaymentIntent(secretKey, intentId) {
  if (!secretKey || !String(secretKey).startsWith("sk_")) {
    throw new Error("Stripe secret key is not configured correctly.");
  }
  if (!/^pi_[A-Za-z0-9]+$/.test(String(intentId || ""))) {
    throw new Error("Invalid Stripe payment reference.");
  }
  const response = await fetch("https://api.stripe.com/v1/payment_intents/" + encodeURIComponent(intentId), {
    headers: { Authorization: "Bearer " + secretKey },
    signal: AbortSignal.timeout(15000)
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.id) {
    throw new Error(result.error?.message || "Stripe could not verify this payment.");
  }
  return result;
}

export function verifyStripeWebhookSignature(rawBody, signatureHeader, webhookSecret) {
  if (!Buffer.isBuffer(rawBody) || !signatureHeader || !webhookSecret) return false;
  const fields = String(signatureHeader).split(",").map(function (part) {
    const split = part.split("=");
    return [split.shift(), split.join("=")];
  });
  const timestamp = fields.find(function (field) { return field[0] === "t"; })?.[1];
  const signatures = fields.filter(function (field) { return field[0] === "v1"; }).map(function (field) { return field[1]; });
  const timestampNumber = Number(timestamp);
  if (!Number.isSafeInteger(timestampNumber) || Math.abs(Math.floor(Date.now() / 1000) - timestampNumber) > 300 || !signatures.length) return false;
  const expected = createHmac("sha256", webhookSecret).update(String(timestamp) + "." + rawBody.toString("utf8")).digest();
  return signatures.some(function (signature) {
    if (!/^[a-f0-9]{64}$/i.test(signature)) return false;
    const supplied = Buffer.from(signature, "hex");
    return supplied.length === expected.length && timingSafeEqual(supplied, expected);
  });
}

export async function creditStripePaymentIntent(paymentIntent, expectedUserId = null) {
  if (!paymentIntent || paymentIntent.status !== "succeeded") {
    throw new Error("Stripe has not confirmed a successful payment.");
  }
  const userId = Number(paymentIntent.metadata?.user_id);
  const metadataAmount = Number(paymentIntent.metadata?.deposit_amount);
  if (!Number.isSafeInteger(userId) || userId < 1 ||
      (expectedUserId !== null && userId !== Number(expectedUserId)) ||
      !Number.isFinite(metadataAmount) || metadataAmount <= 0) {
    throw new Error("Stripe payment metadata does not match a valid account deposit.");
  }

  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    const [[deposit]] = await connection.query(
      "SELECT * FROM deposits WHERE txn_id = ? AND user = ? LIMIT 1 FOR UPDATE",
      [paymentIntent.id, userId]
    );
    if (!deposit) throw new Error("No matching pending deposit was found for this Stripe payment.");
    if (Number(deposit.amount) !== metadataAmount) throw new Error("The Stripe payment amount does not match the deposit request.");
    const expectedMinor = stripeMinorAmount(Number(deposit.amount), paymentIntent.currency);
    if (Number(paymentIntent.amount_received) !== expectedMinor || Number(paymentIntent.amount) !== expectedMinor) {
      throw new Error("The amount confirmed by Stripe does not match the deposit amount.");
    }
    if (String(deposit.payment_mode).toLowerCase() !== "stripe") {
      throw new Error("The payment reference is not a Stripe deposit.");
    }
    if (String(deposit.status).toLowerCase() === "processed") {
      await connection.commit();
      return { alreadyProcessed: true, depositId: deposit.id };
    }
    if (!["pending"].includes(String(deposit.status).toLowerCase())) {
      throw new Error("This deposit is not awaiting payment confirmation.");
    }

    const [[user]] = await connection.query("SELECT * FROM users WHERE id = ? LIMIT 1 FOR UPDATE", [userId]);
    const [[settings]] = await connection.query("SELECT * FROM settings WHERE id = 1 LIMIT 1");
    if (!user || !settings) throw new Error("The deposit owner or platform settings could not be found.");

    const amount = Number(deposit.amount);
    const configuredBonusRate = Number(settings.deposit_bonus || 0);
    const bonusRate = Number.isFinite(configuredBonusRate) ? Math.max(0, configuredBonusRate) : 0;
    const bonus = amount * bonusRate / 100;
    if (deposit.mem_plan_id) {
      const [[membershipPlan]] = await connection.query(
        "SELECT id FROM mem_plans WHERE id = ? LIMIT 1 FOR UPDATE",
        [deposit.mem_plan_id]
      );
      if (!membershipPlan) throw new Error("The selected membership plan is no longer available.");
      await connection.query("UPDATE users SET mem_plan_id = ?, updated_at = NOW() WHERE id = ?", [deposit.mem_plan_id, userId]);
    }
    await connection.query(
      "UPDATE users SET account_bal = COALESCE(account_bal, 0) + ?, bonus = COALESCE(bonus, 0) + ?, updated_at = NOW() WHERE id = ?",
      [amount + bonus, bonus, userId]
    );
    if (bonus > 0) {
      await connection.query(
        "INSERT INTO tp__transactions (user, plan, amount, type, created_at, updated_at) VALUES (?, ?, ?, 'Bonus', NOW(), NOW())",
        [userId, "Deposit bonus for " + amount + " deposited", bonus]
      );
    }

    let parentId = Number(user.ref_by || 0);
    const visited = new Set([userId]);
    for (let level = 0; level <= 5 && parentId > 0; level++) {
      if (visited.has(parentId)) break;
      visited.add(parentId);
      const [[parent]] = await connection.query("SELECT id, ref_by FROM users WHERE id = ? LIMIT 1 FOR UPDATE", [parentId]);
      if (!parent) break;
      const rateKey = level === 0 ? "referral_commission" : "referral_commission" + level;
      const configuredRate = Number(settings[rateKey] || 0);
      const rate = Number.isFinite(configuredRate) ? Math.max(0, configuredRate) : 0;
      const commission = amount * rate / 100;
      if (commission > 0) {
        await connection.query(
          "UPDATE users SET account_bal = COALESCE(account_bal, 0) + ?, ref_bonus = COALESCE(ref_bonus, 0) + ?, updated_at = NOW() WHERE id = ?",
          [commission, commission, parentId]
        );
        await connection.query(
          "INSERT INTO tp__transactions (user, plan, amount, type, created_at, updated_at) VALUES (?, 'Credit', ?, 'Ref_bonus', NOW(), NOW())",
          [parentId, commission]
        );
      }
      parentId = Number(parent.ref_by || 0);
    }

    await connection.query(
      "UPDATE deposits SET status = 'Processed', updated_at = NOW() WHERE id = ? AND status = 'Pending'",
      [deposit.id]
    );
    await connection.query(
      "INSERT INTO notifications (user_id, admin_id, title, message, type, is_read, created_at, updated_at) VALUES (?, NULL, 'Deposit successful', ?, 'success', 0, NOW(), NOW())",
      [userId, "Your card deposit of " + amount + " has been confirmed and credited to your account."]
    );
    await connection.commit();
    try {
      await sendDepositStatusEmail({
        to: user.email,
        name: user.name,
        amount,
        currency: user.currency || settings.currency || "",
        reference: paymentIntent.id,
        siteName: settings.site_name || "Broker"
      });
      if (settings.contact_email) {
        await sendDepositStatusEmail({
          to: settings.contact_email,
          name: user.name,
          amount,
          currency: user.currency || settings.currency || "",
          reference: paymentIntent.id,
          siteName: settings.site_name || "Broker",
          forAdmin: true
        });
      }
    } catch (mailError) {
      console.error("Stripe deposit confirmation email failed:", mailError.message);
    }
    return { alreadyProcessed: false, depositId: deposit.id };
  } catch (error) {
    try { await connection.rollback(); } catch {}
    throw error;
  } finally {
    connection.release();
  }
}
