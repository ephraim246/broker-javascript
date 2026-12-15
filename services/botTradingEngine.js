import { randomInt } from "node:crypto";
import { getPool } from "../database/pool.js";
import { sendUserNotificationEmail } from "./mailer.js";

const BASE_PRICES = {
  "EUR/USD": 1.085, "GBP/USD": 1.265, "USD/JPY": 149.5, "USD/CHF": 0.895,
  "AUD/USD": 0.675, "USD/CAD": 1.345, "BTC/USD": 43500, "ETH/USD": 2650,
  "BNB/USD": 315, "ADA/USD": 0.485, "SOL/USD": 98.5, "DOT/USD": 7.25,
  AAPL: 195.5, GOOGL: 2850, MSFT: 415, AMZN: 3250, TSLA: 248.5, META: 485,
  GOLD: 2025.5, SILVER: 24.85, OIL: 78.5, COPPER: 3.85, WHEAT: 6.45,
  NATURAL_GAS: 2.95, "S&P500": 4785.5, NASDAQ: 15250, DOW: 37850,
  FTSE: 7650, DAX: 16850, NIKKEI: 33250
};
const STRATEGIES = [
  "Trend Following", "Scalping", "Momentum Trading", "Mean Reversion",
  "Breakout Strategy", "Support & Resistance", "RSI Divergence",
  "MACD Crossover", "Moving Average Strategy", "Fibonacci Retracement"
];

function randomBetween(min, max) {
  return randomInt(min, max + 1);
}

function calculateResult(investment, bot) {
  let pairs = bot.trading_pairs;
  if (typeof pairs === "string") {
    try { pairs = JSON.parse(pairs); } catch { pairs = []; }
  }
  if (!Array.isArray(pairs) || pairs.length === 0) pairs = ["EUR/USD", "GBP/USD", "BTC/USD"];
  const pair = pairs[randomBetween(0, pairs.length - 1)];
  const basePrice = Number(BASE_PRICES[pair] || 1);
  const entry = basePrice * (1 + randomBetween(-100, 100) / 10000);
  const type = randomBetween(0, 1) ? "BUY" : "SELL";
  const profitable = randomBetween(1, 100) <= Number(bot.success_rate ?? 80);
  const percentage = profitable
    ? randomBetween(Math.max(0, Math.round(Number(bot.daily_profit_min || 0) * 100)), Math.max(0, Math.round(Number(bot.daily_profit_max || 0) * 100))) / 100
    : randomBetween(50, 200) / 100;
  const amount = Number(investment.current_balance || 0) * percentage / 100;
  const exit = type === "BUY"
    ? entry * (profitable ? 1 + percentage / 100 : 1 - percentage / 100)
    : entry * (profitable ? 1 - percentage / 100 : 1 + percentage / 100);
  return {
    result: profitable ? "PROFIT" : "LOSS",
    amount: Number(amount.toFixed(2)),
    percentage: Number(percentage.toFixed(2)),
    trade_type: type,
    trading_pair: pair,
    entry_price: Number(entry.toFixed(5)),
    exit_price: Number(exit.toFixed(5)),
    strategy: STRATEGIES[randomBetween(0, STRATEGIES.length - 1)]
  };
}

