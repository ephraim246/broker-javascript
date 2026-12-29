import { createHash } from "node:crypto";
import { getPool } from "../database/pool.js";

export function hashSanctumToken(token) {
  return createHash("sha256").update(String(token)).digest("hex");
}

export async function requireApiUser(req, res, next) {
  try {
    let user = null;
    let record = null;

    // Sanctum accepts stateful browser sessions before bearer tokens.
    if (req.session?.userId) {
      const [[sessionUser]] = await getPool().query(
        "SELECT * FROM users WHERE id = ? LIMIT 1",
        [req.session.userId]
      );
      user = sessionUser || null;
    }

    if (!user) {
      const authorization = String(req.get("authorization") || "");
      const match = authorization.match(/^Bearer\s+(\d+)\|([A-Za-z0-9]+)$/i);
      if (!match) return res.status(401).json({ message: "Unauthenticated." });

      const tokenId = Number(match[1]);
      if (!Number.isSafeInteger(tokenId) || tokenId < 1) {
        return res.status(401).json({ message: "Unauthenticated." });
      }

      const [[tokenRecord]] = await getPool().query(
        "SELECT id, tokenable_id FROM personal_access_tokens WHERE id = ? AND token = ? AND tokenable_type = ? LIMIT 1",
        [tokenId, hashSanctumToken(match[2]), "App\\Models\\User"]
      );
      if (!tokenRecord) return res.status(401).json({ message: "Unauthenticated." });
      record = tokenRecord;

      const [[tokenUser]] = await getPool().query(
        "SELECT * FROM users WHERE id = ? LIMIT 1",
        [record.tokenable_id]
      );
      user = tokenUser || null;
      if (!user) return res.status(401).json({ message: "Unauthenticated." });

      await getPool().query(
        "UPDATE personal_access_tokens SET last_used_at = NOW(), updated_at = NOW() WHERE id = ?",
        [record.id]
      );
    }

    delete user.password;
    delete user.remember_token;
    delete user.two_factor_recovery_codes;
    delete user.two_factor_secret;
    req.apiToken = record;
    req.user = user;
    return next();
  } catch (error) {
    if (error.code === "ER_NO_SUCH_TABLE") {
      return res.status(500).json({ message: "API token storage is not installed. Apply the Sanctum token migration." });
    }
    return next(error);
  }
}
