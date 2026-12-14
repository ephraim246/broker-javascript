import { getPool } from "../database/pool.js";

const fallbackUsd = { btc:45000, eth:3000, usdt:1, bnb:300, ada:0.5, bat:0.25, xrp:0.6, ltc:100, bch:250, link:15, xlm:0.1, aave:100 };
const allowed = new Set(Object.keys(fallbackUsd));

async function setting(pool) {
  const [[row]] = await pool.query("SELECT * FROM settings_conts WHERE id = 1 LIMIT 1");
  return row || {};
}
export async function ensureCryptoAccount(connection, userId) {
  let [[account]] = await connection.query("SELECT * FROM crypto_accounts WHERE user_id = ? FOR UPDATE", [userId]);
  if (!account) {
    // Match the columns actually installed by the Laravel migration. Some deployments
    // have extra coins, so include only known wallet columns present in that database.
    const [schemaColumns] = await connection.query("SHOW COLUMNS FROM crypto_accounts");
    const available = new Set(schemaColumns.map(function (column) { return column.Field; }));
    if (!available.has("user_id")) throw new Error("crypto_accounts is missing its user_id column.");
    const walletColumns = ["btc", "eth", "ltc", "xrp", "link", "bat", "aave", "usdt", "xlm", "bch", "bnb", "ada"]
      .filter(function (column) { return available.has(column); });
    const columns = ["user_id", ...walletColumns, "created_at", "updated_at"];
    const values = ["?", ...walletColumns.map(function () { return "0"; }), "NOW()", "NOW()"];
    await connection.query(
      "INSERT INTO crypto_accounts (" + columns.join(", ") + ") VALUES (" + values.join(", ") + ")",
      [userId]
    );
    [[account]] = await connection.query("SELECT * FROM crypto_accounts WHERE user_id = ? FOR UPDATE", [userId]);
  }
  return account;
}
async function usdRate(pool, coin) {
  if (coin === "usd") return 1;
  const [[instrument]] = await pool.query(
    "SELECT price FROM instruments WHERE type = 'crypto' AND (LOWER(symbol) = ? OR LOWER(symbol) LIKE ? OR LOWER(name) = ?) AND price > 0 ORDER BY updated_at DESC LIMIT 1",
    [coin, coin + "/%", coin]
  );
  return Number(instrument?.price || fallbackUsd[coin] || 0);
}
async function feeRate(pool) {
  const row = await setting(pool);
  return Number(row.fee || 0);
}
async function calculate(pool, base, quote, amount) {
  const feePercentage = await feeRate(pool);
  const fee = amount * feePercentage / 100;
  const net = amount - fee;
  if (base === quote) throw new Error("Source and destination currencies cannot be the same.");
  if (base === "usd" && quote === "usdt" || base === "usdt" && quote === "usd") {
    return { quantity: Number(net.toFixed(8)), fee, feePercentage, rate: 1, source: "fixed" };
  }
  const baseRate = await usdRate(pool, base);
  const quoteRate = await usdRate(pool, quote);
  if (!baseRate || !quoteRate) throw new Error("Unable to obtain an exchange rate. Please try again later.");
  const rate = baseRate / quoteRate;
  return { quantity: Number((net * rate).toFixed(8)), fee, feePercentage, rate, source: "database_or_fallback" };
}

export async function assetBalancePage(req, res, next) {
  try {
    const pool = getPool();
    const settings = await setting(pool);
    if (["0", "false", "off", "disabled"].includes(String(settings.use_crypto_feature ?? "").trim().toLowerCase())) {
      return res.status(404).render("errors/404", { title: "Not found" });
    }
    const connection = await pool.getConnection();
    let cbalance;
    try { cbalance = await ensureCryptoAccount(connection, req.user.id); }
    finally { connection.release(); }
    const [[user]] = await pool.query("SELECT * FROM users WHERE id = ? LIMIT 1", [req.user.id]);
    const cryptoRates = { btc: 45000, eth: 3000, usdt: 1, ltc: 100, xrp: 0.6, bnb: 300, ada: 0.5, link: 15, aave: 100, bch: 250, xlm: 0.1 };
    return res.render("user.asset", { title: "Exchange currency", cbalance, user: user || req.user, moresettings: settings, cryptoRates });
  } catch (error) { next(error); }
}

export async function swapHistory(req, res, next) {
  try {
    const pool = getPool();
    const [columns] = await pool.query("SHOW COLUMNS FROM crypto_records LIKE 'user_id'");
    if (!columns.length) {
      return res.render("user/crypto-transaction", { title: "Swapping History", transactions: [], migrationRequired: true });
    }
    const [transactions] = await pool.query(
      "SELECT * FROM crypto_records WHERE user_id = ? ORDER BY id DESC LIMIT 100",
      [req.user.id]
    );
    return res.render("user/crypto-transaction", { title: "Swapping History", transactions, migrationRequired: false });
  } catch (error) { next(error); }
}

