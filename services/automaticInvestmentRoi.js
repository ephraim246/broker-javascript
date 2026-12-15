import { getPool } from "../database/pool.js";
import { sendUserNotificationEmail } from "./mailer.js";

function nextGrowthDate(lastGrowth, interval) {
  const date = new Date(lastGrowth);
  switch (String(interval || "").toLowerCase()) {
    case "monthly": date.setDate(date.getDate() + 25); break;
    case "weekly": date.setDate(date.getDate() + 6); break;
    case "daily": date.setHours(date.getHours() + 20); break;
    case "hourly": date.setMinutes(date.getMinutes() + 49); break;
    case "every 30 minutes": date.setMinutes(date.getMinutes() + 19); break;
    default: date.setMinutes(date.getMinutes() + 4);
  }
  return date;
}

function isEnabled(value) {
  return value === true || value === 1 || value === "1" || value === "on" || value === "yes";
}

async function processInvestment(pool, id, now, settings) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[investment]] = await connection.query(
      "SELECT * FROM investments WHERE id = ? AND active = 'yes' FOR UPDATE",
      [id]
    );
    if (!investment) {
      await connection.commit();
      return "skipped";
    }

    const [[plan]] = await connection.query("SELECT * FROM plans WHERE id = ? LIMIT 1", [investment.plan]);
    const [[user]] = await connection.query(
      "SELECT id, name, currency, roi, account_bal, trade_mode, sendroiemail, sendinvplanemail, email FROM users WHERE id = ? FOR UPDATE",
      [investment.user]
    );
    if (!plan || !user) {
      await connection.commit();
      return "skipped";
    }

    const expiresAt = investment.expire_date ? new Date(investment.expire_date) : null;
    if (expiresAt && now > expiresAt) {
      const capital = Number(investment.amount || 0);
      if (isEnabled(settings.return_capital) && capital > 0) {
        await connection.query(
          "UPDATE users SET account_bal = COALESCE(account_bal, 0) + ?, updated_at = NOW() WHERE id = ?",
          [capital, user.id]
        );
        await connection.query(
          "INSERT INTO tp__transactions (user, plan, amount, type, created_at, updated_at) VALUES (?, ?, ?, 'Investment capital', NOW(), NOW())",
          [user.id, plan.name, capital]
        );
      }
      await connection.query(
        "UPDATE investments SET active = 'expired', updated_at = NOW() WHERE id = ?",
        [investment.id]
      );
      await connection.query(
        "INSERT INTO notifications (user_id, title, message, type, is_read, source_id, source_type, created_at, updated_at) VALUES (?, ?, ?, 'info', 0, ?, 'Investment', NOW(), NOW())",
        [user.id, "Investment Plan Completed", "Your investment plan '" + plan.name + "' has been completed.", investment.id]
      );
      await connection.commit();
      if (user.sendinvplanemail === "Yes") {
        try {
          await sendUserNotificationEmail({
            to: user.email,
            name: user.name,
            subject: "Investment plan closed",
            message: "Your investment plan " + plan.name + " has been completed. The plan capital was " + (isEnabled(settings.return_capital) ? "returned to your account." : "not returned automatically.")
          });
        } catch (mailError) {
          console.error("Investment completion email failed for user " + user.id + ":", mailError.message);
        }
      }
      return "completed";
    }

    if (user.trade_mode !== "on" || !investment.last_growth) {
      await connection.commit();
      return "waiting";
    }

    const nextDrop = nextGrowthDate(investment.last_growth, plan.increment_interval);
    if (now < nextDrop) {
      await connection.commit();
      return "waiting";
    }

    const weekday = now.getDay() !== 0 && now.getDay() !== 6;
    if (!weekday && settings.weekend_trade !== "on") {
      await connection.query(
        "UPDATE investments SET last_growth = ?, updated_at = NOW() WHERE id = ?",
        [nextDrop, investment.id]
      );
      await connection.commit();
      return "weekend";
    }

    const amount = Number(investment.amount || 0);
    const configuredIncrement = Number(plan.increment_amount || 0);
    const increment = String(plan.increment_type || "").toLowerCase() === "percentage"
      ? amount * configuredIncrement / 100
      : configuredIncrement;

    if (!Number.isFinite(increment) || increment <= 0) {
      await connection.commit();
      return "waiting";
    }

    await connection.query(
      "UPDATE users SET roi = COALESCE(roi, 0) + ?, account_bal = COALESCE(account_bal, 0) + ?, updated_at = NOW() WHERE id = ?",
      [increment, increment, user.id]
    );
    const [transaction] = await connection.query(
      "INSERT INTO tp__transactions (user, plan, amount, type, created_at, updated_at) VALUES (?, ?, ?, 'ROI', NOW(), NOW())",
      [user.id, plan.name, increment]
    );
    await connection.query(
      "UPDATE investments SET last_growth = ?, profit_earned = COALESCE(profit_earned, 0) + ?, updated_at = NOW() WHERE id = ?",
      [nextDrop, increment, investment.id]
    );
    await connection.query(
      "INSERT INTO notifications (user_id, title, message, type, is_read, source_id, source_type, created_at, updated_at) VALUES (?, ?, ?, 'success', 0, ?, 'Tp_Transaction', NOW(), NOW())",
      [user.id, "ROI Earnings Received", "You received " + (user.currency || "") + increment + " from your investment in " + plan.name + ".", transaction.insertId]
    );

    await connection.commit();
    if (user.sendroiemail === "Yes") {
      try {
        await sendUserNotificationEmail({
          to: user.email,
          name: user.name,
          subject: "New Return on Investment (ROI)",
          message: "You received " + (user.currency || "") + increment + " from your investment in " + plan.name + "."
        });
      } catch (mailError) {
        console.error("Investment ROI email failed for user " + user.id + ":", mailError.message);
      }
    }
    return "roi";
  } catch (error) {
    await connection.rollback().catch(() => {});
    throw error;
  } finally {
    connection.release();
  }
}

export async function runAutomaticInvestmentRoi() {
  const pool = getPool();
  const [[settings]] = await pool.query("SELECT trade_mode, weekend_trade, return_capital FROM settings WHERE id = 1");
  if (!settings || settings.trade_mode !== "on") {
    return { enabled: false, processed: 0, completed: 0, waiting: 0, errors: 0 };
  }

  const [rows] = await pool.query("SELECT id FROM investments WHERE active = 'yes' ORDER BY id ASC");
  const totals = { enabled: true, processed: 0, roi_paid: 0, completed: 0, waiting: 0, errors: 0 };
  const now = new Date();

  for (const row of rows) {
    try {
      const result = await processInvestment(pool, row.id, now, settings);
      if (result === "roi") { totals.processed++; totals.roi_paid++; }
      else if (result === "completed") { totals.processed++; totals.completed++; }
      else totals.waiting++;
    } catch (error) {
      totals.errors++;
      console.error("Automatic investment " + row.id + " failed:", error.message);
    }
  }
  return totals;
}
