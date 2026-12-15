import { getPool } from "../database/pool.js";

function apiBase() {
  return String(process.env.PAYPAL_MODE || "sandbox").toLowerCase() === "live"
    ? "https://api-m.paypal.com"
    : "https://api-m.sandbox.paypal.com";
}

async function credentials() {
  const [[settings]] = await getPool().query("SELECT pp_ci, pp_cs FROM settings WHERE id = 1 LIMIT 1");
  const clientId = process.env.PAYPAL_CLIENT_ID || settings?.pp_ci;
  const clientSecret = process.env.PAYPAL_CLIENT_SECRET || settings?.pp_cs;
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

export function paypalAmountValue(amount) {
  const value = Number(amount);
  if (!Number.isFinite(value) || value <= 0 || value > 100000000) {
    throw new Error("PayPal deposit amount is invalid.");
  }
  return value.toFixed(2);
}

export async function createPayPalOrder({ amount, currency, userId, depositReference }) {
  const config = await credentials();
  const token = await accessToken(config);
  const value = paypalAmountValue(amount);
  const currencyCode = String(currency || "USD").toUpperCase();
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
