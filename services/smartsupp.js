// Only accept the public chat installation key, never a pasted script or API token.
export function normalizeSmartsuppKey(value) {
  const key = typeof value === "string" ? value.trim() : "";
  return /^[A-Za-z0-9_-]{1,128}$/.test(key) ? key : "";
}

// Keep the external script off administrative, authentication, identity,
// credential and payment forms. Those pages can link to public support.
const publicPaths = new Set(["/", "/index", "/about", "/licensing", "/faq", "/terms", "/privacy", "/contacts", "/contact", "/real-estate", "/why-us", "/regulation", "/etfs", "/forex", "/for-traders", "/cryptocurrencies", "/commodities", "/trading-conditions", "/indices", "/shares", "/nfts", "/trade", "/automate", "/copy", "/tradings", "/trading"]);
export function smartsuppMode(path, session = {}) {
  const url = String(path || "/").toLowerCase().replace(/\/+$/, "") || "/";
  if (url.startsWith("/admin") || session.adminId) return "";
  if (publicPaths.has(url)) return "widget";
  if (url === "/dashboard" || url.startsWith("/dashboard/") || url.startsWith("/plans") || url.startsWith("/notifications")) {
    // Use a separate support page for sensitive user routes.
    if (/(account-settings|accountdetails|api-tokens|verify-account|kyc|deposit|withdraw|payment|paystack|stripe|binance|cpay|get-method|loan|security|transfer-funds|connect-wallet|subtrade|\/invest$|\/contract\/)/.test(url)) return "link";
    return "widget";
  }
  return "link";
}
