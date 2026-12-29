export function validateSessionSecret(env) {
  const config = env || process.env;
  if (config.NODE_ENV !== "production") return;
  const secret = String(config.SESSION_SECRET || "");
  if (secret.length < 32 || secret === "replace-before-deployment" || secret === "change-this-to-a-long-random-secret") {
    throw new Error("Production requires a unique SESSION_SECRET containing at least 32 characters.");
  }
}
