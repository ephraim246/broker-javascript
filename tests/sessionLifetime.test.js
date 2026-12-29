import test from "node:test";
import assert from "node:assert/strict";
import { getSessionMaxAge } from "../services/sessionLifetime.js";

test("ordinary sessions use the configured Laravel-compatible minute lifetime", function () {
  const previous = process.env.SESSION_LIFETIME;
  process.env.SESSION_LIFETIME = "90";
  assert.equal(getSessionMaxAge(false), 90 * 60 * 1000);
  if (previous === undefined) delete process.env.SESSION_LIFETIME;
  else process.env.SESSION_LIFETIME = previous;
});

test("remember-me sessions use a configurable persistent lifetime", function () {
  const previous = process.env.REMEMBER_ME_DAYS;
  process.env.REMEMBER_ME_DAYS = "45";
  assert.equal(getSessionMaxAge(true), 45 * 24 * 60 * 60 * 1000);
  if (previous === undefined) delete process.env.REMEMBER_ME_DAYS;
  else process.env.REMEMBER_ME_DAYS = previous;
});
