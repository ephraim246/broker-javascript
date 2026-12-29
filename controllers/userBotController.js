import { getPool } from "../database/pool.js";
import { sendUserNotificationEmail } from "../services/mailer.js";

function flash(req, type, message) {
  req.session.flash = { [type]: message };
}

export async function listBots(req, res, next) {
  try {
    const [bots] = await getPool().query(
      "SELECT b.*, (SELECT COUNT(*) FROM user_bot_investments i WHERE i.bot_id=b.id AND i.status='active') AS active_investments_count, (SELECT COALESCE(SUM(total_profit),0) FROM user_bot_investments i WHERE i.bot_id=b.id) AS total_earned FROM trading_bots b WHERE b.status='active' ORDER BY b.id DESC"
    );
    for (const bot of bots) {
      if (typeof bot.trading_pairs === "string") {
        try { bot.trading_pairs = JSON.parse(bot.trading_pairs); } catch { bot.trading_pairs = []; }
      }
      if (!Array.isArray(bot.trading_pairs)) bot.trading_pairs = [];
      if (!bot.daily_profit_range) {
        bot.daily_profit_range = [bot.daily_profit_min, bot.daily_profit_max].filter(value => value !== null && value !== undefined).join("% - ") + (bot.daily_profit_min != null || bot.daily_profit_max != null ? "%" : "N/A");
      }
    }
    const [userInvestments] = await getPool().query(
      "SELECT i.*, b.name AS bot_name, b.image AS bot_image, b.bot_type, b.description AS bot_description FROM user_bot_investments i LEFT JOIN trading_bots b ON b.id=i.bot_id WHERE i.user_id=? AND i.status='active' ORDER BY i.id DESC",
      [req.user.id]
    );
    return res.render("user/bot/index", { title: "Bot Trading", bots, userInvestments });
  } catch (error) { next(error); }
}

export async function showBot(req, res, next) {
  try {
    const [[bot]] = await getPool().query("SELECT * FROM trading_bots WHERE id=? LIMIT 1", [req.params.bot]);
    if (!bot || bot.status !== "active") {
      flash(req, "error", "This bot is currently not available.");
      return res.redirect("/dashboard/bot-trading");
    }
    bot.expected_return = Number(bot.expected_return ?? ((Number(bot.daily_profit_min || 0) + Number(bot.daily_profit_max || 0)) / 2));
    const [[userInvestment]] = await getPool().query(
      "SELECT *, (COALESCE(total_profit,0)-COALESCE(total_loss,0)) AS current_profit FROM user_bot_investments WHERE user_id=? AND bot_id=? AND status='active' LIMIT 1",
      [req.user.id, bot.id]
    );
    let recentTrades = [];
    if (userInvestment) {
      const [rows] = await getPool().query(
        "SELECT * FROM bot_trading_history WHERE user_bot_investment_id=? ORDER BY opened_at DESC LIMIT 10",
        [userInvestment.id]
      );
      recentTrades = rows;
    }
    const [[stats]] = await getPool().query(
      "SELECT (SELECT COUNT(*) FROM bot_trading_history h JOIN user_bot_investments x ON x.id=h.user_bot_investment_id WHERE x.bot_id=?) AS total_trades, (SELECT COUNT(*) FROM bot_trading_history h JOIN user_bot_investments x ON x.id=h.user_bot_investment_id WHERE x.bot_id=? AND h.result='profit') AS successful_trades, (SELECT COALESCE(SUM(total_profit),0) FROM user_bot_investments WHERE bot_id=?) AS total_profit, (SELECT COUNT(DISTINCT user_id) FROM user_bot_investments WHERE bot_id=?) AS total_users, (SELECT COUNT(*) FROM user_bot_investments WHERE bot_id=? AND status='active') AS active_investments",
      [bot.id, bot.id, bot.id, bot.id, bot.id]
    );
    const botStats = {
      ...stats,
      success_rate: Number(stats.total_trades) ? Number(stats.successful_trades || 0) / Number(stats.total_trades) * 100 : Number(bot.success_rate || 0),
      expected_return: (Number(bot.daily_profit_min || 0) + Number(bot.daily_profit_max || 0)) / 2,
      total_users: Number(stats.total_users || 0),
      active_investments: Number(stats.active_investments || 0)
    };
    return res.render("user/bot/show", { title: "Bot Details - " + bot.name, bot, userInvestment, recentTrades, botStats });
  } catch (error) { next(error); }
}

