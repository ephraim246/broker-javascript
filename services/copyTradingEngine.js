import { randomInt } from "node:crypto";
import { getPool } from "../database/pool.js";
import { sendUserNotificationEmail } from "./mailer.js";

function randomBetween(min, max) {
  return randomInt(min, max + 1);
}

async function processCopyTrade(pool, id, now) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[trade]] = await connection.query(
      "SELECT * FROM user_copytradings WHERE id = ? AND active = 'yes' FOR UPDATE",
      [id]
    );
    if (!trade) {
      await connection.commit();
      return "skipped";
    }

    const [[user]] = await connection.query(
      "SELECT id, name, email, currency, roi, account_bal, sendroiemail FROM users WHERE id = ? FOR UPDATE",
      [trade.user]
    );
    if (!user) {
      await connection.commit();
      return "skipped";
    }

    const lastProfit = trade.last_profit || trade.created_at;
    if (!lastProfit) {
      await connection.commit();
      return "waiting";
    }
    const intervalHours = randomBetween(4, 6);
    const nextProfitAt = new Date(lastProfit).getTime() + intervalHours * 60 * 60 * 1000;
    if (now.getTime() < nextProfitAt) {
      await connection.commit();
      return "waiting";
    }

    const profitChance = randomBetween(70, 80);
    const profitable = randomBetween(1, 100) <= profitChance;
    if (!profitable) {
      await connection.commit();
      return "no_profit";
    }

    const percentage = randomBetween(50, 300) / 100;
    const amount = Number((Number(trade.price || 0) * percentage / 100).toFixed(2));
    if (amount <= 0) {
      await connection.commit();
      return "no_profit";
    }

    await connection.query(
      "UPDATE users SET roi = COALESCE(roi, 0) + ?, account_bal = COALESCE(account_bal, 0) + ?, updated_at = NOW() WHERE id = ?",
      [amount, amount, user.id]
    );
    await connection.query(
      "UPDATE user_copytradings SET total_profit = COALESCE(total_profit, 0) + ?, last_profit = ?, updated_at = NOW() WHERE id = ?",
      [amount, now, trade.id]
    );
    await connection.query(
      "INSERT INTO tp__transactions (user, plan, amount, type, created_at, updated_at) VALUES (?, ?, ?, ?, NOW(), NOW())",
      [user.id, trade.name, amount, "Copy Trading Profit from " + trade.name]
    );
    await connection.query(
      "INSERT INTO notifications (user_id, title, message, type, is_read, source_id, source_type, created_at, updated_at) VALUES (?, ?, ?, 'success', 0, ?, ?, NOW(), NOW())",
      [user.id, "Copy Trading Profit", "Your copy trading with " + trade.name + " generated " + (user.currency || "") + amount + " (" + percentage + "%).", trade.id, "App\\Models\\User_copytradings"]
    );

    await connection.commit();
    if (user.sendroiemail === "Yes") {
      try {
        await sendUserNotificationEmail({
          to: user.email,
          name: user.name,
          subject: "Copy Trading Profit",
          message: "Your copy trading with " + trade.name + " generated " + (user.currency || "") + amount + " (" + percentage + "%)."
        });
      } catch (mailError) {
        console.error("Copy trading profit email failed for user " + user.id + ":", mailError.message);
      }
    }
    return "profit";
  } catch (error) {
    await connection.rollback().catch(() => {});
    throw error;
  } finally {
    connection.release();
  }
}

export async function runAutomaticCopyTrading() {
  const pool = getPool();
  const [[settings]] = await pool.query("SELECT trade_mode FROM settings WHERE id = 1");
  if (!settings || settings.trade_mode !== "on") {
    return { enabled: false, processed: 0, profits: 0, no_profit: 0, waiting: 0, errors: 0 };
  }

  const [rows] = await pool.query(
    "SELECT id FROM user_copytradings WHERE active = 'yes' ORDER BY id ASC"
  );
  const totals = { enabled: true, processed: 0, profits: 0, no_profit: 0, waiting: 0, errors: 0 };
  const now = new Date();

  for (const row of rows) {
    try {
      const result = await processCopyTrade(pool, row.id, now);
      if (result === "profit") {
        totals.profits++;
        totals.processed++;
      } else if (result === "no_profit") {
        totals.no_profit++;
        totals.processed++;
      } else {
        totals.waiting++;
      }
    } catch (error) {
      totals.errors++;
      console.error("Copy trading investment " + row.id + " failed:", error.message);
    }
  }
  return totals;
}
