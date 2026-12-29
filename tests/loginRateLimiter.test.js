import test from "node:test";
import assert from "node:assert/strict";
import {
  loginAttemptKey,
  loginThrottleStatus,
  recordFailedLogin,
  clearLoginAttempts
} from "../services/loginRateLimiter.js";

test("login limiter allows five failed attempts and blocks the sixth", function () {
  const key = loginAttemptKey("Trader@example.com", "192.0.2.10");
  const now = 1000000;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    assert.equal(loginThrottleStatus(key, now).allowed, true);
    recordFailedLogin(key, now);
  }
  const status = loginThrottleStatus(key, now);
  assert.equal(status.allowed, false);
  assert.equal(status.remaining, 0);
  assert.ok(status.retryAfterSeconds > 0);
  clearLoginAttempts(key);
});

test("login limiter resets after one minute", function () {
  const key = loginAttemptKey("trader@example.com", "192.0.2.11");
  recordFailedLogin(key, 1000000);
  assert.equal(loginThrottleStatus(key, 1060001).allowed, true);
  clearLoginAttempts(key);
});

test("login limiter separates accounts and IP addresses", function () {
  const first = loginAttemptKey("trader@example.com", "192.0.2.12");
  const second = loginAttemptKey("trader@example.com", "192.0.2.13");
  recordFailedLogin(first, 1000000);
  assert.equal(loginThrottleStatus(first, 1000000).remaining, 4);
  assert.equal(loginThrottleStatus(second, 1000000).remaining, 5);
  clearLoginAttempts(first);
});
