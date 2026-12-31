import { isWithdrawalOtpValid } from "../services/withdrawalAccounting.js";
import { loginAttemptKey, loginThrottleStatus, recordFailedLogin } from "../services/loginRateLimiter.js";
import { createHash, randomBytes, randomInt } from "node:crypto";
import { getPool } from "../database/pool.js";
import { createCoinPaymentsWithdrawal } from "../services/coinpayments.js";
import { sendUserNotificationEmail } from "../services/mailer.js";


function message(req, key, value) {
  req.session.flash = { [key]: value };
}

export async function requestWithdrawalOtp(req, res, next) {
  try {
    const [rows] = await getPool().query(
      "SELECT id, name, email, sendotpemail FROM users WHERE id = ? LIMIT 1",
      [req.user.id]
    );
    const user = rows[0];
    if (!user) {
      if (req.get("accept")?.includes("application/json")) return res.status(404).json({ success: false, message: "Your account could not be found." });
      message(req, "message", "Your account could not be found.");
      return res.redirect("/dashboard/withdraw-funds");
    }
    const [[withdrawalStatus]] = await getPool().query("SELECT withdrawal_enabled FROM users WHERE id = ? LIMIT 1", [req.user.id]);
    if (withdrawalStatus && Number(withdrawalStatus.withdrawal_enabled) === 0) {
      if (req.get("accept")?.includes("application/json")) return res.status(403).json({ success: false, message: "Withdrawals are currently disabled for your account. Please contact support." });
      message(req, "message", "Withdrawals are currently disabled for your account. Please contact support.");
      return res.redirect("/dashboard/withdraw-funds");
    }
    const otpAttemptKey = loginAttemptKey("withdrawal-otp:" + req.user.id, req.ip);
    const otpThrottle = loginThrottleStatus(otpAttemptKey);
    if (!otpThrottle.allowed) {
      const throttleMessage = "Too many OTP requests. Please try again in " + otpThrottle.retryAfterSeconds + " seconds.";
      if (req.get("accept")?.includes("application/json")) return res.status(429).json({ success: false, message: throttleMessage });
      message(req, "message", throttleMessage);
      return res.redirect("/dashboard/withdraw-funds");
    }
    recordFailedLogin(otpAttemptKey);

    // Use a six-digit numeric OTP so it matches the code format sent to users by email.
    const code = String(randomInt(0, 1000000)).padStart(6, "0");

    await getPool().query(
      "UPDATE users SET emailcode = ?, withdrawotp = ?, updated_at = NOW() WHERE id = ?",
      [code, code, user.id]
    );
    req.session.withdrawalOtpExpiresAt = Date.now() + 5 * 60 * 1000;

    if (process.env.NODE_ENV !== "production") {
      delete req.session.withdrawalLocalOtp;
      console.log("[LOCAL WITHDRAWAL OTP] User ID:", user.id, "| Email:", user.email, "| OTP:", code, "| Expires in: 5 minutes");
      message(req, "success", "A withdrawal verification code has been generated. Check the server terminal in local development.");
    } else {
      await sendUserNotificationEmail({
        to: user.email,
        name: user.name,
        subject: "OTP Request",
        message: "You have initiated a withdrawal request. Use this OTP to complete your request: " + code
      });
      message(req, "success", "Your withdrawal OTP has been sent to your email.");
    }
    return req.session.save((sessionError) => {
      if (sessionError) return next(sessionError);
      if (req.get("accept")?.includes("application/json")) {
        return res.json({ success: true, message: process.env.NODE_ENV !== "production" ? "A verification code has been generated. Check the server terminal." : "The OTP has been sent to your registered email address." });
      }
      return res.redirect("/dashboard/withdraw-funds");
    });
  } catch (error) {
    console.error("Withdrawal OTP request failed:", error);
    if (req.get("accept")?.includes("application/json")) {
      return res.status(500).json({ success: false, message: process.env.NODE_ENV === "production" ? "We could not send your withdrawal OTP. Please check your email settings or contact support." : "Withdrawal OTP could not be generated: " + error.message });
    }
    next(error);
  }
}

