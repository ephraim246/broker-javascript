import { getPool } from "../database/pool.js";

const STABLECOINS = [
 "USDT","USDC","BUSD","DAI","TUSD","USDD","FRAX","LUSD","USDP","GUSD",
 "USDN","USTC","USDK","USDS","FDUSD","PYUSD","SUSD","CUSD","OUSD",
 "USDC.E","USDCE","USDT.E","USDTE","TETHER","USD COIN","BINANCE USD",
 "MULTI-COLLATERAL DAI","TRUEUSD","FIRST DIGITAL USD","PAXOS STANDARD"
];

function stablecoinSql(alias = "") {
 const prefix = alias ? alias + "." : "";
 const clauses = [];
 const values = [];
 for (const symbol of STABLECOINS) {
  clauses.push(`(${prefix}symbol <> ? AND ${prefix}name NOT LIKE ?)`);
  values.push(symbol, `%${symbol}%`);
 }
 return { sql: clauses.join(" AND "), values };
}

export async function tradeMarkets(req, res, next) {
 try {
  const filter = stablecoinSql("i");
  const [instruments] = await getPool().query(
   `SELECT i.* FROM instruments i WHERE ${filter.sql} ORDER BY i.volume DESC, i.market_cap DESC`,
   filter.values
  );
  return res.render("user/trade/trade", { title: "Trading Markets", instruments });
 } catch (error) { next(error); }
}

export async function instrumentsByType(req, res, next) {
 try {
  const filter = stablecoinSql();
  const [rows] = await getPool().query(
   `SELECT * FROM instruments WHERE type = ? AND ${filter.sql} ORDER BY volume DESC, market_cap DESC`,
   [req.params.type, ...filter.values]
  );
  return res.json(rows);
 } catch (error) { next(error); }
}

export async function searchInstruments(req, res, next) {
 try {
  const filter = stablecoinSql();
  const values = [...filter.values];
  let sql = `SELECT * FROM instruments WHERE ${filter.sql}`;
  const query = String(req.query.q || "").trim();
  const type = String(req.query.type || "").trim();
  if (query) { sql += " AND (name LIKE ? OR symbol LIKE ?)"; values.push(`%${query}%`, `%${query}%`); }
  if (type && type !== "all") { sql += " AND type = ?"; values.push(type); }
  sql += " ORDER BY volume DESC, market_cap DESC";
  const [rows] = await getPool().query(sql, values);
  return res.json(rows);
 } catch (error) { next(error); }
}

function instrumentTerms(instrument) {
 const terms = new Set();
 const symbol = String(instrument.symbol || "");
 const name = String(instrument.name || "");
 const add = value => { if (value) terms.add(value); };
 [symbol, symbol.toLowerCase(), symbol.toUpperCase(), symbol.replace(/[\/ ]/g, ""),
  symbol.replace(/\//g, "-"), name, name.toLowerCase(), name.replace(/\s/g, ""),
  symbol.split("/")[0], symbol.slice(0, 3), name.slice(0, 5)].forEach(add);
 if (symbol.includes("/")) {
  const [base, quote] = symbol.split("/");
  add(base + quote); add(base + "-" + quote); add(base + " " + quote);
 }
 return [...terms].filter(Boolean);
}

async function findUserTrades(userId, instrument, status, connection = getPool(), limit = null) {
 const terms = instrumentTerms(instrument);
 const clauses = terms.flatMap(() => ["assets LIKE ?", "symbol LIKE ?"]);
 const values = terms.flatMap(term => [`%${term}%`, `%${term}%`]);
 let sql = `SELECT * FROM user_plans WHERE user = ? AND active = ? AND (${clauses.join(" OR ")}) ORDER BY created_at DESC`;
 values.unshift(userId, status);
 if (limit) sql += " LIMIT " + Math.max(1, Math.min(100, Number(limit)));
 const [rows] = await connection.query(sql, values);
 return rows;
}

export async function singleInstrument(req, res, next) {
 try {
  const [[instrument]] = await getPool().query("SELECT * FROM instruments WHERE id = ? LIMIT 1", [req.params.id]);
  if (!instrument) return res.status(404).render("errors/404", { title: "Instrument not found" });
  const [openTrades, closedTrades] = await Promise.all([
   findUserTrades(req.user.id, instrument, "yes"),
   findUserTrades(req.user.id, instrument, "expired", getPool(), 10)
  ]);
  return res.render("user/trade/single", {
   title: "Trade " + instrument.name, instrument, openTrades, closedTrades
  });
 } catch (error) { next(error); }
}

export async function monitorTrade(req, res, next) {
 try {
  const [[trade]] = await getPool().query(
   "SELECT * FROM user_plans WHERE id = ? AND user = ? LIMIT 1",
   [req.params.tradeId, req.user.id]
  );
  if (!trade) {
   req.session.flash = { message: "Trade not found or you do not have permission to view it." };
   return res.redirect("/dashboard/trade");
  }
  const [[instrument]] = await getPool().query(
   "SELECT * FROM instruments WHERE symbol = ? OR name = ? LIMIT 1",
   [trade.assets, trade.assets]
  );
  const [relatedTrades] = await getPool().query(
   "SELECT * FROM user_plans WHERE user = ? AND assets = ? AND id <> ? ORDER BY created_at DESC LIMIT 5",
   [req.user.id, trade.assets, trade.id]
  );
  const [[stats]] = await getPool().query(
   "SELECT COUNT(*) AS total_trades, SUM(active = 'expired') AS completed_trades, SUM(active = 'yes') AS active_trades, SUM(amount) AS total_invested, AVG(amount) AS avg_trade_size FROM user_plans WHERE user = ? AND assets = ?",
   [req.user.id, trade.assets]
  );
  const amount = Number(trade.amount || 0);
  const entry = Number(trade.entry_price || 0);
  const current = Number(instrument?.price || 0);
  let pnl = { current_value: amount, profit_loss: 0, return_percentage: 0, is_profit: false, status: trade.active === "yes" ? "active" : "completed" };
  if (trade.active === "yes" && entry > 0 && current > 0) {
   let change = (current - entry) / entry;
   if (String(trade.type).toLowerCase() === "sell") change *= -1;
   change *= Number(trade.leverage || 1);
   pnl.profit_loss = amount * change;
   pnl.current_value = amount + pnl.profit_loss;
   pnl.return_percentage = change * 100;
   pnl.is_profit = pnl.profit_loss > 0;
  } else if (trade.active !== "yes") {
   pnl.profit_loss = Number(trade.profit_loss ?? trade.pnl ?? 0);
   pnl.current_value = amount + pnl.profit_loss;
   pnl.return_percentage = amount > 0 ? pnl.profit_loss / amount * 100 : 0;
   pnl.is_profit = pnl.profit_loss > 0;
  }
  let timeLeft = "N/A";
  if (trade.active === "yes" && trade.expire_date) {
   const ms = new Date(trade.expire_date) - new Date();
   timeLeft = ms <= 0 ? "Expired" : Math.ceil(ms / 60000) + " minutes";
  }
  return res.render("user/trade/monitor", {
   title: "Monitor Trade - " + trade.assets, trade, instrument, relatedTrades, stats, pnl, timeLeft
  });
 } catch (error) { next(error); }
}