export async function assetPrice(req, res, next) {
  try {
    const base = String(req.params.base || "").toLowerCase();
    const quote = String(req.params.quote || "").toLowerCase();
    const amount = Number(req.params.amount);
    if (!(allowed.has(base) || base === "usd") || !(allowed.has(quote) || quote === "usd") || !Number.isFinite(amount) || amount <= 0) {
      return res.json({ status: 400, message: "Invalid currency or amount." });
    }
    const result = await calculate(getPool(), base, quote, amount);
    return res.json({ status: 200, data: result.quantity, fee: Number(result.fee.toFixed(8)), fee_percentage: result.feePercentage, exchange_rate: Number(result.rate.toFixed(8)), price_source: result.source });
  } catch (error) {
    if (error.message.includes("same") || error.message.includes("rate")) return res.json({ status: 400, message: error.message });
    next(error);
  }
}

export async function exchangeCurrencies(req, res, next) {
  const source = String(req.body.source || "").toLowerCase();
  const destination = String(req.body.destination || "").toLowerCase();
  const amount = Number(req.body.amount);
  const requestedQuantity = Number(req.body.quantity);
  if (!(allowed.has(source) || source === "usd") || !(allowed.has(destination) || destination === "usd") || source === destination || !Number.isFinite(amount) || amount <= 0 || !Number.isFinite(requestedQuantity) || requestedQuantity <= 0) {
    return res.status(400).json({ status: 400, message: "Invalid exchange details." });
  }
  const pool = getPool();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [historyOwnerColumn] = await connection.query("SHOW COLUMNS FROM crypto_records LIKE 'user_id'");
    if (!historyOwnerColumn.length) {
      await connection.rollback();
      return res.status(503).json({ status: 503, message: "Exchange history needs the database update first. Ask the administrator to apply database/migrations/20261214_add_user_id_to_crypto_records.sql." });
    }
    const [[user]] = await connection.query("SELECT id, account_bal FROM users WHERE id = ? FOR UPDATE", [req.user.id]);
    const account = await ensureCryptoAccount(connection, req.user.id);
    const columns = new Set(Object.keys(account));
    if (source !== "usd" && !columns.has(source) || destination !== "usd" && !columns.has(destination)) {
      await connection.rollback();
      return res.status(400).json({ status: 400, message: "This currency wallet is not available in the current crypto_accounts database schema." });
    }
    // Recalculate on the server; never trust the browser's submitted quantity.
    const result = await calculate(pool, source, destination, amount);
    const quantity = result.quantity;
    if (Math.abs(quantity - requestedQuantity) > Math.max(0.00000001, quantity * 0.0001)) {
      await connection.rollback();
      return res.status(400).json({ status: 400, message: "The quoted exchange amount has changed. Refresh the quote and try again." });
    }
    if (source === "usd") {
      if (Number(user.account_bal || 0) < amount) {
        await connection.rollback();
        return res.json({ status: 400, message: "Insufficient funds in your USD account. Available: " + Number(user.account_bal || 0).toFixed(2) });
      }
      await connection.query("UPDATE users SET account_bal = account_bal - ?, updated_at = NOW() WHERE id = ?", [amount, user.id]);
    } else {
      const available = Number(account[source] || 0);
      if (available < amount) {
        await connection.rollback();
        return res.json({ status: 400, message: "Insufficient funds in your " + source.toUpperCase() + " account. Available: " + available.toFixed(8) });
      }
      await connection.query("UPDATE crypto_accounts SET `" + source + "` = `" + source + "` - ?, updated_at = NOW() WHERE user_id = ?", [amount, user.id]);
    }
    if (destination === "usd") {
      await connection.query("UPDATE users SET account_bal = account_bal + ?, updated_at = NOW() WHERE id = ?", [quantity, user.id]);
    } else {
      await connection.query("UPDATE crypto_accounts SET `" + destination + "` = `" + destination + "` + ?, updated_at = NOW() WHERE user_id = ?", [quantity, user.id]);
    }
    await connection.query("INSERT INTO crypto_records (user_id, source, dest, amount, quantity, created_at, updated_at) VALUES (?, ?, ?, ?, ?, NOW(), NOW())", [req.user.id, source.toUpperCase(), destination.toUpperCase(), amount, quantity]);
    await connection.commit();
    return res.json({ status: 200, success: "Exchange completed successfully! Your balances are being refreshed." });
  } catch (error) {
    try { await connection.rollback(); } catch {}
    next(error);
  } finally { connection.release(); }
}

export async function cryptoBalance(req, res, next) {
  try {
    const coin = String(req.params.coin || "").toLowerCase();
    if (!allowed.has(coin)) return res.status(400).json({ status: 400, message: "Unsupported currency." });
    const pool = getPool();
    const connection = await pool.getConnection();
    let account;
    try { account = await ensureCryptoAccount(connection, req.user.id); }
    finally { connection.release(); }
    const balance = Number(account[coin] || 0);
    const rate = await usdRate(pool, coin);
    const usdValue = balance * rate;
    const [[settings]] = await pool.query("SELECT s_currency FROM settings WHERE id = 1 LIMIT 1");
    const cont = await setting(pool);
    const displayRate = Number(cont.currency_rate || 1);
    const value = settings?.s_currency === "USD" ? usdValue : usdValue * displayRate;
    return res.json({ data: Math.round(value).toLocaleString("en-US"), status: 200 });
  } catch (error) { next(error); }
}
