import test from "node:test";
import assert from "node:assert/strict";
import { createCipheriv, createHmac, randomBytes } from "node:crypto";
import { newSecret, newRecoveryCodes, useRecoveryCode, verifyCode, unseal } from "../services/twoFactor.js";

test("TOTP verification matches RFC 6238 SHA-1 vectors", function () {
  const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
  assert.equal(verifyCode(secret, "287082", 59000), true);
  assert.equal(verifyCode(secret, "081804", 1111111109000), true);
  assert.equal(verifyCode(secret, "000000", 59000), false);
});

test("new authenticator secrets are valid base32 values", function () {
  assert.match(newSecret(), /^[A-Z2-7]{32}$/);
});

test("recovery codes can only be consumed once", function () {
  const codes = newRecoveryCodes();
  assert.equal(codes.length, 8);
  const remaining = useRecoveryCode(codes, codes[0].toLowerCase());
  assert.equal(remaining.length, 7);
  assert.equal(useRecoveryCode(remaining, codes[0]), null);
});

test("existing Laravel AES-256-CBC encrypted 2FA values remain readable", function () {
  const previous = process.env.APP_KEY;
  const key = Buffer.from("0123456789abcdef0123456789abcdef");
  process.env.APP_KEY = "base64:" + key.toString("base64");
  try {
    const iv = randomBytes(16);
    const cipher = createCipheriv("aes-256-cbc", key, iv);
    const value = Buffer.concat([cipher.update(JSON.stringify("LEGACY-TOTP-SECRET")), cipher.final()]).toString("base64");
    const encodedIv = iv.toString("base64");
    const mac = createHmac("sha256", key).update(encodedIv + value).digest("hex");
    const payload = Buffer.from(JSON.stringify({ iv: encodedIv, value, mac, tag: "" })).toString("base64");
    assert.equal(unseal(payload), "LEGACY-TOTP-SECRET");
  } finally {
    if (previous === undefined) delete process.env.APP_KEY;
    else process.env.APP_KEY = previous;
  }
});
