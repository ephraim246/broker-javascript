import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { hashSanctumToken, requireApiUser } from "../middleware/apiAuth.js";
import { hasValidApiRegistrationPassword } from "../controllers/apiAuthController.js";

test("Sanctum token hashes use SHA-256", function () {
  assert.equal(
    hashSanctumToken("abc123"),
    createHash("sha256").update("abc123").digest("hex")
  );
});

test("API authentication rejects requests without a bearer token or session", async function () {
  let statusCode;
  let body;
  let nextCalled = false;
  const req = { get: function () { return undefined; }, session: {} };
  const res = {
    status: function (code) { statusCode = code; return this; },
    json: function (value) { body = value; return this; }
  };

  await requireApiUser(req, res, function () { nextCalled = true; });
  assert.equal(statusCode, 401);
  assert.deepEqual(body, { message: "Unauthenticated." });
  assert.equal(nextCalled, false);
});

test("API authentication rejects malformed Sanctum bearer tokens", async function () {
  let statusCode;
  const req = { get: function () { return "Bearer not-a-sanctum-token"; }, session: {} };
  const res = {
    status: function (code) { statusCode = code; return this; },
    json: function () { return this; }
  };

  await requireApiUser(req, res, function () {});
  assert.equal(statusCode, 401);
});


test("API registration checks all five password rules and exact confirmation", () => {
  const valid = "StrongPass1!";
  assert.equal(hasValidApiRegistrationPassword(valid, valid), true);
  assert.equal(hasValidApiRegistrationPassword(valid, valid + "!"), false);
  for (const value of ["StrongPas1!", "StrongPass12", "StrongPass1 ", "STRONGPASS1!",
                       "strongpass1!", "StrongPassA!", "A1!" + "é".repeat(35), null, {}]) {
    assert.equal(hasValidApiRegistrationPassword(value, value), false);
  }
});
