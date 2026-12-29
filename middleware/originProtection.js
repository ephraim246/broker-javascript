const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const EXEMPT_PREFIXES = ["/api/", "/cron", "/run-crypto-update", "/run-market-update", "/fetchMarket", "/market/prices", "/stripe/webhook", "/coinpayments/ipn", "/get-started"];
const STATE_CHANGING_GET_PATHS = [
  /^\/admin\/dashboard\/(?:deleteplan|deletesignal|deleteloan|deldeposit|pdeposit|clear-activity|clearacct|uublock|uunblock|off_mem_plan_status|on_mem_plan_status|trashsignal)\/[^/]+$/,
  /^\/admin\/dashboard\/(?:loanas|markas|signalmarkas)\/[^/]+\/[^/]+$/,
  /^\/admin\/dashboard\/loan\/[^/]+$/,
  /^\/admin\/(?:delete-master-account|delete-sub-account|delete-signal|delete-course|delete-lesson|delete-cat|delete-id|publish-signals)\/[^/]+$/,
  /^\/admin\/dashboard\/(?:delsub|delfaq|deltestimony)\/[^/]+$/,
  /^\/admin\/dashboard\/clearcache$/,
  /^\/admin\/delete-id$/,
];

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
  const method = String(req.method || "GET").toUpperCase();
  const path = String(req.originalUrl || req.path || "").split("?")[0];
  const stateChangingGet = method === "GET" && STATE_CHANGING_GET_PATHS.some(function (pattern) { return pattern.test(path); });
  if (SAFE_METHODS.has(method) && !stateChangingGet) return next();
  if (EXEMPT_PREFIXES.some(function (prefix) { return path === prefix || path.startsWith(prefix + "/"); })) return next();

  // Allow login submissions from visitors using different network paths/origins.
  // Keep origin protection enabled for all other state-changing requests.
  if (method === "POST" && (path === "/login" || path === "/admin/login" || path === "/adminlogin/login")) return next();

  const fetchSite = String(req.get ? req.get("sec-fetch-site") || "" : req.headers?.["sec-fetch-site"] || "").toLowerCase();
  const origin = req.get ? req.get("origin") : req.headers?.origin;
  const referer = req.get ? req.get("referer") : req.headers?.referer;

  // Validate the actual source host before relying on Fetch Metadata.
  // This supports users opening the same site through its LAN IP address
  // while continuing to reject requests from a different website.
  if (String(origin || "").toLowerCase() === "null" && fetchSite === "same-origin") {
    return next();
  }

  const source = origin || referer;
  if (source) {
    const sourceHost = hostFromUrl(source);
    const currentHost = requestHost(req);
    if (!sourceHost || !currentHost || sourceHost !== currentHost) {
      return res.status(403).send("Cross-origin request blocked.");
    }
    return next();
  }

  // If the browser identifies a cross-site request but provides no verifiable
  // Origin or Referer, reject it rather than weakening the protection.
  if (fetchSite === "cross-site") {
    return res.status(403).send("Cross-origin request blocked.");
  }

  return next();
}
