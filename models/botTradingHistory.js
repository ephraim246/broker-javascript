import { getPool } from "../database/pool.js";

export async function findBotTradingHistoryById(id, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM bot_trading_history WHERE id = ? LIMIT 1", [id]);
 return rows[0] || null;
}
export async function listBotTradingHistory(connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM bot_trading_history ORDER BY id DESC");
 return rows;
}
export function normalizeBotTrade(trade) {
 const opened = trade.opened_at ? new Date(trade.opened_at) : null;
 const closed = trade.closed_at ? new Date(trade.closed_at) : null;
 const profitLoss = Number(trade.profit_loss || 0);
 return { ...trade, is_profitable: trade.result === "profit",
  formatted_profit_loss: `${profitLoss >= 0 ? "+" : ""}${profitLoss.toFixed(2)}`,
  duration_minutes: opened && closed ? Math.max(0, Math.floor((closed - opened) / 60000)) : 0 };
}
export async function listInvestmentTrades(investmentId, { result, pair, days } = {}, connection = getPool()) {
 const where = ["user_bot_investment_id = ?"];
 const values = [investmentId];
 if (result === "profit" || result === "loss") { where.push("result = ?"); values.push(result); }
 if (pair) { where.push("trading_pair = ?"); values.push(pair); }
 if (Number.isFinite(days) && days > 0) { where.push("opened_at >= DATE_SUB(NOW(), INTERVAL ? DAY)"); values.push(Math.floor(days)); }
 const [rows] = await connection.query(`SELECT * FROM bot_trading_history WHERE ${where.join(" AND ")} ORDER BY opened_at DESC`, values);
 return rows.map(normalizeBotTrade);
}
