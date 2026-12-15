import { getPool } from "../database/pool.js";

export async function blockBlacklistedIp(req, res, next) {
  try {
    const address = String(req.ip || "").trim();
    if (!address) return next();
    const [[blocked]] = await getPool().query(
      "SELECT id FROM ipaddresses WHERE ipaddress = ? LIMIT 1",
      [address]
    );
    if (blocked) {
      return res.status(403).render("errors/status", {
        title: "Access restricted",
        statusCode: 403
      });
    }
    return next();
  } catch (error) {
    return next(error);
  }
}
