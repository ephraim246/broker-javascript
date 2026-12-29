import { getPool } from "../database/pool.js";
import { sendUserNotificationEmail } from "../services/mailer.js";

function nextPayoutDate(lastPayout, interval) {
  const date = new Date(lastPayout);
  const units = { hourly: [1, "hours"], daily: [1, "days"], weekly: [7, "days"], monthly: [1, "months"], quarterly: [3, "months"], yearly: [1, "years"] };
  const [amount, unit] = units[String(interval || "daily").toLowerCase()] || units.daily;
  if (unit === "hours") date.setHours(date.getHours() + amount);
  if (unit === "days") date.setDate(date.getDate() + amount);
  if (unit === "months") date.setMonth(date.getMonth() + amount);
  if (unit === "years") date.setFullYear(date.getFullYear() + amount);
  return date;
}
function isWeekend(date) { return date.getDay() === 0 || date.getDay() === 6; }

export async function processAutomaticRoi(req, res, next) {
  const pool = getPool();
  const connection = await pool.getConnection();
  let processed = 0;
  let completed = 0;
  try {
    const [[settings]] = await connection.query("SELECT * FROM settings WHERE id = 1 LIMIT 1");
    if (!settings || settings.trade_mode !== "on") {
      return res.json({ success: true, message: "Trading mode is off. Automatic ROI was skipped.", processed, completed });
    }
    const [plans] = await connection.query(
      "SELECT up.*, p.name AS plan_name, p.payout_interval, p.min_return, p.max_return, p.profit_calculation, u.email, u.name AS user_name, u.roi AS user_roi, u.account_bal, u.sendroiemail, u.sendinvplanemail FROM user_plans up JOIN plans p ON p.id = up.plan_id JOIN users u ON u.id = up.user_id WHERE up.status = 'active' AND (up.deleted_at IS NULL)"
    );
    const now = new Date();
    for (const item of plans) {
      await connection.beginTransaction();
      try {
        const [[locked]] = await connection.query("SELECT * FROM user_plans WHERE id = ? AND status = 'active' FOR UPDATE", [item.id]);
        if (!locked) { await connection.commit(); continue; }
        const lastPayout = locked.last_payout_at || locked.activated_at;
        if (!lastPayout || now < nextPayoutDate(lastPayout, item.payout_interval)) { await connection.commit(); continue; }
        if (isWeekend(now) && settings.weekend_trade !== "on") {
          await connection.query("UPDATE user_plans SET last_payout_at = ?, updated_at = NOW() WHERE id = ?", [now, item.id]);
          await connection.commit();
          continue;
        }
        if (locked.expires_at && now >= new Date(locked.expires_at)) {
          if (settings.return_capital) {
            await connection.query("UPDATE users SET account_bal = account_bal + ? WHERE id = ?", [locked.invested_amount, locked.user_id]);
            await connection.query("INSERT INTO tp__transactions (user, plan, amount, type, created_at, updated_at) VALUES (?, ?, ?, ?, NOW(), NOW())", [locked.user_id, item.plan_name, locked.invested_amount, "Investment capital return"]);
            await connection.query("INSERT INTO plan_payouts (user_plan_id, user_id, amount, type, status, processed_at, remarks, created_at, updated_at) VALUES (?, ?, ?, 'capital_return', 'processed', NOW(), ?, NOW(), NOW())", [locked.id, locked.user_id, locked.invested_amount, `Investment capital return for ${item.plan_name}`]);
          }
          await connection.query("UPDATE user_plans SET status = 'completed', last_payout_at = ?, updated_at = NOW() WHERE id = ?", [now, item.id]);
          await connection.commit();
          completed++;
          if (item.sendinvplanemail === "Yes" && item.email) {
            try {
              const currency = String(settings.currency || "");
              const invested = Number(locked.invested_amount || 0);
              const profit = Number(locked.total_profit || 0);
              await sendUserNotificationEmail({
                to: item.email,
                name: item.user_name,
                subject: "Investment Plan Completed: " + item.plan_name,
                message: "Your investment plan " + item.plan_name + " has completed. Invested amount: " +
                  currency + invested.toFixed(2) + ". Recorded profit: " + currency + profit.toFixed(2) +
                  ". Capital return: " + (settings.return_capital ? "Your invested capital was returned to your account." : "Capital return is not enabled by the platform.")
              });
            } catch (emailError) {
              console.error("Plan completion email failed for user plan " + item.id + ":", emailError.message);
            }
          }
          continue;
        }
        const min = Number(item.min_return || 0);
        const max = Number(item.max_return || min);
        const roiPercentage = max > min ? min + Math.random() * (max - min) : min;
        const base = locked.compounding_enabled && item.profit_calculation === "compound" ? Number(locked.current_value) : Number(locked.invested_amount);
        const roiAmount = Number((base * roiPercentage / 100).toFixed(8));
        await connection.query("INSERT INTO plan_payouts (user_plan_id, user_id, amount, roi_percentage, type, status, processed_at, remarks, created_at, updated_at) VALUES (?, ?, ?, ?, 'profit', 'processed', NOW(), ?, NOW(), NOW())", [locked.id, locked.user_id, roiAmount, roiPercentage, `Automatic ROI payout for ${item.plan_name} investment`]);
        if (locked.compounding_enabled) {
          await connection.query("UPDATE user_plans SET current_value = current_value + ?, total_profit = total_profit + ?, last_payout_at = ?, updated_at = NOW() WHERE id = ?", [roiAmount, roiAmount, now, locked.id]);
        } else {
          await connection.query("UPDATE users SET roi = roi + ?, account_bal = account_bal + ? WHERE id = ?", [roiAmount, roiAmount, locked.user_id]);
          await connection.query("UPDATE user_plans SET total_profit = total_profit + ?, last_payout_at = ?, updated_at = NOW() WHERE id = ?", [roiAmount, now, locked.id]);
        }
        await connection.query("INSERT INTO tp__transactions (user, plan, amount, type, created_at, updated_at) VALUES (?, ?, ?, 'ROI', NOW(), NOW())", [locked.user_id, item.plan_name, roiAmount]);
        await connection.commit();
        processed++;
        if (item.sendroiemail === "Yes" && item.email) {
          try {
            const currency = String(settings.currency || "");
            await sendUserNotificationEmail({
              to: item.email,
              name: item.user_name,
              subject: "New Return on Investment (ROI)",
              message: "A return on investment payment of " + currency + roiAmount.toFixed(8) +
                " (" + roiPercentage.toFixed(2) + "%) has been processed for your " + item.plan_name + " investment."
            });
          } catch (emailError) {
            console.error("ROI email failed for user plan " + item.id + ":", emailError.message);
          }
        }
      } catch (error) {
        await connection.rollback();
        console.error("Automatic ROI plan " + item.id + " failed:", error.message);
        // Keep processing other accounts; one bad record must not block all payouts.
      }
    }
    return res.json({ success: true, processed, completed, message: `ROI processed for ${processed} active plans. ${completed} plans were completed.` });
  } catch (error) {
    if (connection) await connection.rollback().catch(() => {});
    return next(error);
  } finally {
    connection.release();
  }
}
