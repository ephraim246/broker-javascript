import test from "node:test";
import assert from "node:assert/strict";
import { telegramWebhook } from "../controllers/telegramBotController.js";

function responseMock() {
  return {
    statusCode: 200,
    body: undefined,
    status: function (code) { this.statusCode = code; return this; },
    send: function (body) { this.body = body; return this; },
    sendStatus: function (code) { this.statusCode = code; return this; }
  };
}

test("Telegram webhook health check is available over GET", async function () {
  const req = { method: "GET" };
  const res = responseMock();
  await telegramWebhook(req, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body, "Telegram signal bot endpoint is ready.");
});

test("Telegram webhook rejects POST when its secret is missing", async function () {
  const previous = process.env.TELEGRAM_WEBHOOK_SECRET;
  delete process.env.TELEGRAM_WEBHOOK_SECRET;
  try {
    const req = { method: "POST", headers: {}, body: {} };
    const res = responseMock();
    await telegramWebhook(req, res);
    assert.equal(res.statusCode, 403);
    assert.equal(res.body, "Forbidden");
  } finally {
    if (previous === undefined) delete process.env.TELEGRAM_WEBHOOK_SECRET;
    else process.env.TELEGRAM_WEBHOOK_SECRET = previous;
  }
});

test("Telegram webhook rejects an incorrect secret", async function () {
  const previous = process.env.TELEGRAM_WEBHOOK_SECRET;
  process.env.TELEGRAM_WEBHOOK_SECRET = "correct-secret";
  try {
    const req = { method: "POST", headers: { "x-telegram-bot-api-secret-token": "wrong-secret" }, body: {} };
    const res = responseMock();
    await telegramWebhook(req, res);
    assert.equal(res.statusCode, 403);
    assert.equal(res.body, "Forbidden");
  } finally {
    if (previous === undefined) delete process.env.TELEGRAM_WEBHOOK_SECRET;
    else process.env.TELEGRAM_WEBHOOK_SECRET = previous;
  }
});
