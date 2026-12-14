import { Router } from "express";
import { timingSafeEqual } from "node:crypto";
import { runAutomaticBotTrading } from "../services/botTradingEngine.js";
import { processAutomaticRoi } from "../controllers/autoRoiController.js";
import { runAutomaticCopyTrading } from "../services/copyTradingEngine.js";
import { runAutomaticTrading } from "../services/automaticTradingEngine.js";
import { runAutomaticInvestmentRoi } from "../services/automaticInvestmentRoi.js";
import { updateCryptoPrices } from "../services/cryptoPriceUpdater.js";
import { updateMarketInstruments } from "../services/marketInstrumentUpdater.js";
import { cleanupOldNotifications } from "../services/notificationCleanup.js";
import { collectMarketPriceHistory } from "../services/marketPriceHistory.js";

const router = Router();

function authorizeCron(req, res) {
  const configuredKey = String(process.env.CRON_KEY || "");
  const suppliedKey = String(req.query.key || "");
  if (!configuredKey || configuredKey.length !== suppliedKey.length ||
      !timingSafeEqual(Buffer.from(configuredKey), Buffer.from(suppliedKey))) {
    res.status(403).json({ error: "Unauthorized" });
    return false;
  }
  return true;
}



router.get("/run-crypto-update", async function (req, res) {
  if (!authorizeCron(req, res)) return;
  try {
    return res.json(await updateCryptoPrices());
  } catch (error) {
    console.error("Crypto price update failed:", error);
    return res.status(500).json({ error: "Crypto price update failed", details: error.message });
  }
});

router.get("/run-market-update", async function (req, res) {
  if (!authorizeCron(req, res)) return;
  try {
    const forexOnly = req.query["forex-only"] === "true";
    return res.json(await updateMarketInstruments({ forexOnly }));
  } catch (error) {
    console.error("Market instrument update failed:", error);
    return res.status(500).json({ error: "Market instrument update failed", details: error.message });
  }
});

router.get("/fetchMarket", async function (req, res) {
  if (!authorizeCron(req, res)) return;
  try {
    const crypto = await updateCryptoPrices();
    const market = await updateMarketInstruments();
    return res.json({ success: true, crypto, market });
  } catch (error) {
    console.error("Scheduled market update failed:", error);
    return res.status(500).json({ error: "Scheduled market update failed", details: error.message });
  }
});



router.get("/market/prices", async function (req, res) {
  if (!authorizeCron(req, res)) return;
  try {
    return res.json(await collectMarketPriceHistory());
  } catch (error) {
    console.error("Market price history collection failed:", error);
    return res.status(500).json({ error: "Market price history collection failed" });
  }
});

router.get("/cron/notifications-cleanup", async function (req, res) {
  if (!authorizeCron(req, res)) return;
  try {
    const days = req.query.days;
    const readOnly = req.query["read-only"] === "true";
    return res.json(await cleanupOldNotifications({ days, readOnly }));
  } catch (error) {
    console.error("Notification cleanup failed:", error);
    return res.status(500).json({ error: "Notification cleanup failed" });
  }
});

router.get("/cron", async function (req, res) {
  if (!authorizeCron(req, res)) return;
  try {
    const investmentRoi = await runAutomaticInvestmentRoi();
    const trading = await runAutomaticTrading();
    const copyTrading = await runAutomaticCopyTrading();
    const botTrading = await runAutomaticBotTrading();
    return res.json({ success: true, investmentRoi, trading, copyTrading, botTrading });
  } catch (error) {
    console.error("Automatic task scheduler failed:", error);
    return res.status(500).json({ error: "Automatic task scheduler failed" });
  }
});
router.get("/cron/roi", async function (req, res, next) {
  if (!authorizeCron(req, res)) return;
  return processAutomaticRoi(req, res, next);
});



router.get("/cron/trading", async function (req, res) {
  if (!authorizeCron(req, res)) return;
  try {
    const result = await runAutomaticTrading();
    return res.json(result);
  } catch (error) {
    console.error("Automatic trading failed:", error);
    return res.status(500).json({ error: "Automatic trading failed" });
  }
});
router.get("/cron/copy-trading", async function (req, res) {
  if (!authorizeCron(req, res)) return;
  try {
    const result = await runAutomaticCopyTrading();
    return res.json(result);
  } catch (error) {
    console.error("Automatic copy trading failed:", error);
    return res.status(500).json({ error: "Automatic copy trading failed" });
  }
});

router.get("/cron/bot-trading", async function (req, res) {
  if (!authorizeCron(req, res)) return;
  try {
    const result = await runAutomaticBotTrading();
    return res.json(result);
  } catch (error) {
    console.error("Automatic bot trading failed:", error);
    return res.status(500).json({ error: "Automatic bot trading failed" });
  }
});

export default router;
