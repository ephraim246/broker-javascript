import crypto from "node:crypto";

const attempts = new Map();
const WINDOW_MS = 60 * 1000;
const MAX_ATTEMPTS = 5;

export function loginAttemptKey(identifier, ipAddress) {
  const normalized = String(identifier || "").trim().toLowerCase();
  return crypto.createHash("sha256")
    .update(normalized + ":" + String(ipAddress || "unknown"))
    .digest("hex");
}

export function loginThrottleStatus(key, now = Date.now()) {
  const entry = attempts.get(key);
  if (!entry || now - entry.startedAt >= WINDOW_MS) {
    attempts.delete(key);
    return { allowed: true, remaining: MAX_ATTEMPTS, retryAfterSeconds: 0 };
  }
  if (entry.count >= MAX_ATTEMPTS) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((WINDOW_MS - (now - entry.startedAt)) / 1000))
    };
  }
  return { allowed: true, remaining: MAX_ATTEMPTS - entry.count, retryAfterSeconds: 0 };
}

export function recordFailedLogin(key, now = Date.now()) {
  const entry = attempts.get(key);
  if (!entry || now - entry.startedAt >= WINDOW_MS) {
    attempts.set(key, { count: 1, startedAt: now });
  } else {
    entry.count += 1;
  }
}

export function clearLoginAttempts(key) {
  attempts.delete(key);
}
