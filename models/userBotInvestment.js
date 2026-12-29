import { getPool } from "../database/pool.js";

export async function findUserBotInvestmentById(id, connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM user_bot_investments WHERE id = ? LIMIT 1", [id]);
 return rows[0] || null;
}
export async function listUserBotInvestment(connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM user_bot_investments ORDER BY id DESC");
 return rows;
}
export function calculateBotInvestmentMetrics(investment) {
 const amount = Number(investment.investment_amount || 0);
 const profit = Number(investment.total_profit || 0);
 const loss = Number(investment.total_loss || 0);
 const successful = Number(investment.successful_trades || 0);
 const failed = Number(investment.failed_trades || 0);
 const totalTrades = successful + failed;
 const expires = investment.expires_at ? new Date(investment.expires_at) : null;
 const active = investment.status === "active" && expires && expires > new Date();
 return {
  is_active: Boolean(active),
  current_profit: profit - loss,
  roi_percentage: amount > 0 ? Number((((profit - loss) / amount) * 100).toFixed(2)) : 0,
  success_rate: totalTrades > 0 ? Number(((successful / totalTrades) * 100).toFixed(2)) : 0,
  days_remaining: active ? Math.max(0, Math.ceil((expires - new Date()) / 86400000)) : 0
 };
}
export async function listActiveBotInvestments(connection = getPool()) {
 const [rows] = await connection.query("SELECT * FROM user_bot_investments WHERE status = 'active' AND expires_at > NOW()");
 return rows;
}
