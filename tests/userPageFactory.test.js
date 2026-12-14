import test from "node:test";
import assert from "node:assert/strict";
import { page } from "../controllers/userController.js";

test("page factory returns an Express middleware function synchronously", function () {
  const handler = page("user.support", "Support");
  assert.equal(typeof handler, "function");
});

test("page middleware renders static pages", async function () {
  const handler = page("user.support", "Support");
  const result = {};
  await handler({}, {
    render: function (view, data) {
      result.view = view;
      result.data = data;
    }
  }, function (error) {
    result.error = error;
  });
  assert.equal(result.view, "user.support");
  assert.deepEqual(result.data, { title: "Support" });
  assert.equal(result.error, undefined);
});

test("page middleware includes queried view data", async function () {
  const handler = page("user.dashboard", "Dashboard", async function (req) {
    return { account: req.account };
  });
  const result = {};
  await handler({ account: "demo" }, {
    render: function (view, data) {
      result.view = view;
      result.data = data;
    }
  }, function (error) {
    result.error = error;
  });
  assert.equal(result.view, "user.dashboard");
  assert.deepEqual(result.data, { title: "Dashboard", account: "demo" });
  assert.equal(result.error, undefined);
});
