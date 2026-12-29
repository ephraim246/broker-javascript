import crypto from "node:crypto";

function verificationSecrets() {
  const placeholders = new Set([
    "replace-before-deployment",
    "change-this-to-a-long-random-secret",
    "replace-with-a-different-long-random-secret"
  ]);
  const secrets = [process.env.APP_KEY, process.env.EMAIL_VERIFICATION_SECRET, process.env.SESSION_SECRET]
    .filter(function (secret) {
      return typeof secret === "string" && secret.length >= 32 && !placeholders.has(secret);
    });
  const unique = [...new Set(secrets)];
  if (!unique.length) {
    throw new Error("Set APP_KEY, EMAIL_VERIFICATION_SECRET, or a strong SESSION_SECRET (at least 32 characters) before enabling email verification.");
  }
  return unique;
}

function safeEqual(left, right) {
  const a = Buffer.from(String(left || ""), "utf8");
  const b = Buffer.from(String(right || ""), "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function emailHash(email, algorithm) {
  return crypto.createHash(algorithm).update(String(email).trim()).digest("hex");
}

function verificationPath(user, hash) {
  return "/email/verify/" + encodeURIComponent(String(user.id)) + "/" + hash;
}

function signedPayload(baseUrl, pathname, expires) {
  return new URL(baseUrl).origin + pathname + "?expires=" + expires;
}

export function createEmailVerificationUrl(user) {
  if (!user?.id || !user?.email) throw new Error("A valid user is required to create a verification link.");
  const baseUrl = process.env.APP_URL;
  if (!baseUrl) throw new Error("APP_URL must be configured before sending verification emails.");

  const expires = Math.floor(Date.now() / 1000) + (60 * 60);
  // Laravel's MustVerifyEmail notification uses SHA-1(email) in the route hash.
  const hash = emailHash(user.email, "sha1");
  const pathname = verificationPath(user, hash);
  const signature = crypto.createHmac("sha256", verificationSecrets()[0])
    .update(signedPayload(baseUrl, pathname, expires))
    .digest("hex");
  const url = new URL(pathname + "?expires=" + expires + "&signature=" + signature, baseUrl);
  return url.toString();
}

export function isValidEmailVerificationLink(user, params, query) {
  if (!user || String(user.id) !== String(params.id)) return false;
  if (!query || Object.keys(query).some(function (key) { return key !== "expires" && key !== "signature"; })) return false;

  const expires = Number(query.expires);
  if (!Number.isSafeInteger(expires) || expires <= Math.floor(Date.now() / 1000)) return false;

  // Accept both Laravel's SHA-1 route hash and the earlier JavaScript SHA-256
  // format so links already issued by the migration remain valid until expiry.
  const acceptedHashes = [
    emailHash(user.email, "sha1"),
    emailHash(user.email, "sha256"),
    crypto.createHash("sha256").update(String(user.email).trim().toLowerCase()).digest("hex")
  ];
  const matchingHash = acceptedHashes.find(function (hash) { return safeEqual(hash, params.hash); });
  if (!matchingHash) return false;

  const pathname = verificationPath(user, matchingHash);
  const payload = signedPayload(process.env.APP_URL, pathname, expires);
  return verificationSecrets().some(function (secret) {
    const expected = crypto.createHmac("sha256", secret).update(payload).digest("hex");
    return safeEqual(expected, query.signature);
  });
}

export function emailVerificationEnabled(settings) {
  if (String(process.env.EMAIL_ENABLED || "true").toLowerCase() === "false") return false;
  return settings?.enable_verification === true ||
    settings?.enable_verification === 1 ||
    String(settings?.enable_verification || "").toLowerCase() === "true";
}