export async function investInBot(req, res, next) {
  const amount = Number(req.body.amount);
  const autoReinvest = ["1", "true", "on"].includes(String(req.body.auto_reinvest));
  const reinvestPercentage = Number(req.body.reinvest_percentage || 0);
  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    const [[bot]] = await connection.query("SELECT * FROM trading_bots WHERE id=? FOR UPDATE", [req.params.bot]);
    const [[user]] = await connection.query("SELECT * FROM users WHERE id=? FOR UPDATE", [req.user.id]);
    if (!bot || bot.status !== "active") throw new Error("This bot is not available.");
    if (!user) throw new Error("User account not found.");
    if (!Number.isFinite(amount) || amount < Number(bot.min_investment) || amount > Number(bot.max_investment)) {
      throw new Error("Investment amount must be within this bot's minimum and maximum limits.");
    }
    if (!Number.isFinite(reinvestPercentage) || reinvestPercentage < 0 || reinvestPercentage > 100) {
      throw new Error("Reinvestment percentage must be between 0 and 100.");
    }
    const [[existing]] = await connection.query(
      "SELECT id FROM user_bot_investments WHERE user_id=? AND bot_id=? AND status='active' LIMIT 1 FOR UPDATE",
      [user.id, bot.id]
    );
    if (existing) throw new Error("You already have an active investment with this bot.");
    if (Number(user.account_bal || 0) < amount) throw new Error("Insufficient account balance. Please fund your account first.");
    const [created] = await connection.query(
      "INSERT INTO user_bot_investments (user_id,bot_id,investment_amount,current_balance,started_at,expires_at,auto_reinvest,reinvest_percentage,status,created_at,updated_at) VALUES (?,?,?,?,DATE_ADD(NOW(),INTERVAL 0 SECOND),DATE_ADD(NOW(),INTERVAL ? DAY),?,?,'active',NOW(),NOW())",
      [user.id, bot.id, amount, amount, Number(bot.duration_days), autoReinvest ? 1 : 0, reinvestPercentage]
    );
    await connection.query("UPDATE users SET account_bal=account_bal-?,updated_at=NOW() WHERE id=?", [amount, user.id]);
    await connection.query("UPDATE trading_bots SET total_users=COALESCE(total_users,0)+1,updated_at=NOW() WHERE id=?", [bot.id]);
    await connection.query(
      "INSERT INTO tp__transactions (user,plan,amount,type,created_at,updated_at) VALUES (?,?,?,'Bot Investment',NOW(),NOW())",
      [user.id, "Bot Investment - " + bot.name, amount]
    );
    const purchaseMessage = "Your investment in " + bot.name + " bot for " + (user.currency || "") + amount + " has been activated.";
    await connection.query(
      "INSERT INTO notifications (user_id,title,message,type,is_read,source_id,source_type,created_at,updated_at) VALUES (?,?,?,'bot_purchase',0,?,'App\\Models\\UserBotInvestment',NOW(),NOW())",
      [user.id, "Trading Bot Activated", purchaseMessage, created.insertId]
    );
    await connection.query(
      "INSERT INTO notifications (admin_id,title,message,type,is_read,source_id,source_type,created_at,updated_at) SELECT id,?,?, 'bot_purchase',0,?,'App\\Models\\UserBotInvestment',NOW(),NOW() FROM admins",
      ["New Trading Bot Purchase", "User " + user.name + " (" + user.email + ") purchased the " + bot.name + " bot for " + (user.currency || "") + amount + ".", created.insertId]
    );
    await connection.commit();
    try {
      await sendUserNotificationEmail({
        to: user.email,
        name: user.name,
        subject: "Bot Investment Confirmed - " + bot.name,
        message: "You have successfully invested " + amount + " in the " + bot.name + " trading bot. Your investment will be active for " + bot.duration_days + " days."
      });
    } catch (mailError) { console.error("Bot investment email failed:", mailError.message); }
    flash(req, "success", "Successfully invested in " + bot.name + ".");
    return res.redirect("/dashboard/bot-trading/dashboard");
  } catch (error) {
    await connection.rollback().catch(() => {});
    flash(req, "error", error.message || "Investment failed.");
    return res.redirect("back");
  } finally { connection.release(); }
}

export async function cancelBotInvestment(req, res, next) {
  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    const [[investment]] = await connection.query(
      "SELECT i.*,b.name AS bot_name FROM user_bot_investments i JOIN trading_bots b ON b.id=i.bot_id WHERE i.id=? AND i.user_id=? FOR UPDATE",
      [req.params.investment, req.user.id]
    );
    if (!investment || investment.status !== "active") throw new Error("Active bot investment not found.");
    // Trading profits were already credited to the user's account after each profitable trade.
    // Refund only the remaining investment balance after subtracting those credited profits.
    const refund = Math.max(0, Number(investment.current_balance || 0) - Number(investment.total_profit || 0));
    if (!Number.isFinite(refund)) throw new Error("Investment balance is invalid.");
    await connection.query("UPDATE user_bot_investments SET status='cancelled',updated_at=NOW() WHERE id=?", [investment.id]);
    await connection.query("UPDATE users SET account_bal=COALESCE(account_bal,0)+?,updated_at=NOW() WHERE id=?", [refund, req.user.id]);
    await connection.query(
      "INSERT INTO tp__transactions (user,plan,amount,type,created_at,updated_at) VALUES (?,?,?,'Bot Investment Refund',NOW(),NOW())",
      [req.user.id, "Bot Investment Cancelled - " + investment.bot_name, refund]
    );
    await connection.query(
      "INSERT INTO notifications (user_id,title,message,type,is_read,source_id,source_type,created_at,updated_at) VALUES (?,?,?,'info',0,?,'App\\Models\\UserBotInvestment',NOW(),NOW())",
      [req.user.id, "Bot Investment Cancelled", "Your investment in " + investment.bot_name + " was cancelled. " + refund + " has been refunded to your account.", investment.id]
    );
    await connection.commit();
    try {
      await sendUserNotificationEmail({
        to: req.user.email,
        name: req.user.name,
        subject: "Bot Investment Cancelled",
        message: "Your investment in " + investment.bot_name + " has been cancelled and " + refund + " has been refunded to your account."
      });
    } catch (mailError) { console.error("Bot cancellation email failed:", mailError.message); }
    flash(req, "success", "Investment cancelled and the current investment balance was refunded.");
    return res.redirect("/dashboard/bot-trading/dashboard");
  } catch (error) {
    await connection.rollback().catch(() => {});
    flash(req, "error", error.message || "Cancellation failed.");
    return res.redirect("back");
  } finally { connection.release(); }
}

