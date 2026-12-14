import test from "node:test";
import assert from "node:assert/strict";
import { verifyRecaptchaToken } from "../services/recaptcha.js";

test("accepts a valid Google reCAPTCHA token", async function () {
  const result = await verifyRecaptchaToken({
    token: "valid-token",
    secret: "test-secret",
    remoteIp: "127.0.0.1",
    fetchImpl: async function (url, options) {
      assert.equal(url, "https://www.google.com/recaptcha/api/siteverify");
      assert.equal(options.method, "POST");
      assert.equal(options.body.get("secret"), "test-secret");
      assert.equal(options.body.get("response"), "valid-token");
      return { ok: true, json: async function () { return { success: true }; } };
    }
  });
  assert.equal(result, true);
});

test("rejects missing credentials and invalid Google reCAPTCHA responses", async function () {
  assert.equal(await verifyRecaptchaToken({ token: "", secret: "test-secret" }), false);
  assert.equal(await verifyRecaptchaToken({ token: "token", secret: "" }), false);
  const invalid = await verifyRecaptchaToken({
    token: "invalid-token",
    secret: "test-secret",
    fetchImpl: async function () {
      return { ok: true, json: async function () { return { success: false }; } };
    }
  });
  assert.equal(invalid, false);
});

test("fails closed when Google reCAPTCHA cannot be reached", async function () {
  const result = await verifyRecaptchaToken({
    token: "token",
    secret: "test-secret",
    fetchImpl: async function () { throw new Error("network unavailable"); }
  });
  assert.equal(result, false);
});
