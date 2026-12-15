import { getPool } from "../database/pool.js";

function apiBase() {
  return String(process.env.PAYPAL_MODE || "sandbox").toLowerCase() === "live"
    ? "https://api-m.paypal.com"
    : "https://api-m.sandbox.paypal.com";
}

async function credentials() {
  const envClientId = process.env.PAYPAL_CLIENT_ID;
  const envClientSecret = process.env.PAYPAL_CLIENT_SECRET;
  if (envClientId && envClientSecret) return { clientId: envClientId, clientSecret: envClientSecret };
  const [[settings]] = await getPool().query("SELECT pp_ci, pp_cs FROM settings WHERE id = 1 LIMIT 1");
  const clientId = envClientId || settings?.pp_ci;
  const clientSecret = envClientSecret || settings?.pp_cs;
  if (!clientId || !clientSecret) {
    throw new Error("PayPal is not configured. Save the PayPal client ID and secret in Admin > Payment Settings.");
  }
  return { clientId, clientSecret };
}

async function accessToken(config) {
  const auth = Buffer.from(config.clientId + ":" + config.clientSecret).toString("base64");
  const response = await fetch(apiBase() + "/v1/oauth2/token", {
    method: "POST",
    headers: { Authorization: "Basic " + auth, "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=client_credentials",
    signal: AbortSignal.timeout(15000)
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || !body.access_token) {
    throw new Error(body.error_description || body.message || "PayPal authentication failed.");
  }
  return body.access_token;
}

const ZERO_DECIMAL_CURRENCIES = new Set(["BIF", "CLP", "DJF", "GNF", "JPY", "KMF", "KRW", "PYG", "RWF", "UGX", "VND", "VUV", "XAF", "XOF", "XPF"]);
const THREE_DECIMAL_CURRENCIES = new Set(["BHD", "JOD", "KWD", "OMR", "TND"]);

export function paypalAmountValue(amount, currency = "USD") {
  const value = Number(amount);
  if (!Number.isFinite(value) || value <= 0 || value > 100000000) {
    throw new Error("PayPal deposit amount is invalid.");
  }
  const code = String(currency || "USD").toUpperCase();
  const decimals = ZERO_DECIMAL_CURRENCIES.has(code) ? 0 : THREE_DECIMAL_CURRENCIES.has(code) ? 3 : 2;
  const factor = 10 ** decimals;
  const rounded = Math.round(value * factor);
  if (Math.abs(value * factor - rounded) > 0.000001) {
    throw new Error("PayPal deposit amount has too many decimal places for " + code + ".");
  }
  return (rounded / factor).toFixed(decimals);
}

export async function createPayPalOrder({ amount, currency, userId, depositReference }) {
  const config = await credentials();
  const token = await accessToken(config);
  const currencyCode = String(currency || "USD").toUpperCase();
  const value = paypalAmountValue(amount, currencyCode);
  if (!/^[A-Z]{3}$/.test(currencyCode)) throw new Error("PayPal requires a valid three-letter currency code.");
  const response = await fetch(apiBase() + "/v2/checkout/orders", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
      Prefer: "return=representation"
    },
    body: JSON.stringify({
      intent: "CAPTURE",
      purchase_units: [{
        reference_id: String(depositReference),
        custom_id: String(userId),
        description: "Broker account deposit",
        amount: { currency_code: currencyCode, value }
      }],
      application_context: {
        shipping_preference: "NO_SHIPPING",
        user_action: "PAY_NOW"
      }
    }),
    signal: AbortSignal.timeout(20000)
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || !body.id || !["CREATED", "PAYER_ACTION_REQUIRED"].includes(body.status)) {
    throw new Error(body.message || body.details?.[0]?.description || "PayPal could not create the payment order.");
  }
  return { id: String(body.id), status: String(body.status), links: body.links || [] };
}

export async function capturePayPalOrder(orderId) {
  if (!/^[A-Z0-9-]{10,64}$/i.test(String(orderId || ""))) {
    throw new Error("PayPal order reference is invalid.");
  }
  const config = await credentials();
  const token = await accessToken(config);
  const response = await fetch(apiBase() + "/v2/checkout/orders/" + encodeURIComponent(orderId) + "/capture", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
      Prefer: "return=representation"
    },
    body: "{}",
    signal: AbortSignal.timeout(20000)
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || !body.id) {
    const issue = body.details?.[0]?.description || body.message;
    throw new Error(issue || "PayPal could not capture this payment.");
  }
  return body;
}


export async function getPayPalOrder(orderId) {
  if (!/^[A-Z0-9-]{10,64}$/i.test(String(orderId || ""))) {
    throw new Error("PayPal order reference is invalid.");
  }
  const config = await credentials();
  const token = await accessToken(config);
  const response = await fetch(apiBase() + "/v2/checkout/orders/" + encodeURIComponent(orderId), {
    headers: { Authorization: "Bearer " + token, Accept: "application/json" },
    signal: AbortSignal.timeout(15000)
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || !body.id) {
    throw new Error(body.message || "PayPal order status could not be retrieved.");
  }
  return body;
}
