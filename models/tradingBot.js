import { getPool } from "../database/pool.js";

function parseJsonColumn(value) {
  if (typeof value !== "string") return value;
  try { return JSON.parse(value); } catch { return value; }
}

export function normalizeTradingBot(bot) {
  if (!bot) return null;
  return {
    ...bot,
    trading_pairs: parseJsonColumn(bot.trading_pairs),
    risk_settings: parseJsonColumn(bot.risk_settings),
    strategy_details: parseJsonColumn(bot.strategy_details),
    is_available: bot.status === "active",
    daily_profit_range: `${bot.daily_profit_min}% - ${bot.daily_profit_max}%`
  };
}

export async function findTradingBotById(id, connection = getPool()) {
  const [rows] = await connection.query("SELECT * FROM trading_bots WHERE id = ? LIMIT 1", [id]);
  return normalizeTradingBot(rows[0]);
}

export async function listTradingBots({ activeOnly = false, botType = null } = {}, connection = getPool()) {
  const conditions = [];
  const values = [];
  if (activeOnly) conditions.push("status = 'active'");
  if (botType) { conditions.push("bot_type = ?"); values.push(botType); }
  const where = conditions.length ? ` WHERE ${conditions.join(" AND ")}` : "";
  const [rows] = await connection.query(`SELECT * FROM trading_bots${where} ORDER BY id DESC`, values);
  return rows.map(normalizeTradingBot);
}

export async function getTradingBotPerformance(botId, connection = getPool()) {
  const [rows] = await connection.query(
    "SELECT COALESCE(SUM(investment_amount), 0) AS total_invested, COALESCE(SUM(total_profit), 0) AS total_profit, SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active_users FROM user_bot_investments WHERE bot_id = ?",
    [botId]
  );
  const totals = rows[0] || { total_invested: 0, total_profit: 0, active_users: 0 };
  const invested = Number(totals.total_invested);
  const profit = Number(totals.total_profit);
  return {
    total_invested: invested,
    total_profit: profit,
    roi_percentage: invested > 0 ? Number(((profit / invested) * 100).toFixed(2)) : 0,
    active_users: Number(totals.active_users || 0)
  };
}
