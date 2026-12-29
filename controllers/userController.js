import { getPool } from "../database/pool.js";
import { ensureCryptoAccount } from "./exchangeController.js";
import { listBrowserSessions } from "./browserSessionController.js";

async function getRows(sql, params = []) {
  const [rows] = await getPool().query(sql, params);
  return rows;
}

let cachedBtcUsdPrice = null;
let cachedBtcUsdAt = 0;

async function getBitcoinUsdPrice() {
  const now = Date.now();
  if (cachedBtcUsdPrice && now - cachedBtcUsdAt < 5 * 60 * 1000) {
    return cachedBtcUsdPrice;
  }

  const providers = [
    async function () {
      const response = await fetch("https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd", {
        signal: AbortSignal.timeout(5000)
      });
      if (!response.ok) return null;
      const data = await response.json();
      return data?.bitcoin?.usd;
    },
    async function () {
      const response = await fetch("https://min-api.cryptocompare.com/data/price?fsym=BTC&tsyms=USD", {
        signal: AbortSignal.timeout(5000)
      });
      if (!response.ok) return null;
      const data = await response.json();
      return data?.USD;
    }
  ];

  for (const getQuote of providers) {
    try {
      const quote = Number(await getQuote());
      if (Number.isFinite(quote) && quote > 0) {
        cachedBtcUsdPrice = quote;
        cachedBtcUsdAt = now;
        return quote;
      }
    } catch (error) {
      // Try the next provider; a quote outage must not break the dashboard.
    }
  }

  // Keep the last valid quote rather than treating a failed request as zero.
  return cachedBtcUsdPrice;
}

export async function dashboard(req, res, next) {
  const btcUsdPrice = await getBitcoinUsdPrice();
  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    const userId = req.user.id;
    const [[settings]] = await connection.query("SELECT * FROM settings WHERE id = 1 LIMIT 1");
    const [[user]] = await connection.query("SELECT * FROM users WHERE id = ? FOR UPDATE", [userId]);
    if (!user) throw new Error("User account was not found.");

    if (!user.ref_link) {
      const refLink = (settings?.site_address || "") + "/ref/" + user.username;
      await connection.query("UPDATE users SET ref_link = ? WHERE id = ?", [refLink, userId]);
      user.ref_link = refLink;
    }

    const signupBonus = Number(settings?.signup_bonus || 0);
    if (user.signup_bonus !== "received" && signupBonus > 0) {
      await connection.query(
        "UPDATE users SET bonus = COALESCE(bonus,0) + ?, account_bal = COALESCE(account_bal,0) + ?, signup_bonus = 'received' WHERE id = ?",
        [signupBonus, signupBonus, userId]
      );
      await connection.query(
        "INSERT INTO tp__transactions (user, plan, amount, type, created_at, updated_at) VALUES (?, ?, ?, ?, NOW(), NOW())",
        [userId, "SignUp Bonus", signupBonus, "Bonus"]
      );
      user.account_bal = Number(user.account_bal || 0) + signupBonus;
      user.bonus = Number(user.bonus || 0) + signupBonus;
      user.signup_bonus = "received";
    }

    await ensureCryptoAccount(connection, userId);
    const btcBalance = btcUsdPrice ? Number(user.account_bal || 0) / btcUsdPrice : null;
    const [[deposit]] = await connection.query("SELECT COALESCE(SUM(amount),0) AS total FROM deposits WHERE user = ? AND status = 'Processed'", [userId]);
    const [[withdrawal]] = await connection.query("SELECT COALESCE(SUM(amount),0) AS total FROM withdrawals WHERE user = ? AND status = 'Processed'", [userId]);
    const [[membership]] = user.mem_plan_id ? await connection.query("SELECT * FROM mem_plans WHERE id = ? LIMIT 1", [user.mem_plan_id]) : [[null]];
    const [[tradingAccounts]] = await connection.query("SELECT COUNT(*) AS total FROM mt4_details WHERE client_id = ?", [userId]);
    const [history] = await connection.query("SELECT * FROM tp__transactions WHERE user = ? AND type IN ('Sell','Buy','WIN','LOSE') ORDER BY id DESC LIMIT 5", [userId]);
    const [memberships] = await connection.query("SELECT * FROM mem_plans");
    await connection.commit();

    res.render("user/dashboard", {
      title: "Account Dashboard",
      settings,
      user,
      deposited: Number(deposit.total || 0),
      btcBalance,
      mem_plan: membership || null,
      total_withdrawal: Number(withdrawal.total || 0),
      trading_accounts: Number(tradingAccounts.total || 0),
      t_history: history,
      memberships
    });
  } catch (error) {
    await connection.rollback();
    next(error);
  } finally {
    connection.release();
  }
}

export function page(view, title, query) {
  return async function (req, res, next) {
    try {
      const data = query ? await query(req) : {};
      res.render(view, { title, ...data });
    } catch (error) {
      next(error);
    }
  };
}

export async function profilePage(req, res, next) {
  try {
    const [methods] = await getPool().query(
      "SELECT status, name FROM wdmethods WHERE (type = 'withdrawal' OR type = 'both') AND name IN ('Bitcoin','Ethereum','Litecoin','Bank Transfer','USDT')"
    );
    const browserSessions = await listBrowserSessions(req.user.id, req.sessionID);
    res.render("user/profile", { title: "Profile", userinfo: req.user, methods, currencies: [], browserSessions });
  } catch (error) { next(error); }
}

export async function depositsPage(req, res, next) {
  try {
    const userId = req.user.id;
    // Temporarily hide online card gateways until the owner enables them again.
    const [dmethods] = await getPool().query(
      "SELECT * FROM wdmethods WHERE (type = 'deposit' OR type = 'both') AND status = 'enabled' AND LOWER(TRIM(name)) NOT IN ('paypal', 'credit card', 'stripe') ORDER BY id DESC"
    );
    const [deposits] = await getPool().query("SELECT * FROM deposits WHERE user = ? ORDER BY id DESC", [userId]);
    const [[sum]] = await getPool().query("SELECT COALESCE(SUM(amount),0) AS total FROM deposits WHERE user = ? AND status = 'Processed'", [userId]);
    res.render("user/deposits", { title: "Fund your account", dmethods, deposits, deposited: Number(sum.total || 0) });
  } catch (error) { next(error); }
}

export async function tradingHistoryPage(req, res, next) {
  try {
    const [t_history] = await getPool().query("SELECT * FROM tp__transactions WHERE user = ? AND type IN ('Sell','Buy','WIN','LOSE') ORDER BY id DESC LIMIT 15", [req.user.id]);
    res.render("user/thistory", { title: "Trading History", t_history });
  } catch (error) { next(error); }
}

export async function accountHistoryPage(req, res, next) {
  try {
    const [t_history] = await getPool().query("SELECT * FROM tp__transactions WHERE user = ? ORDER BY id DESC", [req.user.id]);
    const [withdrawals] = await getPool().query("SELECT * FROM withdrawals WHERE user = ? ORDER BY id DESC", [req.user.id]);
    const [deposits] = await getPool().query("SELECT * FROM deposits WHERE user = ? ORDER BY id DESC", [req.user.id]);
    res.render("user/transactions", { title: "Account Transactions History", t_history, withdrawals, deposits });
  } catch (error) { next(error); }
}
