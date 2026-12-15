import { getPool } from "../database/pool.js";
import { decryptMt4Password } from "../services/credentialEncryption.js";
import { sendMt4SubscriptionEmail } from "../services/mailer.js";

const API = "https://app.getonlinetrader.pro/api/v1";

function flash(req, type, message) {
  req.session.flash = { [type]: message };
}

function back(req, res, type, message) {
  flash(req, type, message);
  return res.redirect("back");
}

async function provider(req, endpoint, method = "GET", data) {
  const [[settings]] = await getPool().query(
    "SELECT merchant_key FROM settings WHERE id = 1 LIMIT 1"
  );
  if (!settings?.merchant_key) {
    throw new Error("Trading provider is not configured. Add the merchant key in settings.");
  }

  const response = await fetch(API + endpoint, {
    method,
    headers: {
      accept: "application/json",
      token: settings.merchant_key,
      ...(data ? { "content-type": "application/json" } : {})
    },
    ...(data ? { body: JSON.stringify(data) } : {}),
    signal: AbortSignal.timeout(15000)
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.error) {
    const error = new Error(body.message || "Trading provider request failed.");
    error.status = response.status;
    throw error;
  }
  return body;
}

function providerMessage(body) {
  return body.message || "Trading provider updated successfully.";
}

async function sendSubscriptionStartedEmail(user, siteName) {
  if (!user?.email) return;
  const message = user.name + ", your trading account management request has been reviewed and processed. Thank you for trusting " + (siteName || "our platform") + ".";
  await sendMt4SubscriptionEmail({
    to: user.email,
    subject: "Subscription Account Started!",
    message
  });
}

async function confirmSubscriber(req, id) {
  const connection = await getPool().getConnection();
  let notification = null;
  try {
    await connection.beginTransaction();
    const [[account]] = await connection.query(
      "SELECT * FROM mt4_details WHERE id = ? FOR UPDATE", [id]
    );
    if (!account) throw new Error("Submitted trading account was not found.");

    const durationMonths = {
      Monthly: 1,
      Quaterly: 4,
      Yearly: 12
    };
    const months = durationMonths[account.duration];
    if (!months) throw new Error("Unsupported trading account duration.");

    const start = new Date();
    const end = new Date(start);
    if (account.duration === "Yearly") end.setFullYear(end.getFullYear() + 1);
    else end.setMonth(end.getMonth() + months);
    const reminder = new Date(end);
    reminder.setDate(reminder.getDate() - 10);

    await connection.query(
      "UPDATE mt4_details SET start_date = ?, end_date = ?, reminded_at = ?, status = 'Active', updated_at = NOW() WHERE id = ?",
      [start, end, reminder, id]
    );
    const [[user]] = await connection.query(
      "SELECT name, email FROM users WHERE id = ? LIMIT 1", [account.client_id]
    );
    const [[settings]] = await connection.query(
      "SELECT site_name, contact_email FROM settings WHERE id = 1 LIMIT 1"
    );
    notification = { user, siteName: settings?.site_name, adminEmail: settings?.contact_email, accountId: account.mt4_id };
    await connection.commit();
  } catch (error) {
    try { await connection.rollback(); } catch {}
    throw error;
  } finally {
    connection.release();
  }

  if (notification?.user?.email) {
    try {
      await sendSubscriptionStartedEmail(notification.user, notification.siteName);
    } catch (error) {
      console.error("Subscription activation email failed:", error.message);
    }
  }
  if (notification?.adminEmail) {
    try {
      await sendMt4SubscriptionEmail({
        to: notification.adminEmail,
        subject: "MT4 subscription activated",
        message: "The MT4 account " + notification.accountId + " for " + (notification.user?.name || "a customer") + " was activated."
      });
    } catch (error) {
      console.error("MT4 admin activation email failed:", error.message);
    }
  }
}

export async function tradingSettings(req, res, next) {
  try {
    const [profile, masters, trading, settings] = await Promise.all([
      provider(req, "/account-profile"),
      provider(req, "/master-account"),
      provider(req, "/trading-accounts"),
      provider(req, "/settings")
    ]);
    res.render("admin/subscription/trading-settings-js", {
      title: "Trading Settings",
      myaccount: profile.data || {},
      accounts: masters.data || [],
      tradingAccounts: trading.data?.data || trading.data || [],
      amountPerSlot: settings.data?.amount_per_slot || 0
    });
  } catch (error) {
    if (!/Trading provider is not configured|provider request failed|fetch failed|timed out/i.test(String(error.message || ""))) return next(error);
    req.session.flash = { message: error.message || "Trading provider is temporarily unavailable. Configure the provider and try again." };
    return res.render("admin/subscription/trading-settings-js", {
      title: "Trading Settings",
      myaccount: {},
      accounts: [],
      tradingAccounts: [],
      amountPerSlot: 0
    });
  }
}

export async function createMasterAccount(req, res, next) {
  try {
    const body = await provider(req, "/create-copytrade-account", "POST", {
      login: req.body.login,
      password: req.body.password,
      serverName: req.body.serverName,
      name: req.body.name,
      leverage: req.body.leverage,
      account_type: req.body.acntype,
      baseCurrency: req.body.currency || "USD"
    });
    return back(req, res, "success", providerMessage(body));
  } catch (error) { next(error); }
}

export async function updateMasterStrategy(req, res, next) {
  try {
    const modeCompliment = req.body.fixedRisk ?? req.body.fixedVolume ?? req.body.expression ?? "";
    const body = await provider(req, "/update-strategy", "POST", {
      mode: req.body.trademode,
      strategy_name: req.body.name,
      description: req.body.desc,
      modecompliment: modeCompliment
    });
    return back(req, res, "success", providerMessage(body));
  } catch (error) { next(error); }
}

export async function deleteMasterAccount(req, res, next) {
  try {
    const body = await provider(req, "/delete-master-account/" + encodeURIComponent(req.params.id));
    return back(req, res, "success", providerMessage(body));
  } catch (error) { next(error); }
}

export async function renewMasterAccount(req, res, next) {
  try {
    const body = await provider(req, "/renew-master-account", "POST", {
      account: req.body.account_id
    });
    return back(req, res, "success", providerMessage(body));
  } catch (error) { next(error); }
}

export async function deleteLocalSubscription(req, res, next) {
  try {
    const [result] = await getPool().query(
      "DELETE FROM mt4_details WHERE id = ?", [req.params.id]
    );
    return back(req, res, result.affectedRows ? "success" : "message",
      result.affectedRows ? "Subscription successfully deleted." : "Subscription was not found.");
  } catch (error) { next(error); }
}

export async function tradingAccounts(req, res, next) {
  try {
    const [accounts, settings, masters] = await Promise.all([
      provider(req, "/trading-accounts"),
      provider(req, "/settings"),
      provider(req, "/master-account")
    ]);
    res.render("admin/subscription/trading-accounts-js", {
      title: "Connected Trading Accounts",
      accounts: accounts.data?.data || accounts.data || [],
      amountPerSlot: settings.data?.amount_per_slot || 0,
      masters: masters.data || []
    });
  } catch (error) {
    if (!/Trading provider is not configured|provider request failed|fetch failed|timed out/i.test(String(error.message || ""))) return next(error);
    req.session.flash = { message: error.message || "Trading provider is temporarily unavailable. Configure the provider and try again." };
    return res.render("admin/subscription/trading-accounts-js", {
      title: "Connected Trading Accounts",
      accounts: [],
      amountPerSlot: 0,
      masters: []
    });
  }
}

export async function renewTradingAccount(req, res, next) {
  try {
    const body = await provider(req, "/renew-account", "POST", {
      account: req.body.account_id
    });
    return back(req, res, "success", providerMessage(body));
  } catch (error) { next(error); }
}

export async function createSubscriberAccount(req, res, next) {
  try {
    const body = await provider(req, "/create-sub-account", "POST", {
      login: req.body.login,
      password: req.body.password,
      serverName: req.body.serverName,
      name: req.body.name,
      leverage: req.body.leverage,
      account_type: req.body.acntype,
      baseCurrency: req.body.currency || "USD"
    });
    if (req.body.mt4id) await confirmSubscriber(req, req.body.mt4id);
    return back(req, res, "success", providerMessage(body));
  } catch (error) { next(error); }
}

export async function deleteSubscriberAccount(req, res, next) {
  try {
    const body = await provider(req, "/delete-sub-account/" + encodeURIComponent(req.params.id));
    return back(req, res, "success", providerMessage(body));
  } catch (error) { next(error); }
}

export async function startCopyTrade(req, res, next) {
  try {
    const body = await provider(req, "/copytrade", "POST", {
      account: req.body.subscriberid,
      master_account_id: req.body.master
    });
    return back(req, res, "success", providerMessage(body));
  } catch (error) { next(error); }
}

export async function setAccountDeployment(req, res, next) {
  try {
    const deployment = ["Deploy", "Undeploy"].includes(req.params.deployment)
      ? req.params.deployment : null;
    if (!deployment) return back(req, res, "message", "Invalid deployment action.");
    const body = await provider(req, "/deployment", "POST", {
      account: req.params.id,
      deploy_type: deployment
    });
    return back(req, res, "success", providerMessage(body));
  } catch (error) { next(error); }
}


export async function confirmLocalSubscription(req, res, next) {
  try {
    const [[account]] = await getPool().query("SELECT status FROM mt4_details WHERE id = ? LIMIT 1", [req.params.id]);
    if (!account || String(account.status || "").toLowerCase() !== "processing") {
      return back(req, res, "message", "Only a provider-processed MT4 submission can be confirmed.");
    }
    await confirmSubscriber(req, req.params.id);
    return back(req, res, "success", "Subscription account activated and the user was notified.");
  } catch (error) { next(error); }
}

export async function listSubmittedMt4(req, res, next) {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const [[count]] = await getPool().query("SELECT COUNT(*) AS total FROM mt4_details");
    const total = Number(count.total || 0);
    const pageCount = Math.max(1, Math.ceil(total / 10));
    const currentPage = Math.min(page, pageCount);
    const [subscriptions] = await getPool().query(
      "SELECT m.id, m.client_id, m.mt4_id, m.account_type, m.account_name, m.currency, m.leverage, m.server, m.duration, m.status, m.created_at, m.start_date, m.end_date, u.name AS user_name, u.email AS user_email FROM mt4_details m LEFT JOIN users u ON u.id = m.client_id ORDER BY m.id DESC LIMIT 10 OFFSET ?",
      [(currentPage - 1) * 10]
    );
    return res.render("admin/subscription/msubtrade", {
      title: "Manage submitted MT4 accounts",
      subscriptions,
      page: currentPage,
      pageCount,
      total
    });
  } catch (error) { return next(error); }
}

