import test from "node:test";
import assert from "node:assert/strict";
import { protectCrossOriginRequests } from "../middleware/originProtection.js";

function invoke(options) {
  const req = {
    method: options.method || "POST",
    path: options.path || "/dashboard/update-profile",
    originalUrl: options.path || "/dashboard/update-profile",
    headers: options.headers || {},
    get: function (name) { return this.headers[String(name).toLowerCase()]; }
  };
  const result = { next: false, status: null, body: null };
  const res = {
    status: function (value) { result.status = value; return this; },
    send: function (value) { result.body = value; return this; }
  };
  protectCrossOriginRequests(req, res, function () { result.next = true; });
  return result;
}

test("allows same-origin form submissions", function () {
  const result = invoke({ headers: { host: "broker.example", origin: "https://broker.example" } });
  assert.equal(result.next, true);
  assert.equal(result.status, null);
});

test("allows opaque null Origin only when Fetch Metadata says same-origin", function () {
  const result = invoke({ headers: { host: "localhost:3000", origin: "null", "sec-fetch-site": "same-origin" } });
  assert.equal(result.next, true);
  assert.equal(result.status, null);
});

test("blocks opaque null Origin when same-origin Fetch Metadata is absent", function () {
  const result = invoke({ headers: { host: "localhost:3000", origin: "null" } });
  assert.equal(result.next, false);
  assert.equal(result.status, 403);
});

test("blocks cross-origin form submissions", function () {
  const result = invoke({ headers: { host: "broker.example", origin: "https://attacker.example" } });
  assert.equal(result.next, false);
  assert.equal(result.status, 403);
});

test("blocks cross-site fetch requests even without an Origin header", function () {
  const result = invoke({ headers: { host: "broker.example", "sec-fetch-site": "cross-site" } });
  assert.equal(result.next, false);
  assert.equal(result.status, 403);
});

test("blocks cross-site navigation to legacy admin GET action routes", function () {
  const result = invoke({
    method: "GET",
    path: "/admin/dashboard/pdeposit/42",
    headers: { host: "broker.example", "sec-fetch-site": "cross-site" }
  });
  assert.equal(result.next, false);
  assert.equal(result.status, 403);
});

test("blocks foreign referrers on legacy admin GET action routes", function () {
  const result = invoke({
    method: "GET",
    path: "/admin/dashboard/deleteplan/42",
    headers: { host: "broker.example", referer: "https://attacker.example/page" }
  });
  assert.equal(result.next, false);
  assert.equal(result.status, 403);
});

test("allows same-origin legacy admin GET actions during the transition", function () {
  const result = invoke({
    method: "GET",
    path: "/admin/dashboard/pdeposit/42",
    headers: { host: "broker.example", origin: "https://broker.example", "sec-fetch-site": "same-origin" }
  });
  assert.equal(result.next, true);
});

test("leaves safe requests and signed webhook/API endpoints alone", function () {
  assert.equal(invoke({ method: "GET" }).next, true);
  assert.equal(invoke({ path: "/api/user" }).next, true);
  assert.equal(invoke({ path: "/get-started" }).next, true);
  assert.equal(invoke({ path: "/cron/roi" }).next, true);
});
