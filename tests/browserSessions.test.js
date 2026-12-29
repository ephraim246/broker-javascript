import test from "node:test";
import assert from "node:assert/strict";
import { describeBrowser } from "../controllers/browserSessionController.js";

test("browser session details identify common desktop browsers", function () {
  const details = describeBrowser("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36");
  assert.equal(details.platform, "Windows");
  assert.equal(details.browser, "Google Chrome");
  assert.equal(details.deviceType, "Desktop");
});

test("browser session details identify mobile devices", function () {
  const details = describeBrowser("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36");
  assert.equal(details.platform, "Android");
  assert.equal(details.browser, "Google Chrome");
  assert.equal(details.deviceType, "Mobile");
});

test("browser session details safely handle missing user agents", function () {
  const details = describeBrowser("");
  assert.equal(details.platform, "Unknown device");
  assert.equal(details.browser, "Unknown browser");
});
