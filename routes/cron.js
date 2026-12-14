import { Router } from "express";
import { timingSafeEqual } from "node:crypto";
import { runAutomaticBotTrading } from "../services/botTradingEngine.js";

const router = Router();

router.get("/cron/bot-trading", async function (req, res) {
  const configuredKey = String(process.env.CRON_KEY || "");
  const suppliedKey = String(req.query.key || "");
  if (!configuredKey || configuredKey.length !== suppliedKey.length ||
      !timingSafeEqual(Buffer.from(configuredKey), Buffer.from(suppliedKey))) {
    return res.status(403).json({ error: "Unauthorized" });
  }
  try {
    const result = await runAutomaticBotTrading();
    return res.json(result);
  } catch (error) {
    console.error("Automatic bot trading failed:", error);
    return res.status(500).json({ error: "Automatic bot trading failed" });
  }
});

export default router;