export async function verifyWithdrawalOtp(req, res, next) {
  try {
    const [[user]] = await getPool().query("SELECT emailcode FROM users WHERE id = ? LIMIT 1", [req.user.id]);
    const valid = user && isWithdrawalOtpValid({ expected: user.emailcode, supplied: req.body.otpcode, expiresAt: req.session.withdrawalOtpExpiresAt });
    if (!valid) return res.status(400).json({ success: false, message: "The email OTP is incorrect or has expired. Please try again." });
    req.session.withdrawalOtpVerified = true;
    req.session.withdrawalTaskCodeAvailableAt = Date.now() + 60 * 1000;
    return req.session.save((error) => {
      if (error) return next(error);
      return res.json({ success: true, message: "Email code verified. Please wait five minutes while the security check completes." });
    });
  } catch (error) { next(error); }
}

export async function verifyWithdrawalCode(req, res, next) {
  try {
    const [settingsRows] = await getPool().query("SELECT contact_email FROM settings WHERE id = 1 LIMIT 1");
    const [users] = await getPool().query("SELECT id, user_withdrawalcode FROM users WHERE id = ? LIMIT 1", [req.user.id]);
    const user = users[0];
    if (!user || !String(req.body.withdrawal_code || "").trim() || String(req.body.withdrawal_code).trim() !== String(user.user_withdrawalcode || "").trim()) {
      message(req, "message", "Withdrawal Code is incorrect. Please contact " + (settingsRows[0]?.contact_email || "support") + " for assistance.");
      return res.redirect("/dashboard/withdraw-funds");
    }
    await getPool().query("UPDATE users SET withdrawal_code = 'off' WHERE id = ?", [req.user.id]);
    message(req, "success", "Withdrawal Code is correct. You can now continue with your withdrawal transaction.");
    return res.redirect("/dashboard/withdraw-funds");
  } catch (error) { next(error); }
}

