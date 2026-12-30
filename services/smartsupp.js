// Only accept the public chat installation key, never a pasted script or API token.
export function normalizeSmartsuppKey(value) {
  const key = typeof value === "string" ? value.trim() : "";
  return /^[A-Za-z0-9_-]{1,128}$/.test(key) ? key : "";
}

// Enable the official widget on customer-facing pages, including an admin's
// impersonated customer view. Do not expose the privileged admin console to it.
export function smartsuppMode(path) {
  const url = String(path || "/").toLowerCase().replace(/\/+$/, "") || "/";
  return url.startsWith("/admin") ? "" : "widget";
}
