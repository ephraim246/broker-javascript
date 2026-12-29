import { randomUUID } from "node:crypto";
import { getPool } from "../database/pool.js";
import { sendDepositStatusEmail } from "../services/mailer.js";

const API = "https://api.flutterwave.com/v3";

async function flutterwaveSecretKey() {
  if (process.env.FLW_SECRET_KEY) return process.env.FLW_SECRET_KEY;
  const [[settings]] = await getPool().query("SELECT flw_secret_key FROM settings_conts WHERE id = 1 LIMIT 1");
  return settings?.flw_secret_key || "";
}

function baseUrl(req) {
  return String(process.env.APP_URL || req.protocol + "://" + req.get("host")).replace(/\/$/, "");
}

function fail(req, res, message) {
  if (req.session) req.session.flash = { message };
  return res.redirect("/dashboard/payment");
}

export async function startFlutterwavePayment(req, res, next) {
  try {
    const amount = Number(req.body.amount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 100000000) {
      return fail(req, res, "Enter a valid deposit amount.");
    }
    const secretKey = await flutterwaveSecretKey();
    if (!secretKey) throw new Error("Flutterwave is not configured. Save the secret key in Admin > Payment Settings or set FLW_SECRET_KEY.");

    const [[user]] = await getPool().query(
      "SELECT id, name, email, phone FROM users WHERE id = ? LIMIT 1",
      [req.user.id]
    );
    const [[settings]] = await getPool().query(
      "SELECT * FROM settings WHERE id = 1 LIMIT 1"
    );
    if (!user || !settings) throw new Error("User or platform settings could not be loaded.");

    const reference = "flw_" + randomUUID().replace(/-/g, "");
    const currency = String(settings.scurrency || settings.s_currency || "NGN").toUpperCase();
    const response = await fetch(API + "/payments", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + secretKey,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        tx_ref: reference,
        amount,
        currency,
        payment_options: "card,banktransfer",
        redirect_url: baseUrl(req) + "/rave/callback",
        customer: { email: user.email, phonenumber: user.phone || "", name: user.name || user.email },
        customizations: { title: "Deposit", description: "Funding account balance" },
        meta: { user_id: user.id, requested_amount: amount, platform: "broker-javascript" }
      }),
      signal: AbortSignal.timeout(15000)
    });
    const body = await response.json().catch(function () { return {}; });
    if (!response.ok || body.status !== "success" || !body.data?.link) {
      throw new Error(body.message || "Flutterwave could not initialize this payment.");
    }
    return res.redirect(body.data.link);
  } catch (error) {
    return next(error);
  }
}

