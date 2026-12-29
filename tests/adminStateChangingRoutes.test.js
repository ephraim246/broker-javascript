import test from "node:test";
import assert from "node:assert/strict";
import adminRouter from "../routes/admin.js";

function routeMethods(path) {
  const route = adminRouter.stack.find(function (layer) {
    return layer.route && layer.route.path === path;
  });
  return route ? route.route.methods : {};
}

const mutationRoutes = [
  "/admin/dashboard/loanas/:status/:id",
  "/admin/dashboard/loan/:id",
  "/admin/dashboard/deldeposit/:id",
  "/admin/dashboard/pdeposit/:id",
  "/admin/dashboard/email-verify/:id",
  "/admin/dashboard/uublock/:id",
  "/admin/dashboard/uunblock/:id",
  "/admin/dashboard/off_mem_plan_status/:id",
  "/admin/dashboard/on_mem_plan_status/:id",
  "/admin/dashboard/clear-activity/:id",
  "/admin/dashboard/trashplan/:id",
  "/admin/dashboard/delsystemuser/:id",
  "/admin/dashboard/resetpswd/:id",
  "/admin/dashboard/switchuser/:id",
  "/admin/dashboard/stop-switchuser",
  "/admin/dashboard/addhistory",
  "/admin/dashboard/addplan",
  "/admin/dashboard/updateplan",
  "/admin/dashboard/addsignal",
  "/admin/dashboard/updatesignal",
  "/admin/dashboard/addsignalhistory",
  "/admin/dashboard/sendmailtooneuser",
  "/admin/dashboard/tradingprogress",
  "/admin/dashboard/off_upgrade_fee_lock/:id",
  "/admin/dashboard/on_upgrade_fee_lock/:id",
  "/admin/dashboard/off_withdrawal_fee_lock/:id",
  "/admin/dashboard/on_withdrawal_fee_lock/:id",
  "/admin/dashboard/off_commision_fee_lock/:id",
  "/admin/dashboard/on_commision_fee_lock/:id",
  "/admin/dashboard/usertrademode/:id/:value",
  "/admin/dashboard/:field/:value/:id",
  "/admin/dashboard/confirmsub/:id",
  "/admin/dashboard/markas/:status/:id",
  "/admin/dashboard/signalmarkas/:status/:id",
  "/admin/delete-master-account/:id",
  "/admin/delete-sub-account/:id",
  "/admin/deployment/:id/:deployment",
  "/admin/publish-signals/:id",
  "/admin/delete-signal/:id",
  "/admin/delete-id",
  "/admin/dashboard/clearcache",
  "/admin/dashboard/delfaq/:id",
  "/admin/dashboard/deltestimony/:id"
];

test("legacy admin mutation endpoints also expose POST handlers", function () {
  for (const path of mutationRoutes) {
    assert.equal(routeMethods(path).post, true, path + " must support POST");
  }
});

test("legacy admin plan and signal editor pages have GET handlers", function () {
  for (const path of [
    "/admin/dashboard/new-plan",
    "/admin/dashboard/edit-plan/:id",
    "/admin/dashboard/new-signal",
    "/admin/dashboard/edit-signal/:id"
  ]) {
    assert.equal(routeMethods(path).get, true, path + " must be available");
  }
});

test("admin record deletion is POST-only", function () {
  for (const path of [
    "/admin/dashboard/deleteplan/:id",
    "/admin/dashboard/deletesignal/:id",
    "/admin/dashboard/deleteloan/:id"
  ]) {
    const methods = routeMethods(path);
    assert.equal(methods.post, true, path + " must support POST");
    assert.equal(methods.get, undefined, path + " must not mutate through GET");
  }
});

test("administrator mutations are not exposed through GET", function () {
  const paths = [
    "/admin/dashboard/loanas/:status/:id",
    "/admin/dashboard/loan/:id",
    "/admin/dashboard/deldeposit/:id",
    "/admin/dashboard/pdeposit/:id",
    "/admin/dashboard/clear-activity/:id",
    "/admin/dashboard/clearacct/:id",
    "/admin/dashboard/uublock/:id",
    "/admin/dashboard/uunblock/:id",
    "/admin/dashboard/off_mem_plan_status/:id",
    "/admin/dashboard/on_mem_plan_status/:id",
    "/admin/dashboard/off_upgrade_fee_lock/:id",
    "/admin/dashboard/on_upgrade_fee_lock/:id",
    "/admin/dashboard/off_withdrawal_fee_lock/:id",
    "/admin/dashboard/on_withdrawal_fee_lock/:id",
    "/admin/dashboard/off_commision_fee_lock/:id",
    "/admin/dashboard/on_commision_fee_lock/:id",
    "/admin/dashboard/usertrademode/:id/:value",
    "/admin/dashboard/markas/:status/:id",
    "/admin/dashboard/signalmarkas/:status/:id",
    "/admin/dashboard/:field/:value/:id",
    "/admin/delete-master-account/:id",
    "/admin/dashboard/delsub/:id",
    "/admin/dashboard/confirmsub/:id",
    "/admin/delete-sub-account/:id",
    "/admin/publish-signals/:id",
    "/admin/delete-signal/:id",
    "/admin/delete-id",
    "/admin/dashboard/trashsignal/:id",
    "/admin/delete-course/:id",
    "/admin/delete-lesson/:id",
    "/admin/delete-cat/:id",
    "/admin/dashboard/clearcache",
    "/admin/dashboard/delfaq/:id",
    "/admin/dashboard/deltestimony/:id",
    "/admin/dashboard/email-verify/:id",
    "/admin/deployment/:id/:deployment"
  ];
  for (const path of paths) {
    const methods = routeMethods(path);
    assert.equal(methods.post, true, path + " must support POST");
    assert.equal(methods.get, undefined, path + " must not mutate through GET");
  }
});
