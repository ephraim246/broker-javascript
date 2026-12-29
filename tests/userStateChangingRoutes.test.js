import test from "node:test";
import assert from "node:assert/strict";
import userRouter from "../routes/user.js";

function routeMethods(path) {
  const route = userRouter.stack.find(function (layer) {
    return layer.route && layer.route.path === path;
  });
  return route ? route.route.methods : {};
}

test("money-moving property purchases require POST", function () {
  const methods = routeMethods("/dashboard/properties/buy/:id");
  assert.equal(methods.post, true);
  assert.equal(methods.get, undefined);
});

test("investment cancellation requires POST", function () {
  const methods = routeMethods("/dashboard/cancel-plan/:id");
  assert.equal(methods.post, true);
  assert.equal(methods.get, undefined);
});

test("email withdrawal OTP requests require POST", function () {
  const methods = routeMethods("/dashboard/getotp");
  assert.equal(methods.post, true);
  assert.equal(methods.get, undefined);
});