export async function handleFlutterwaveCallback(req, res, next) {
  const transactionId = String(req.query.transaction_id || "").trim();
  const returnedStatus = String(req.query.status || "").toLowerCase();
  if (returnedStatus !== "successful" || !/^\d+$/.test(transactionId)) {
    return fail(req, res, "Flutterwave payment was not completed.");
  }
  try {
    const secretKey = await flutterwaveSecretKey();
    if (!secretKey) throw new Error("Flutterwave is not configured.");
    const response = await fetch(API + "/transactions/" + encodeURIComponent(transactionId) + "/verify", {
      headers: { Authorization: "Bearer " + secretKey, Accept: "application/json" },
      signal: AbortSignal.timeout(15000)
    });
    const body = await response.json().catch(function () { return {}; });
    const payment = body.data;
    if (!response.ok || body.status !== "success" || payment?.status !== "successful") {
      return fail(req, res, "Flutterwave could not verify a successful payment.");
    }

    const userId = Number(payment.meta?.user_id);
    const amount = Number(payment.amount);
    const requestedAmount = Number(payment.meta?.requested_amount);
    const reference = String(payment.tx_ref || "");
    const [[settings]] = await getPool().query(
      "SELECT * FROM settings WHERE id = 1 LIMIT 1"
    );
    if (!settings || !Number.isSafeInteger(userId) || userId <= 0 ||
        !Number.isFinite(amount) || amount <= 0 || !Number.isFinite(requestedAmount) || Math.abs(amount - requestedAmount) > 0.01 || !reference.startsWith("flw_") ||
        String(payment.currency || "").toUpperCase() !== String(settings.scurrency || settings.s_currency || "NGN").toUpperCase() ||
        String(payment.customer?.email || "").trim() === "") {
      throw new Error("Verified Flutterwave payment details are invalid.");
    }

    const connection = await getPool().getConnection();
    const lockName = "flutterwave:" + reference;
    let lockAcquired = false;
    try {
      const [[lockResult]] = await connection.query("SELECT GET_LOCK(?, 15) AS acquired", [lockName]);
      lockAcquired = Number(lockResult?.acquired) === 1;
      if (!lockAcquired) {
        throw new Error("This Flutterwave payment is being processed. Please retry shortly.");
      }
      await connection.beginTransaction();
      const [[already]] = await connection.query(
        "SELECT id FROM deposits WHERE txn_id = ? LIMIT 1 FOR UPDATE",
        [reference]
      );
      if (already) {
        await connection.commit();
        req.session.depositResult = { status: "Successful", amount, currency: payment.currency, reference, message: "This payment has already been credited." };
        return res.redirect("/dashboard/deposit-success");
      }

      const [[user]] = await connection.query(
        "SELECT id, email, account_bal, bonus, ref_by FROM users WHERE id = ? FOR UPDATE",
        [userId]
      );
      if (!user || String(user.email).toLowerCase() !== String(payment.customer.email).toLowerCase()) {
        throw new Error("The verified payment does not match a platform user.");
      }
      const bonus = amount * Number(settings.deposit_bonus || 0) / 100;
      await connection.query(
        "INSERT INTO deposits (amount, txn_id, payment_mode, status, proof, plan, user, created_at, updated_at) VALUES (?, ?, 'Flutterwave', 'Processed', 'Credit Card', '0', ?, NOW(), NOW())",
        [amount, reference, user.id]
      );
      await connection.query(
        "UPDATE users SET account_bal = COALESCE(account_bal,0) + ?, bonus = COALESCE(bonus,0) + ?, cstatus = 'Customer', updated_at = NOW() WHERE id = ?",
        [amount + bonus, bonus, user.id]
      );
      if (bonus > 0) {
        await connection.query(
          "INSERT INTO tp__transactions (user, plan, amount, type, created_at, updated_at) VALUES (?, ?, ?, 'Bonus', NOW(), NOW())",
          [user.id, "Deposit Bonus for " + (settings.currency || "") + amount + " deposited", bonus]
        );
      }

      if (user.ref_by) {
        const directCommission = amount * Number(settings.referral_commission || 0) / 100;
        if (directCommission > 0) {
          await connection.query(
            "UPDATE users SET account_bal = COALESCE(account_bal,0) + ?, ref_bonus = COALESCE(ref_bonus,0) + ?, updated_at = NOW() WHERE id = ?",
            [directCommission, directCommission, user.ref_by]
          );
          await connection.query(
            "INSERT INTO tp__transactions (user, plan, amount, type, created_at, updated_at) VALUES (?, 'Credit', ?, 'Ref_bonus', NOW(), NOW())",
            [user.ref_by, directCommission]
          );
        }

        let parent = Number(user.ref_by);
        const seen = new Set([Number(user.id), parent]);
        for (let level = 1; level <= 5 && parent; level++) {
          const [[ancestor]] = await connection.query(
            "SELECT id, ref_by FROM users WHERE id = ? LIMIT 1",
            [parent]
          );
          if (!ancestor?.ref_by || seen.has(Number(ancestor.ref_by))) break;
          const ancestorId = Number(ancestor.ref_by);
          seen.add(ancestorId);
          const reward = amount * Number(settings["referral_commission" + level] || 0) / 100;
          if (reward > 0) {
            await connection.query(
              "UPDATE users SET account_bal = COALESCE(account_bal,0) + ?, ref_bonus = COALESCE(ref_bonus,0) + ?, updated_at = NOW() WHERE id = ?",
              [reward, reward, ancestorId]
            );
            await connection.query(
              "INSERT INTO tp__transactions (user, plan, amount, type, created_at, updated_at) VALUES (?, 'Credit', ?, 'Ref_bonus', NOW(), NOW())",
              [ancestorId, reward]
            );
          }
          parent = ancestorId;
        }
      }
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      if (lockAcquired) {
        try {
          await connection.query("SELECT RELEASE_LOCK(?)", [lockName]);
        } catch (lockError) {
          // The connection is released below; MySQL also releases named locks on disconnect.
        }
      }
      connection.release();
    }

    const [[owner]] = await getPool().query("SELECT name,email,currency FROM users WHERE id=? LIMIT 1", [userId]);
    if (owner?.email) {
      try {
        await sendDepositStatusEmail({ to: owner.email, name: owner.name, amount, currency: owner.currency || settings.currency || "", reference, siteName: settings.site_name || "Broker" });
        if (settings.contact_email) await sendDepositStatusEmail({ to: settings.contact_email, name: owner.name, amount, currency: owner.currency || settings.currency || "", reference, siteName: settings.site_name || "Broker", forAdmin: true });
      } catch (mailError) {
        console.error("Flutterwave deposit confirmation email failed:", mailError.message);
      }
    }
    req.session.depositResult = { status: "Successful", amount, currency: payment.currency, reference, message: "Your Flutterwave payment was verified and credited to your account." };
    return res.redirect("/dashboard/deposit-success");
  } catch (error) {
    return next(error);
  }
}
