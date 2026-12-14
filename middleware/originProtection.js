const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const EXEMPT_PREFIXES = ["/api/", "/cron", "/run-crypto-update", "/run-market-update", "/fetchMarket", "/market/prices", "/stripe/webhook", "/get-started"];

function requestHost(req) {
  return String(req.get ? req.get("host") || "" : req.headers?.host || "").toLowerCase();
}

function hostFromUrl(value) {
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.host.toLowerCase();
  } catch {
    return null;
  }
}

export function protectCrossOriginRequests(req, res, next) {
  if (SAFE_METHODS.has(String(req.method || "GET").toUpperCase())) return next();
  const path = String(req.originalUrl || req.path || "").split("?")[0];
  if (EXEMPT_PREFIXES.some(function (prefix) { return path === prefix || path.startsWith(prefix + "/"); })) return next();

  const fetchSite = String(req.get ? req.get("sec-fetch-site") || "" : req.headers?.["sec-fetch-site"] || "").toLowerCase();
  if (fetchSite === "cross-site") {
    return res.status(403).send("Cross-origin request blocked.");
  }

  const origin = req.get ? req.get("origin") : req.headers?.origin;
  const referer = req.get ? req.get("referer") : req.headers?.referer;
  const source = origin || referer;
  if (!source) return next();

  const sourceHost = hostFromUrl(source);
  const currentHost = requestHost(req);
  if (!sourceHost || !currentHost || sourceHost !== currentHost) {
    return res.status(403).send("Cross-origin request blocked.");
  }
  return next();
}
