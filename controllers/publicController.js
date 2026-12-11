import { getPool } from "../database/pool.js";

async function rowsOrEmpty(sql, params = []) {
  try {
    const [rows] = await getPool().query(sql, params);
    return rows;
  } catch (error) {
    // A missing optional table should not prevent the public site loading.
    console.error("Optional homepage query failed:", error.message);
    return [];
  }
}

async function getBitcoinStats() {
  const fallback = { price: 0, volume_24h: 0, ath: 0, circulating_supply: 0, change_24h_percent: 0, market_cap: 0 };
  try {
    const response = await fetch("https://api.coingecko.com/api/v3/coins/bitcoin");
    if (!response.ok) return fallback;
    const data = await response.json();
    const market = data.market_data || {};
    return {
      price: market.current_price?.usd || 0,
      volume_24h: market.total_volume?.usd || 0,
      ath: market.ath?.usd || 0,
      circulating_supply: market.circulating_supply || 0,
      change_24h_percent: market.price_change_percentage_24h || 0,
      market_cap: market.market_cap?.usd || 0
    };
  } catch (error) {
    console.error("Bitcoin statistics request failed:", error.message);
    return fallback;
  }
}

export async function home(req, res, next) {
  try {
    const [userCount, plans, depositsTotal, withdrawalsTotal, faqs, testimonials, withdrawals, deposits, btcStats, mainPlans, promoPlans] = await Promise.all([
      rowsOrEmpty("SELECT COUNT(*) AS total FROM users"),
      rowsOrEmpty("SELECT * FROM plans"),
      rowsOrEmpty("SELECT SUM(amount) AS total FROM deposits WHERE status = ?", ["Processed"]),
      rowsOrEmpty("SELECT SUM(amount) AS total FROM withdrawals WHERE status = ?", ["Processed"]),
      rowsOrEmpty("SELECT * FROM faqs ORDER BY id DESC"),
      rowsOrEmpty("SELECT * FROM testimonies ORDER BY id DESC"),
      rowsOrEmpty("SELECT * FROM withdrawals ORDER BY id DESC LIMIT 7"),
      rowsOrEmpty("SELECT * FROM deposits ORDER BY id DESC LIMIT 7"),
      getBitcoinStats(),
      rowsOrEmpty("SELECT * FROM plans WHERE type = ?", ["Main"]),
      rowsOrEmpty("SELECT * FROM plans WHERE type = ?", ["Promo"])
    ]);
    res.render("home/index", {
      title: res.locals.settings?.site_title || "Home",
      total_users: userCount[0]?.total || 0,
      plans,
      total_deposits: depositsTotal,
      total_withdrawals: withdrawalsTotal,
      faqs,
      test: testimonials,
      withdrawals,
      deposits,
      btcStats,
      mplans: mainPlans,
      pplans: promoPlans
    });
  } catch (error) {
    next(error);
  }
}

export function staticPage(view, title) {
  return function (req, res, next) {
    res.render("home/" + view, { title }, next);
  };
}
