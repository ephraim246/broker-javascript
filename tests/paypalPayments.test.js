import test from "node:test";
import assert from "node:assert/strict";
import { paypalAmountValue, createPayPalOrder, capturePayPalOrder, getPayPalOrder } from "../services/paypalPayments.js";

test("PayPal amount precision follows the selected currency", function () {
  assert.equal(paypalAmountValue(12), "12.00");
  assert.equal(paypalAmountValue(12.34, "USD"), "12.34");
  assert.equal(paypalAmountValue(1250, "JPY"), "1250");
  assert.equal(paypalAmountValue(1.234, "BHD"), "1.234");
});

test("PayPal amount validation rejects invalid and over-precision values", function () {
  assert.throws(function () { paypalAmountValue(0); }, /invalid/);
  assert.throws(function () { paypalAmountValue(-1); }, /invalid/);
  assert.throws(function () { paypalAmountValue(Number.NaN); }, /invalid/);
  assert.throws(function () { paypalAmountValue(100000001); }, /invalid/);
  assert.throws(function () { paypalAmountValue(12.345, "USD"); }, /too many decimal places/);
});


test("PayPal order creation uses server credentials and binds the order to the user", async function () {
  const previousFetch = global.fetch;
  const previousId = process.env.PAYPAL_CLIENT_ID;
  const previousSecret = process.env.PAYPAL_CLIENT_SECRET;
  const previousMode = process.env.PAYPAL_MODE;
  process.env.PAYPAL_CLIENT_ID = "sandbox-client-id";
  process.env.PAYPAL_CLIENT_SECRET = "sandbox-client-secret";
  process.env.PAYPAL_MODE = "sandbox";
  const calls = [];
  global.fetch = async function (url, options) {
    calls.push({ url: String(url), options });
    if (String(url).endsWith("/v1/oauth2/token")) {
      return new Response(JSON.stringify({ access_token: "test-access-token" }), { status: 200 });
    }
    return new Response(JSON.stringify({ id: "ORDER-1234567890", status: "CREATED" }), { status: 201 });
  };
  try {
    const order = await createPayPalOrder({
      amount: 25,
      currency: "USD",
      userId: 42,
      depositReference: "deposit-ref-42"
    });
    assert.equal(order.id, "ORDER-1234567890");
    const payload = JSON.parse(calls[1].options.body);
    assert.equal(payload.purchase_units[0].custom_id, "42");
    assert.equal(payload.purchase_units[0].reference_id, "deposit-ref-42");
    assert.equal(payload.purchase_units[0].amount.value, "25.00");
  } finally {
    global.fetch = previousFetch;
    if (previousId === undefined) delete process.env.PAYPAL_CLIENT_ID; else process.env.PAYPAL_CLIENT_ID = previousId;
    if (previousSecret === undefined) delete process.env.PAYPAL_CLIENT_SECRET; else process.env.PAYPAL_CLIENT_SECRET = previousSecret;
    if (previousMode === undefined) delete process.env.PAYPAL_MODE; else process.env.PAYPAL_MODE = previousMode;
  }
});

test("PayPal capture and recovery lookup use authenticated provider endpoints", async function () {
  const previousFetch = global.fetch;
  const previousId = process.env.PAYPAL_CLIENT_ID;
  const previousSecret = process.env.PAYPAL_CLIENT_SECRET;
  process.env.PAYPAL_CLIENT_ID = "sandbox-client-id";
  process.env.PAYPAL_CLIENT_SECRET = "sandbox-client-secret";
  const calls = [];
  global.fetch = async function (url, options) {
    calls.push({ url: String(url), options });
    if (String(url).endsWith("/v1/oauth2/token")) {
      return new Response(JSON.stringify({ access_token: "test-access-token" }), { status: 200 });
    }
    return new Response(JSON.stringify({ id: "ORDER-1234567890", status: "COMPLETED" }), { status: 200 });
  };
  try {
    const captured = await capturePayPalOrder("ORDER-1234567890");
    const fetched = await getPayPalOrder("ORDER-1234567890");
    assert.equal(captured.status, "COMPLETED");
    assert.equal(fetched.id, "ORDER-1234567890");
    const captureCall = calls.find(function (call) { return call.url.endsWith("/v2/checkout/orders/ORDER-1234567890/capture"); });
    const lookupCall = calls.find(function (call) { return call.url.endsWith("/v2/checkout/orders/ORDER-1234567890"); });
    assert.ok(captureCall);
    assert.equal(captureCall.options.method, "POST");
    assert.ok(lookupCall);
    assert.equal(lookupCall.options.method || "GET", "GET");
  } finally {
    global.fetch = previousFetch;
    if (previousId === undefined) delete process.env.PAYPAL_CLIENT_ID; else process.env.PAYPAL_CLIENT_ID = previousId;
    if (previousSecret === undefined) delete process.env.PAYPAL_CLIENT_SECRET; else process.env.PAYPAL_CLIENT_SECRET = previousSecret;
  }
});