export async function botTradingDashboard(req, res, next) {
  try {
    const [investments] = await getPool().query(
      "SELECT i.*,b.name AS bot_name,b.image AS bot_image,b.bot_type,b.description AS bot_description FROM user_bot_investments i LEFT JOIN trading_bots b ON b.id=i.bot_id WHERE i.user_id=? ORDER BY i.created_at DESC",
      [req.user.id]
    );
    const [recentTrades] = await getPool().query(
      "SELECT h.*,b.name AS bot_name FROM bot_trading_history h JOIN user_bot_investments i ON i.id=h.user_bot_investment_id LEFT JOIN trading_bots b ON b.id=i.bot_id WHERE i.user_id=? ORDER BY h.opened_at DESC LIMIT 10",
      [req.user.id]
    );
    const stats = investments.reduce(function (total, item) {
      total.total_invested += Number(item.investment_amount || 0);
      total.total_profit += Number(item.total_profit || 0);
      total.total_loss += Number(item.total_loss || 0);
      if (item.status === "active") {
        total.current_balance += Number(item.current_balance || 0);
        total.active_bots += 1;
      }
      return total;
    }, { total_invested: 0, current_balance: 0, total_profit: 0, total_loss: 0, active_bots: 0 });
    return res.render("user/bot/dashboard", { title: "Bot Trading Dashboard", investments, stats, recentTrades });
  } catch (error) { next(error); }
}

export async function botInvestmentHistory(req, res, next) {
  try {
    const [[investment]] = await getPool().query(
      "SELECT i.*,b.name AS bot_name,b.image AS bot_image,b.bot_type,b.description AS bot_description,(SELECT COUNT(*) FROM bot_trading_history h WHERE h.user_bot_investment_id=i.id AND h.result='profit') AS successful_trades,(SELECT COUNT(*) FROM bot_trading_history h WHERE h.user_bot_investment_id=i.id AND h.result<>'profit') AS failed_trades FROM user_bot_investments i JOIN trading_bots b ON b.id=i.bot_id WHERE i.id=? AND i.user_id=? LIMIT 1",
      [req.params.investment, req.user.id]
    );
    if (!investment) return res.status(404).render("errors/404", { title: "Investment not found" });
    const [trades] = await getPool().query(
      "SELECT * FROM bot_trading_history WHERE user_bot_investment_id=? ORDER BY opened_at DESC LIMIT 20",
      [investment.id]
    );
    return res.render("user/bot/history", { title: "Trading History - " + investment.bot_name, investment, trades });
  } catch (error) { next(error); }
}

export async function botInvestmentAnalytics(req, res, next) {
  try {
    const [[investment]] = await getPool().query(
      "SELECT * FROM user_bot_investments WHERE id=? AND user_id=? LIMIT 1",
      [req.params.investment, req.user.id]
    );
    if (!investment) return res.status(404).json({ error: "Investment not found" });
    const [dailyProfits] = await getPool().query(
      "SELECT DATE(closed_at) AS date,COALESCE(SUM(profit_loss),0) AS profit FROM bot_trading_history WHERE user_bot_investment_id=? AND closed_at>=DATE_SUB(CURDATE(),INTERVAL 29 DAY) GROUP BY DATE(closed_at) ORDER BY date",
      [investment.id]
    );
    const [[counts]] = await getPool().query(
      "SELECT COUNT(*) AS total_trades,SUM(result='profit') AS successful_trades FROM bot_trading_history WHERE user_bot_investment_id=?",
      [investment.id]
    );
    const total = Number(counts.total_trades || 0);
    return res.json({
      daily_profits: dailyProfits,
      total_trades: total,
      successful_trades: Number(counts.successful_trades || 0),
      success_rate: total ? Number(counts.successful_trades || 0) / total * 100 : 0,
      roi_percentage: Number(investment.investment_amount) > 0
        ? ((Number(investment.total_profit || 0) - Number(investment.total_loss || 0)) / Number(investment.investment_amount)) * 100
        : 0
    });
  } catch (error) { next(error); }
}