async function processInvestment(pool, investmentId, now) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[investment]] = await connection.query(
      "SELECT * FROM user_bot_investments WHERE id=? FOR UPDATE", [investmentId]
    );
    if (!investment || investment.status !== "active") {
      await connection.commit();
      return "skipped";
    }
    const [[bot]] = await connection.query("SELECT * FROM trading_bots WHERE id=? FOR UPDATE", [investment.bot_id]);
    const [[user]] = await connection.query("SELECT * FROM users WHERE id=? FOR UPDATE", [investment.user_id]);
    if (!bot || !user) {
      await connection.commit();
      return "skipped";
    }

    const balance = Number(investment.current_balance || 0);
    const lastProfitAt = investment.last_profit_at || investment.started_at;
    const elapsedHours = lastProfitAt ? (now.getTime() - new Date(lastProfitAt).getTime()) / 3600000 : 0;
    const intervalHours = randomBetween(4, 8);

    if (new Date(investment.expires_at) <= now) {
      const netProfit = Number(investment.total_profit || 0) - Number(investment.total_loss || 0);
      // Profits were credited as trades occurred; do not credit them again at expiry.
      // current_balance already includes credited profits and deducted losses.
      // Return the remaining balance in full; subtracting total_profit here would double-count profits.
      const returnAmount = Math.max(0, balance);
      if (returnAmount > 0) {
        await connection.query("UPDATE users SET account_bal=COALESCE(account_bal,0)+?,updated_at=NOW() WHERE id=?", [returnAmount, user.id]);
        await connection.query(
          "INSERT INTO tp__transactions (user,plan,amount,type,created_at,updated_at) VALUES (?,?,?,'Bot Investment Return',NOW(),NOW())",
          [user.id, "Bot Investment Completed - " + bot.name, returnAmount]
        );
      }
      await connection.query("UPDATE user_bot_investments SET status='completed',updated_at=NOW() WHERE id=?", [investment.id]);
      await connection.query(
        "INSERT INTO notifications (user_id,title,message,type,is_read,source_id,source_type,created_at,updated_at) VALUES (?,?,?,?,0,?,'App\\Models\\UserBotInvestment',NOW(),NOW())",
        [user.id, "Bot Investment Completed", "Your " + bot.name + " bot investment has completed. Final investment balance returned: " + (user.currency || "") + returnAmount + ". Net profit already credited: " + (user.currency || "") + netProfit + ".", netProfit > 0 ? "success" : "info", investment.id]
      );
      await connection.commit();
      if (user.sendroiemail === "Yes") {
        try {
          await sendUserNotificationEmail({
            to: user.email,
            name: user.name,
            subject: "Bot Investment Completed",
            message: "Your " + bot.name + " bot investment has completed. Final balance returned: " + (user.currency || "") + returnAmount + ". Net profit already credited: " + (user.currency || "") + netProfit + "."
          });
        } catch (mailError) {
          console.error("Bot investment completion email failed for user " + user.id + ":", mailError.message);
        }
      }
      return "expired";
    }

    if (elapsedHours < intervalHours || balance <= 0) {
      await connection.commit();
      return "waiting";
    }

    const result = calculateResult(investment, bot);
    const profit = result.result === "PROFIT" ? result.amount : 0;
    const loss = result.result === "LOSS" ? result.amount : 0;
    const nextBalance = result.result === "PROFIT" ? balance + profit : Math.max(0, balance - loss);
    const tradeAmount = Number((balance * 0.1).toFixed(2));

    if (profit > 0) {
      await connection.query("UPDATE users SET roi=COALESCE(roi,0)+?,account_bal=COALESCE(account_bal,0)+?,updated_at=NOW() WHERE id=?", [profit, profit, user.id]);
      await connection.query(
        "UPDATE user_bot_investments SET current_balance=?,total_profit=COALESCE(total_profit,0)+?,successful_trades=COALESCE(successful_trades,0)+1,last_profit_at=NOW(),updated_at=NOW() WHERE id=?",
        [nextBalance, profit, investment.id]
      );
      await connection.query(
        "INSERT INTO tp__transactions (user,plan,amount,type,created_at,updated_at) VALUES (?,?,?,'Bot Trading Profit',NOW(),NOW())",
        [user.id, "Bot Trading Profit - " + bot.name, profit]
      );
      await connection.query(
        "INSERT INTO notifications (user_id,title,message,type,is_read,source_id,source_type,created_at,updated_at) VALUES (?,?,?,'success',0,?,'App\\Models\\UserBotInvestment',NOW(),NOW())",
        [user.id, "Bot Trading Profit", "Your " + bot.name + " trading bot generated " + (user.currency || "") + profit + " using " + result.strategy + " on " + result.trading_pair + ".", investment.id]
      );
    } else {
      await connection.query(
        "UPDATE user_bot_investments SET current_balance=?,total_loss=COALESCE(total_loss,0)+?,failed_trades=COALESCE(failed_trades,0)+1,last_profit_at=NOW(),updated_at=NOW() WHERE id=?",
        [nextBalance, loss, investment.id]
      );
      if (result.percentage > 1) {
        await connection.query(
          "INSERT INTO notifications (user_id,title,message,type,is_read,source_id,source_type,created_at,updated_at) VALUES (?,?,?,'warning',0,?,'App\\Models\\UserBotInvestment',NOW(),NOW())",
          [user.id, "Bot Trading Alert", "Your " + bot.name + " bot recorded a " + result.percentage + "% loss on " + result.trading_pair + ".", investment.id]
        );
      }
    }

    await connection.query(
      "INSERT INTO bot_trading_history (user_bot_investment_id,trade_type,trading_pair,entry_price,exit_price,amount,profit_loss,profit_percentage,result,strategy_used,opened_at,closed_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,NOW(),NOW(),NOW())",
      [investment.id, result.trade_type, result.trading_pair, result.entry_price, result.exit_price, tradeAmount, profit || -loss, profit ? result.percentage : -result.percentage, profit ? "profit" : "loss", result.strategy, new Date(now.getTime() - randomBetween(15, 180) * 60000)]
    );
    if (profit > 0) {
      await connection.query("UPDATE trading_bots SET last_trade=NOW(),total_earned=COALESCE(total_earned,0)+?,updated_at=NOW() WHERE id=?", [profit, bot.id]);
    } else {
      await connection.query("UPDATE trading_bots SET last_trade=NOW(),updated_at=NOW() WHERE id=?", [bot.id]);
    }
    await connection.commit();
    return profit > 0 ? "profit" : "loss";
  } catch (error) {
    await connection.rollback().catch(() => {});
    throw error;
  } finally {
    connection.release();
  }
}

export async function runAutomaticBotTrading() {
  const pool = getPool();
  const [[settings]] = await pool.query("SELECT trade_mode FROM settings WHERE id=1");
  if (!settings || settings.trade_mode !== "on") {
    return { enabled: false, processed: 0, profits: 0, losses: 0, expired: 0 };
  }
  const [rows] = await pool.query(
    "SELECT id FROM user_bot_investments WHERE status='active' ORDER BY id ASC"
  );
  const totals = { enabled: true, processed: 0, profits: 0, losses: 0, expired: 0, waiting: 0, errors: 0 };
  const now = new Date();
  for (const row of rows) {
    try {
      const result = await processInvestment(pool, row.id, now);
      if (result === "profit") { totals.profits++; totals.processed++; }
      else if (result === "loss") { totals.losses++; totals.processed++; }
      else if (result === "expired") { totals.expired++; totals.processed++; }
      else totals.waiting++;
    } catch (error) {
      totals.errors++;
      console.error("Bot trading investment " + row.id + " failed:", error.message);
    }
  }
  return totals;
}
