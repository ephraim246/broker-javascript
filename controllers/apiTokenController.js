import { createHash, randomBytes } from "node:crypto";
import { getPool } from "../database/pool.js";

const USER_TOKEN_TYPE = "App\\Models\\User";

async function renderTokens(req, res, createdToken) {
  const [tokens] = await getPool().query(
    "SELECT id, name, last_used_at, created_at FROM personal_access_tokens WHERE tokenable_type = ? AND tokenable_id = ? ORDER BY id DESC",
    [USER_TOKEN_TYPE, req.user.id]
  );
  return res.render("user/api-tokens", {
    title: "API Tokens",
    tokens,
    createdToken: createdToken || null
  });
}

export async function apiTokensPage(req, res, next) {
  try { return await renderTokens(req, res, null); }
  catch (error) { return next(error); }
}

export async function createApiToken(req, res, next) {
  try {
    const name = String(req.body.name || "").trim();
    if (!name || name.length > 255) {
      req.session.flash = { message: "Enter a token name between 1 and 255 characters." };
      return res.redirect("/dashboard/api-tokens");
    }
    const plainTextToken = randomBytes(32).toString("hex");
    const digest = createHash("sha256").update(plainTextToken).digest("hex");
    const [result] = await getPool().query(
      "INSERT INTO personal_access_tokens (tokenable_type, tokenable_id, name, token, abilities, created_at, updated_at) VALUES (?, ?, ?, ?, ?, NOW(), NOW())",
      [USER_TOKEN_TYPE, req.user.id, name, digest, JSON.stringify(["*"])]
    );
    return await renderTokens(req, res, String(result.insertId) + "|" + plainTextToken);
  } catch (error) { return next(error); }
}

export async function deleteApiToken(req, res, next) {
  try {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) {
      req.session.flash = { message: "Invalid API token." };
      return res.redirect("/dashboard/api-tokens");
    }
    const [result] = await getPool().query(
      "DELETE FROM personal_access_tokens WHERE id = ? AND tokenable_type = ? AND tokenable_id = ?",
      [id, USER_TOKEN_TYPE, req.user.id]
    );
    req.session.flash = result.affectedRows
      ? { success: "API token revoked successfully." }
      : { message: "That API token was not found." };
    return res.redirect("/dashboard/api-tokens");
  } catch (error) { return next(error); }
}
