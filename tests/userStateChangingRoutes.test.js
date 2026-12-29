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

function routeHandler(path, method) {
  const route = userRouter.stack.find(function (layer) {
    return layer.route && layer.route.path === path;
  });
  if (!route) return null;
  const layer = route.route.stack.find(function (item) {
    return item.method === method;
  });
  return layer ? layer.handle : null;
}

test("withdrawal method selection saves the session before redirecting with a method fallback", function () {
  const handler = routeHandler("/dashboard/enter-amount", "post");
  assert.equal(typeof handler, "function");

  let finishSave;
  let redirectUrl = null;
  let nextError = null;
  const req = {
    body: { method: "Bank Transfer" },
    session: {
      save: function (callback) {
        finishSave = callback;
      }
    }
  };
  const res = {
    redirect: function (url) {
      redirectUrl = url;
    }
  };

  handler(req, res, function (error) {
    nextError = error;
  });

  assert.equal(req.session.paymentmethod, "Bank Transfer");
  assert.equal(redirectUrl, null, "redirect must wait until the session save completes");
  finishSave(null);

  assert.equal(nextError, null);
  assert.equal(redirectUrl, "/dashboard/withdraw-funds?method=Bank%20Transfer");
});

test("withdrawal completion page remains a GET route", function () {
  const methods = routeMethods("/dashboard/withdraw-funds");
  assert.equal(methods.get, true);
});
