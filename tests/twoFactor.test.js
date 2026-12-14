import test from "node:test";
import assert from "node:assert/strict";
import { newSecret, newRecoveryCodes, useRecoveryCode, verifyCode } from "../services/twoFactor.js";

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
