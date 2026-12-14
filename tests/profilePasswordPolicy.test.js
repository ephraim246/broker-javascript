import test from "node:test";
import assert from "node:assert/strict";
import { isValidFortifyPassword } from "../controllers/profileController.js";

test("Fortify password policy requires at least eight characters", function () {
  assert.equal(isValidFortifyPassword("Abc1234"), false);
  assert.equal(isValidFortifyPassword("Abc12345"), true);
});

test("Fortify password policy requires lowercase, uppercase, and a number", function () {
  assert.equal(isValidFortifyPassword("abcdefgh1"), false);
  assert.equal(isValidFortifyPassword("ABCDEFGH1"), false);
  assert.equal(isValidFortifyPassword("Abcdefghi"), false);
  assert.equal(isValidFortifyPassword("Abcdefg1"), false);
  assert.equal(isValidFortifyPassword("Abcdefg1H"), true);
});

test("Fortify password policy rejects non-string values", function () {
  assert.equal(isValidFortifyPassword(null), false);
  assert.equal(isValidFortifyPassword(12345678), false);
});
