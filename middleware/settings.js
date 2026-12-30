import { normalizeSmartsuppKey, smartsuppMode } from "../services/smartsupp.js";
import { getPool } from "../database/pool.js";
export async function attachSettings(req, res, next) {
  try {
    const [rows] = await getPool().query("SELECT * FROM settings WHERE id = 1 LIMIT 1");
    res.locals.settings = rows[0] || { site_name: process.env.SITE_NAME || "Broker" };
    res.locals.smartsuppKey = normalizeSmartsuppKey(rows[0]?.smartsupp_key);
    res.locals.chatMode = smartsuppMode(req.path, req.session);
    next();
  } catch (error) {
    if (process.env.NODE_ENV === "production") return next(error);
    res.locals.settings = { site_name: process.env.SITE_NAME || "Broker" };
    next();
  }
}
