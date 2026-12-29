import { getPool } from "../database/pool.js";
import { findTermsPrivacyById } from "../models/termsPrivacy.js";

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

export async function privacyPage(req, res, next) {
  try {
    const terms = await findTermsPrivacyById(1);
    return res.render("home/privacy", {
      title: "Privacy Policy",
      terms: terms || { description: "", useterms: "yes" }
    });
  } catch (error) {
    return next(error);
  }
}

export function staticPage(view, title) {
  return function (req, res, next) {
    res.render("home/" + view, { title }, next);
  };
}

export async function sendContact(req,res,next){
  try{
    const name=String(req.body.name||"").trim();
    const email=String(req.body.email||"").trim();
    const subject=String(req.body.subject||"").trim();
    const message=String(req.body.message||"").trim();
    if(!email||!subject||!message||message.length>10000||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){
      req.session.flash={message:"Enter a valid email, subject and message (maximum 10,000 characters)."};
      return res.redirect("back");
    }
    const [[settings]]=await getPool().query("SELECT site_name,contact_email FROM settings WHERE id=1 LIMIT 1");
    if(!settings?.contact_email||!process.env.SMTP_HOST||!process.env.SMTP_USER||!process.env.SMTP_PASS){
      req.session.flash={message:"The contact email service is not configured yet. Please try again later."};
      return res.status(503).redirect("back");
    }
    const nodemailer=(await import("nodemailer")).default;
    const transporter=nodemailer.createTransport({host:process.env.SMTP_HOST,port:Number(process.env.SMTP_PORT||587),secure:String(process.env.SMTP_SECURE||"false")==="true",auth:{user:process.env.SMTP_USER,pass:process.env.SMTP_PASS}});
    await transporter.sendMail({from:process.env.SMTP_FROM||process.env.SMTP_USER,to:settings.contact_email,replyTo:email,subject:subject+" — "+email,text:"From: "+(name||"Website visitor")+" <"+email+">\n\n"+message.slice(0,3500)});
    req.session.flash={success:"Your message was sent successfully."};
    return res.redirect("back");
  }catch(error){next(error)}
}
