import { createHash, timingSafeEqual } from "node:crypto";
import { getPool } from "../database/pool.js";

export async function requireSanctum(req, res, next) {
  try {
    const authorization = String(req.get("authorization") || "");
    const match = authorization.match(/^Bearer\s+(.+)$/i);
    if (match) {
      const supplied = match[1].trim();
      const separator = supplied.indexOf("|");
      if (separator < 1) return res.status(401).json({ message: "Unauthenticated." });
      const tokenId = supplied.slice(0, separator);
      const plainTextToken = supplied.slice(separator + 1);
      if (!/^\d+$/.test(tokenId) || !plainTextToken) {
        return res.status(401).json({ message: "Unauthenticated." });
      }

      const digest = createHash("sha256").update(plainTextToken).digest("hex");
      const [[record]] = await getPool().query(
        "SELECT id, tokenable_id, token FROM personal_access_tokens WHERE id = ? AND tokenable_type = 'App\\\\Models\\\\User' LIMIT 1",
        [tokenId]
      );
      if (!record) return res.status(401).json({ message: "Unauthenticated." });
      const stored = String(record.token || "");
      const valid = stored.length === digest.length &&
        timingSafeEqual(Buffer.from(stored, "hex"), Buffer.from(digest, "hex"));
      if (!valid) return res.status(401).json({ message: "Unauthenticated." });

      const [[user]] = await getPool().query(
        "SELECT * FROM users WHERE id = ? AND status = 'active' LIMIT 1",
        [record.tokenable_id]
      );
      if (!user) return res.status(401).json({ message: "Unauthenticated." });
      await getPool().query(
        "UPDATE personal_access_tokens SET last_used_at = NOW(), updated_at = NOW() WHERE id = ?",
        [record.id]
      );
      req.user = user;
      return next();
    }

    const userId = req.session && req.session.userId;
    if (!userId) return res.status(401).json({ message: "Unauthenticated." });
    const [[user]] = await getPool().query(
      "SELECT * FROM users WHERE id = ? AND status = 'active' LIMIT 1",
      [userId]
    );
    if (!user) return res.status(401).json({ message: "Unauthenticated." });
    req.user = user;
    return next();
  } catch (error) {
    if (error.code === "ER_NO_SUCH_TABLE") {
      return res.status(500).json({ message: "Sanctum token table is missing from the database." });
    }
    return next(error);
  }
}
