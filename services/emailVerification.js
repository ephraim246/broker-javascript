import crypto from "node:crypto";

function verificationSecret() {
  const secret = process.env.EMAIL_VERIFICATION_SECRET || process.env.APP_KEY || process.env.SESSION_SECRET;
  const placeholders = new Set([
    "replace-before-deployment",
    "change-this-to-a-long-random-secret",
    "replace-with-a-different-long-random-secret"
  ]);
  if (!secret || secret.length < 32 || placeholders.has(secret)) {
    throw new Error("Set EMAIL_VERIFICATION_SECRET or a strong SESSION_SECRET (at least 32 characters) before enabling email verification.");
  }
  return secret;
}

function safeEqual(left, right) {
  const a = Buffer.from(String(left || ""), "utf8");
  const b = Buffer.from(String(right || ""), "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function createEmailVerificationUrl(user) {
  if (!user?.id || !user?.email) throw new Error("A valid user is required to create a verification link.");
  const baseUrl = process.env.APP_URL;
  if (!baseUrl) throw new Error("APP_URL must be configured before sending verification emails.");

  const expires = Math.floor(Date.now() / 1000) + (60 * 60);
  const emailHash = crypto.createHash("sha256").update(String(user.email).trim().toLowerCase()).digest("hex");
  const pathname = "/email/verify/" + encodeURIComponent(String(user.id)) + "/" + emailHash;
  const signedPayload = new URL(baseUrl).origin + pathname + "?expires=" + expires;
  const signature = crypto.createHmac("sha256", verificationSecret()).update(signedPayload).digest("hex");
  const url = new URL(pathname + "?expires=" + expires + "&signature=" + signature, baseUrl);
  return url.toString();
}

export function isValidEmailVerificationLink(user, params, query) {
  if (!user || String(user.id) !== String(params.id)) return false;

  if (!query || Object.keys(query).some(function (key) { return key !== "expires" && key !== "signature"; })) return false;

  const expires = Number(query.expires);
  if (!Number.isSafeInteger(expires) || expires <= Math.floor(Date.now() / 1000)) return false;

  const emailHash = crypto.createHash("sha256").update(String(user.email).trim().toLowerCase()).digest("hex");
  if (!safeEqual(emailHash, params.hash)) return false;

  const pathname = "/email/verify/" + encodeURIComponent(String(user.id)) + "/" + emailHash;
  const appOrigin = new URL(process.env.APP_URL).origin;
  const signedPayload = appOrigin + pathname + "?expires=" + expires;
  const expected = crypto.createHmac("sha256", verificationSecret()).update(signedPayload).digest("hex");
  return safeEqual(expected, query.signature);
}

export function emailVerificationEnabled(settings) {
  return settings?.enable_verification === true ||
    settings?.enable_verification === 1 ||
    String(settings?.enable_verification || "").toLowerCase() === "true";
}