export async function completeWithdrawal(req, res, next) {
  const connection = await getPool().getConnection();
  try {
    const amount = Number(req.body.amount);
    const methodName = String(req.body.method || "").trim();
    if (!Number.isFinite(amount) || amount <= 0 || !methodName) {
      message(req, "message", "Enter a valid withdrawal amount and payment method.");
      return res.redirect("/dashboard/withdraw-funds");
    }

    await connection.beginTransaction();
    const [[user]] = await connection.query("SELECT * FROM users WHERE id = ? FOR UPDATE", [req.user.id]);
    const [[settings]] = await connection.query("SELECT * FROM settings WHERE id = 1 LIMIT 1");
    const [[method]] = await connection.query("SELECT * FROM wdmethods WHERE name = ? AND (type = 'withdrawal' OR type = 'both') AND status = 'enabled' LIMIT 1", [methodName]);

    if (!user || !method || !settings) {
      await connection.rollback();
      message(req, "message", "The selected withdrawal method is unavailable.");
      return res.redirect("/dashboard/withdrawals");
    }


    if (Number(user.withdrawal_enabled) === 0) {
      await connection.rollback();
      message(req, "message", "Withdrawals are currently disabled for your account. Please contact support.");
      return res.redirect("/dashboard/withdraw-funds");
    }
    if (settings.enable_kyc === "yes" && user.account_verify !== "Verified") {
      await connection.rollback();
      message(req, "message", "Your account must be verified before you can make a withdrawal.");
      return res.redirect("/dashboard/withdraw-funds");
    }
    if (!req.session.withdrawalOtpVerified || !isWithdrawalOtpValid({
      expected: user.emailcode,
      supplied: req.body.otpcode,
      expiresAt: req.session.withdrawalOtpExpiresAt
    })) {
      await connection.rollback();
      message(req, "message", "OTP is incorrect. Please recheck the code.");
      return res.redirect("/dashboard/withdraw-funds");
    }

    if (!req.session.withdrawalTaskCodeAvailableAt || Date.now() < req.session.withdrawalTaskCodeAvailableAt) {
      await connection.rollback();
      message(req, "message", "Please wait for the one-minute security check to finish before entering your Task Code.");
      return res.redirect("/dashboard/withdraw-funds");
    }

    const taskCode = String(req.body.taskcode || "").trim().toUpperCase();
    if (!taskCode) {
      await connection.rollback();
      message(req, "message", "Enter the Task Code provided by the administrator.");
      return res.redirect("/dashboard/withdraw-funds");
    }
    const validTaskCode = String(user.task_code || "").trim();
    if (!validTaskCode || taskCode !== validTaskCode) {
      await connection.rollback();
      message(req, "message", "Task Code is invalid, expired, or has already been used.");
      return res.redirect("/dashboard/withdraw-funds");
    }

    const feeValue = Number(method.charges_amount || 0);
    const charges = method.charges_type === "percentage" ? amount * feeValue / 100 : feeValue;
    const totalDebit = amount + charges;
    const balMain = Number(user.account_bal || 0), balRoi = Number(user.roi || 0), balBonus = Number(user.bonus || 0), balRef = Number(user.ref_bonus || 0);
    const balance = balMain + balRoi + balBonus + balRef;
    if (balance < totalDebit) {
      await connection.rollback();
      message(req, "message", "Sorry, your account balance is insufficient for this request.");
      return res.redirect("/dashboard/withdraw-funds");
    }
    if (amount < Number(method.minimum || 0)) {
      await connection.rollback();
      message(req, "message", "The minimum amount you can withdraw is " + (settings.currency || "") + method.minimum + ".");
      return res.redirect("/dashboard/withdraw-funds");
    }
    if (method.maximum && Number(method.maximum) > 0 && amount > Number(method.maximum)) {
      await connection.rollback();
      message(req, "message", "The maximum amount you can withdraw using this method is " + (settings.currency || "") + method.maximum + ".");
      return res.redirect("/dashboard/withdraw-funds");
    }

    const updates = [];
    const values = [];
    let payDetails = "";
    const isCrypto = String(method.methodtype || "").toLowerCase() === "crypto" || /bitcoin|btc|ethereum|eth|litecoin|ltc|usdt|tether|crypto|tron|trx|bnb|solana|sol|usdc|doge|xrp/i.test(methodName);
    if (isCrypto) {
      const walletAddr = String(req.body.details || "").trim();
      const network = String(req.body.network || "").trim();
      if (!walletAddr || !network) {
        await connection.rollback();
        message(req, "message", "Enter your destination wallet address and network.");
        return res.redirect("/dashboard/withdraw-funds");
      }
      const col = /bitcoin|btc/i.test(methodName) ? "btc_address" : /ethereum|eth/i.test(methodName) ? "eth_address" : /litecoin|ltc/i.test(methodName) ? "ltc_address" : /usdt|tether/i.test(methodName) ? "usdt_address" : null;
      if (col) { updates.push(col + " = ?"); values.push(walletAddr); }
      payDetails = walletAddr + " (Network: " + network + ")";
    } else if (methodName === "Bank Transfer") {
      const bankName = String(req.body.bank_name || "").trim();
      const accountName = String(req.body.account_name || "").trim();
      const accountNo = String(req.body.account_no || "").trim();
      const swiftCode = String(req.body.swiftcode || "").trim();
      if (!bankName || !accountName || !accountNo) {
        await connection.rollback();
        message(req, "message", "Enter your bank name, account name, and account number.");
        return res.redirect("/dashboard/withdraw-funds");
      }
      updates.push("bank_name = ?", "account_name = ?", "account_number = ?", "swift_code = ?");
      values.push(bankName, accountName, accountNo, swiftCode);
      payDetails = JSON.stringify({ bank_name: bankName, account_name: accountName, account_number: accountNo, swift_code: swiftCode });
    } else {
      payDetails = String(req.body.details || "").trim();
      if (!payDetails) {
        await connection.rollback();
        message(req, "message", "Enter the payment details required by this method.");
        return res.redirect("/dashboard/withdraw-funds");
      }
    }

    const autoCoin = { Bitcoin: "BTC", Ethereum: "ETH", Litecoin: "LTC", USDT: "USDT.TRC20" }[methodName];
    const automaticCrypto = settings.withdrawal_option === "auto" && method.methodtype === "crypto" && Boolean(autoCoin);
    let gatewayResult = null;

    if (automaticCrypto) {
      gatewayResult = await createCoinPaymentsWithdrawal({
        amount,
        coin: autoCoin,
        address: payDetails,
        currency2: settings.s_currency,
        addTxFee: true
      });
    }

    if (settings.deduction_option === "userRequest") {
      let rem = totalDebit, dMain = Math.min(balMain, rem); rem -= dMain;
      let dRoi = Math.min(balRoi, rem); rem -= dRoi;
      let dBonus = Math.min(balBonus, rem); rem -= dBonus;
      let dRef = Math.min(balRef, rem);
      updates.push("account_bal = ?", "roi = ?", "bonus = ?", "ref_bonus = ?");
      values.push(balMain - dMain, balRoi - dRoi, balBonus - dBonus, balRef - dRef);
    }
    // A successfully submitted withdrawal consumes its email OTP in either deduction mode.
    updates.push("withdrawotp = NULL", "emailcode = NULL", "task_code = NULL");
    if (updates.length) {
      values.push(user.id);
      await connection.query("UPDATE users SET " + updates.join(", ") + ", updated_at = NOW() WHERE id = ?", values);
    }

    // CoinPayments is created with auto_confirm=0, so submission is not proof of payout.
    // Keep it pending until an administrator verifies completion in CoinPayments.
    const withdrawalStatus = "Pending";
    const withdrawalMode = automaticCrypto ? autoCoin + " CoinPayments" : methodName;
    const withdrawalTxnId = gatewayResult?.transactionId || randomBytes(12).toString("hex");
    const [created] = await connection.query(
      "INSERT INTO withdrawals (txn_id, user, amount, to_deduct, status, payment_mode, paydetails, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, NOW(), NOW())",
      [withdrawalTxnId, user.id, String(amount), String(totalDebit), withdrawalStatus, withdrawalMode, payDetails]
    );

    if (automaticCrypto) {
      await connection.query(
        "INSERT INTO cp_transactions (txn_id, item_name, type, amount_paid, user_id, status, currency1, currency2, created_at, updated_at) VALUES (?, 'Funds withdrawal', 'Withdrawal', ?, ?, ?, 'USD', ?, NOW(), NOW())",
        [gatewayResult.transactionId, String(amount), user.id, gatewayResult.status ?? "pending", autoCoin]
      );
    }

    const withdrawalId = created.insertId;
    const userNotification = automaticCrypto
      ? "Your automatic crypto withdrawal of " + (settings.currency || "") + amount + " was submitted to CoinPayments. Gateway transaction: " + gatewayResult.transactionId
      : "Your withdrawal request of " + (settings.currency || "") + amount + " has been received and is awaiting processing.";
    await connection.query(
      "INSERT INTO notifications (user_id, admin_id, title, message, type, is_read, source_id, source_type, created_at, updated_at) VALUES (?, NULL, 'Withdrawal Request Received', ?, 'withdrawal', 0, ?, ?, NOW(), NOW())",
      [user.id, userNotification, withdrawalId, "App\\Models\\Withdrawal"]
    );
    await connection.query(
      "INSERT INTO notifications (user_id, admin_id, title, message, type, is_read, source_id, source_type, created_at, updated_at) SELECT NULL, id, 'New Withdrawal Request', ?, 'withdrawal', 0, ?, ?, NOW(), NOW() FROM admins",
      ["A withdrawal request of " + (settings.currency || "") + amount + " was submitted by " + user.name + ".", withdrawalId, "App\\Models\\Withdrawal"]
    );

    await connection.commit();
    delete req.session.withdrawalOtpExpiresAt;
    delete req.session.withdrawalOtpVerified;
    delete req.session.withdrawalLocalOtp;
    const emailText = automaticCrypto
      ? "Your withdrawal request was submitted to CoinPayments. Transaction ID: " + gatewayResult.transactionId
      : "Your withdrawal request of " + (settings.currency || "") + amount + " has been received and is awaiting processing.";
    try {
      await Promise.all([
        sendUserNotificationEmail({ to: settings.contact_email, name: "Administrator", subject: "Withdrawal Request", message: user.name + " submitted a withdrawal request for " + (settings.currency || "") + amount + "." }),
        sendUserNotificationEmail({ to: user.email, name: user.name, subject: "Successful Withdrawal Request", message: emailText })
      ]);
    } catch (mailError) {
      console.error("Withdrawal request email failed:", mailError.message);
    }
    message(req, "success", automaticCrypto
      ? "Your automatic crypto withdrawal was submitted to CoinPayments. Transaction ID: " + gatewayResult.transactionId
      : "Your withdrawal request #" + withdrawalId + " has been submitted and is pending processing.");

    return req.session.save((sessionError) => {
      if (sessionError) return next(sessionError);
      if (req.get("accept")?.includes("application/json")) {
        return res.json({
          success: true,
          message: "Your withdrawal request #" + withdrawalId + " has been submitted and is pending processing.",
          redirectTo: "/dashboard/withdrawals"
        });
      }
      return res.redirect("/dashboard/withdrawals");
    });
  } catch (error) {
    try { await connection.rollback(); } catch {}
    next(error);
  } finally { connection.release(); }
}