export async function createSubscriberAccountFromSavedMt4(req, res, next) {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) return back(req, res, "message", "Invalid MT4 account.");
  const connection = await getPool().getConnection();
  let account;
  try {
    await connection.beginTransaction();
    const [[locked]] = await connection.query("SELECT * FROM mt4_details WHERE id = ? FOR UPDATE", [id]);
    if (!locked) throw new Error("Submitted MT4 account was not found.");
    if (String(locked.status || "").toLowerCase() !== "pending") {
      await connection.rollback();
      return back(req, res, "message", "Only pending MT4 submissions can be processed.");
    }
    await connection.query("UPDATE mt4_details SET status = 'Processing', updated_at = NOW() WHERE id = ?", [id]);
    await connection.commit();
    account = locked;
  } catch (error) {
    try { await connection.rollback(); } catch {}
    return next(error);
  } finally {
    connection.release();
  }

  let password;
  let body;
  try {
    password = decryptMt4Password(account.mt4_password);
    if (!password) throw new Error("The submitted investor password is unavailable.");
  } catch (error) {
    await getPool().query(
      "UPDATE mt4_details SET status = 'Pending', updated_at = NOW() WHERE id = ? AND status = 'Processing'",
      [id]
    ).catch(function (resetError) { console.error("Could not reset MT4 submission status:", resetError.message); });
    return next(error);
  }

  try {
    body = await provider(req, "/create-sub-account", "POST", {
      login: account.mt4_id,
      password,
      serverName: account.server,
      name: account.account_name || account.mt4_id,
      leverage: account.leverage,
      account_type: account.account_type,
      baseCurrency: account.currency || "USD"
    });
  } catch (error) {
    // A definitive provider rejection is safe to retry. Network/5xx failures
    // stay in Processing so an admin can check the provider before retrying.
    if (error.status && error.status < 500) {
      await getPool().query(
        "UPDATE mt4_details SET status = 'Pending', updated_at = NOW() WHERE id = ? AND status = 'Processing'",
        [id]
      ).catch(function (resetError) { console.error("Could not reset MT4 submission status:", resetError.message); });
    }
    return next(error);
  }

  try {
    await confirmSubscriber(req, id);
    return back(req, res, "success", providerMessage(body));
  } catch (error) {
    // The provider accepted the account. Keep Processing so an admin can
    // confirm locally without accidentally creating a second provider account.
    return next(error);
  }
}
