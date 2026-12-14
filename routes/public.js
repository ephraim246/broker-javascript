import { Router } from "express";
import { telegramWebhook } from "../controllers/telegramBotController.js";
import { home, staticPage, sendContact } from "../controllers/publicController.js";
import { changeLanguage, switchLanguage, getCurrentLanguage } from "../controllers/languageController.js";
const router = Router();
router.post("/change-language", changeLanguage);
router.get("/language/:locale", switchLanguage);
router.get("/current-language", getCurrentLanguage);
router.get("/", home);
router.get("/ref/:id", async (req, res, next) => {
  try {
    const username = String(req.params.id || "").trim();
    const [[referrer]] = await (await import("../database/pool.js")).getPool().query(
      "SELECT id FROM users WHERE username = ? LIMIT 1",
      [username]
    );
    delete req.session.refBy;
    if (referrer) req.session.refBy = username;
    return res.redirect("/register");
  } catch (error) {
    return next(error);
  }
});
router.get("/about", staticPage("about", "About"));
router.get("/licensing", staticPage("licensing", "Licensing, Regulation and Registration"));
router.get("/faq", staticPage("faq", "Frequently Asked Questions"));
router.get("/terms", staticPage("terms", "Terms of Service"));
router.get("/privacy", staticPage("privacy", "Privacy Policy"));
router.get("/contacts", staticPage("contact", "Contact"));
router.get("/contact", staticPage("contact", "Contact"));
router.post("/contact", sendContact);
router.post("/sendcontact", sendContact);
router.get("/real-estate", staticPage("real-estate", "Real Estate"));
router.get("/why-us", staticPage("whyus", "Why Us"));
router.get("/regulation", staticPage("regulation", "Regulation"));
router.get("/etfs", staticPage("etfs", "ETFs"));
router.get("/forex", staticPage("forex", "Forex"));
router.get("/for-traders", staticPage("fortrader", "For Traders"));
router.get("/cryptocurrencies", staticPage("cryptocurrencies", "Cryptocurrencies"));
router.get("/trading-conditions", staticPage("trading-conditions", "Trading Conditions"));
router.get("/indices", staticPage("indices", "Indices"));
router.get("/shares", staticPage("shares", "Shares"));
// The Laravel source has no resources/views/home/nfts.blade.php template, so this route is held until its original page is located.
router.get("/nfts", staticPage("nfts", "NFTs"));
router.get("/trade", staticPage("trade", "Trade"));
router.get("/automate", staticPage("automate", "Automate"));
router.get("/copy", staticPage("copy", "Copy Trading"));
router.get("/tradings", staticPage("about", "About"));
router.get("/trading", staticPage("about", "About"));
router.get("/index", staticPage("index", "Home"));
router.get("/get-started", telegramWebhook);
router.post("/get-started", telegramWebhook);

export default router;
