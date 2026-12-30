import { getPool } from "../database/pool.js";
import { normalizeSmartsuppKey } from "../services/smartsupp.js";

export async function updateSmartsupp(req, res, next) {
  const raw = req.body.smartsupp_key;
  const key = normalizeSmartsuppKey(raw);
  const finish = (type, message) => {
    req.session.flash = { [type]: message };
    return res.redirect(303, "/admin/settings/app?tab=info");
  };
  if (typeof raw !== "string" || (raw.trim() && !key)) {
    return finish("error", "Enter only the Smartsupp chat key (letters, digits, hyphens or underscores), not the full script.");
  }
  try {
    await getPool().query("UPDATE settings SET smartsupp_key = ?, updated_at = NOW() WHERE id = 1", [key || null]);
    return finish("success", key ? "Smartsupp chat key saved." : "Smartsupp live chat disabled.");
  } catch (error) { return next(error); }
}
