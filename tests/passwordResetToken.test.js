import test from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import { isPasswordResetTokenValid } from "../controllers/authController.js";

test("password reset validation accepts Laravel-style bcrypt hashes", async function () {
  const token = "a".repeat(64);
  const hash = await bcrypt.hash(token, 4);
  assert.equal(await isPasswordResetTokenValid(token, hash), true);
  assert.equal(await isPasswordResetTokenValid("b".repeat(64), hash), false);
});

test("password reset validation accepts Laravel 2y bcrypt hashes", async function () {
  const token = "c".repeat(64);
  const hash = (await bcrypt.hash(token, 4)).replace("$2b$", "$2y$");
  assert.equal(await isPasswordResetTokenValid(token, hash), true);
});

test("password reset validation keeps existing JavaScript SHA-256 hashes readable", async function () {
  const token = "d".repeat(64);
  const hash = crypto.createHash("sha256").update(token).digest("hex");
  assert.equal(await isPasswordResetTokenValid(token, hash), true);
  assert.equal(await isPasswordResetTokenValid("wrong-token", hash), false);
});
