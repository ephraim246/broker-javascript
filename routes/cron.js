import { Router } from "express";
import { timingSafeEqual } from "node:crypto";
import { runAutomaticBotTrading } from "../services/botTradingEngine.js";
import { processAutomaticRoi } from "../controllers/autoRoiController.js";
import { runAutomaticCopyTrading } from "../services/copyTradingEngine.js";
import { runAutomaticTrading } from "../services/automaticTradingEngine.js";
import { runAutomaticInvestmentRoi } from "../services/automaticInvestmentRoi.js";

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
\nrouter.get("/cron/roi", async function (req, res, next) {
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
\nrouter.get("/cron/copy-trading", async function (req, res) {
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
