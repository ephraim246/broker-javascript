import test from "node:test";
import assert from "node:assert/strict";
import { validateSessionSecret } from "../config/security.js";

test("does not require production session secrets during development", function () {
  assert.doesNotThrow(function () {
    validateSessionSecret({ NODE_ENV: "development", SESSION_SECRET: "" });
  });
});

test("rejects missing and placeholder production session secrets", function () {
  assert.throws(function () {
    validateSessionSecret({ NODE_ENV: "production", SESSION_SECRET: "" });
  }, /unique SESSION_SECRET/);
  assert.throws(function () {
    validateSessionSecret({ NODE_ENV: "production", SESSION_SECRET: "replace-before-deployment" });
  }, /unique SESSION_SECRET/);
});

test("accepts a long production session secret", function () {
  assert.doesNotThrow(function () {
    validateSessionSecret({ NODE_ENV: "production", SESSION_SECRET: "a-unique-random-secret-with-more-than-32-characters" });
  });
});
