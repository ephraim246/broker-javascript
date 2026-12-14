import { randomInt } from "node:crypto";
import { getPool } from "../database/pool.js";
import { sendUserNotificationEmail } from "./mailer.js";

function between(min, max) {
  return randomInt(min, max + 1);
}

function tradingOutcome(trade, winRate) {
  if (between(1, 100) <= Number(winRate || 60)) {
    const profitRate = Math.min(between(5, 15) * (Number(trade.leverage || 1) / 10), 200);
    return { result: "WIN", percentage: Number(profitRate.toFixed(2)) };
  }
  const leverage = Number(trade.leverage || 0);
  let lossRate;
  if (leverage >= 100) lossRate = between(40, 70);
  else if (leverage >= 50) lossRate = between(30, 50);
  else if (leverage >= 20) lossRate = between(20, 40);
  else if (leverage >= 10) lossRate = between(15, 30);
  else lossRate = between(10, 25);
  return { result: "LOSE", percentage: lossRate };
}

async function processTrade(pool, id, now, winRate) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[trade]] = await connection.query(
      "SELECT * FROM user_plans WHERE id = ? AND active = 'yes' FOR UPDATE",
      [id]
    );
    if (!trade || !trade.expire_date || now <= new Date(trade.expire_date)) {
      await connection.commit();
      return "waiting";
    }

    const [[user]] = await connection.query(
      "SELECT id, name, email, currency, roi, account_bal, trade_mode, sendroiemail FROM users WHERE id = ? FOR UPDATE",
      [trade.user]
    );
    if (!user) {
      await connection.commit();
      return "skipped";
    }

    const outcome = tradingOutcome(trade, winRate);
    const capital = Number(trade.amount || 0);
    const asset = String(trade.assets || trade.plan || "Trading");
    let profit = 0;
    let loss = 0;
    let refund = 0;

    if (outcome.result === "WIN") {
      profit = Number((capital * outcome.percentage / 100).toFixed(2));
      await connection.query(
        "UPDATE users SET roi = COALESCE(roi, 0) + ?, account_bal = COALESCE(account_bal, 0) + ?, trade = 0, updated_at = NOW() WHERE id = ?",
        [profit, capital + profit, user.id]
      );
      await connection.query(
        "INSERT INTO tp__transactions (user, plan, amount, type, created_at, updated_at) VALUES (?, ?, ?, 'WIN', NOW(), NOW()), (?, ?, ?, 'Trading capital return', NOW(), NOW())",
        [user.id, asset, profit, user.id, asset, capital]
      );
    } else {
      loss = Number((capital * outcome.percentage / 100).toFixed(2));
      refund = Math.max(0, Number((capital - loss).toFixed(2)));
      await connection.query(
        "UPDATE users SET account_bal = COALESCE(account_bal, 0) + ?, trade = 0, updated_at = NOW() WHERE id = ?",
        [refund, user.id]
      );
      if (refund > 0) {
        await connection.query(
          "INSERT INTO tp__transactions (user, plan, amount, type, created_at, updated_at) VALUES (?, ?, ?, 'Trading capital refund', NOW(), NOW())",
          [user.id, asset, refund]
        );
      }
      await connection.query(
        "INSERT INTO tp__transactions (user, plan, amount, type, created_at, updated_at) VALUES (?, ?, ?, 'LOSE', NOW(), NOW())",
        [user.id, asset, loss]
      );
    }

    await connection.query(
      "UPDATE user_plans SET active = 'expired', updated_at = NOW() WHERE id = ?",
      [trade.id]
    );

    const title = outcome.result === "WIN" ? "Trading Profit Generated" : "Trading Loss";
    const message = outcome.result === "WIN"
      ? "Your " + asset + " trade completed with a profit of " + (user.currency || "") + profit + " (" + outcome.percentage + "%)."
      : "Your " + asset + " trade resulted in a " + outcome.percentage + "% loss (" + (user.currency || "") + loss + "). " + (user.currency || "") + refund + " was refunded.";
    await connection.query(
      "INSERT INTO notifications (user_id, title, message, type, is_read, source_id, source_type, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, 'User_plans', NOW(), NOW())",
      [user.id, title, message, outcome.result === "WIN" ? "success" : "warning", trade.id]
    );

    await connection.commit();
    if (user.sendroiemail === "Yes") {
      try {
        await sendUserNotificationEmail({
          to: user.email,
          name: user.name,
          subject: "Trading Result: " + outcome.result,
          message: outcome.result === "WIN"
            ? "Your " + asset + " trade completed successfully with a profit of " + (user.currency || "") + profit + "."
            : "Your " + asset + " trade resulted in a " + outcome.percentage + "% loss. " + (user.currency || "") + refund + " was refunded to your account."
        });
      } catch (mailError) {
        console.error("Trading result email failed for user " + user.id + ":", mailError.message);
      }
    }
    return outcome.result === "WIN" ? "win" : "loss";
  } catch (error) {
    await connection.rollback().catch(() => {});
    throw error;
  } finally {
    connection.release();
  }
}

export async function runAutomaticTrading() {
  const pool = getPool();
  const [[settings]] = await pool.query("SELECT trade_mode, trading_winrate FROM settings WHERE id = 1");
  if (!settings || settings.trade_mode !== "on") {
    return { enabled: false, processed: 0, wins: 0, losses: 0, waiting: 0, errors: 0 };
  }
  const [trades] = await pool.query("SELECT id FROM user_plans WHERE active = 'yes' ORDER BY id ASC");
  const totals = { enabled: true, processed: 0, wins: 0, losses: 0, waiting: 0, errors: 0 };
  const now = new Date();

  for (const trade of trades) {
    try {
      const result = await processTrade(pool, trade.id, now, settings.trading_winrate);
      if (result === "win") { totals.wins++; totals.processed++; }
      else if (result === "loss") { totals.losses++; totals.processed++; }
      else totals.waiting++;
    } catch (error) {
      totals.errors++;
      console.error("Automatic trade " + trade.id + " failed:", error.message);
    }
  }
  return totals;
}
