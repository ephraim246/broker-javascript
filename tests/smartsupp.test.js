import test from "node:test";
import assert from "node:assert/strict";
import { getPool } from "../database/pool.js";
import { normalizeSmartsuppKey, smartsuppMode } from "../services/smartsupp.js";
import { updateSmartsupp } from "../controllers/adminSmartsuppController.js";
import { readFileSync } from "node:fs";
import ejs from "ejs";

test("only public installation key characters are accepted", () => {
  assert.equal(normalizeSmartsuppKey("  abcd1234-test  "), "abcd1234-test");
  for (const value of [null, {}, "<script>alert(1)</script>", "a".repeat(129), "https://example.com"]) {
    assert.equal(normalizeSmartsuppKey(value), "");
  }
});

test("widget loads on public and ordinary customer pages but never on admin or sensitive forms", () => {
  for (const path of ["/", "/faq", "/contact", "/dashboard", "/dashboard/trade"]) assert.equal(smartsuppMode(path), "widget");
  for (const path of ["/login", "/register", "/dashboard/deposits", "/dashboard/kyc-form", "/dashboard/manage-account-security", "/plans/payment/1"]) assert.equal(smartsuppMode(path), "link");
  assert.equal(smartsuppMode("/admin/settings/app"), "");
  assert.equal(smartsuppMode("/dashboard", {adminId: 1}), "");
});

test("admin saves and clears the key without changing other settings", async t => {
  const queries = [];
  t.mock.method(getPool(),"query",async (...args) => {queries.push(args);return [{affectedRows:1}];});
  const res = {redirect(code,url) {assert.equal(code,303);assert.equal(url,"/admin/settings/app?tab=info");}};
  for (const [value, expected] of [["abc-123","abc-123"],["",null]]) {
    const req={body:{smartsupp_key:value},session:{}};
    await updateSmartsupp(req,res,error=>{throw error});
    assert.ok(req.session.flash.success);
    assert.deepEqual(queries.at(-1)[1],[expected]);
  }
  const req={body:{smartsupp_key:"<script>"},session:{}};
  await updateSmartsupp(req,res,error=>{throw error});
  assert.match(req.session.flash.error,/only the Smartsupp chat key/);
  assert.equal(queries.length,2);
});

test("shared widget renders only for a configured key and allowed route", async () => {
  const path="views/partials/smartsupp.ejs";
  for (const locals of [{},{smartsuppKey:"",chatMode:"widget"},{smartsuppKey:"abc-123",chatMode:"link"}]) {
    assert.doesNotMatch(await ejs.renderFile(path,locals), /loader\.js/);
  }
  const rendered=await ejs.renderFile(path,{smartsuppKey:"abc-123",chatMode:"widget",dashboardChat:true});
  assert.match(rendered,/window\._smartsupp\.key = "abc-123"/);
  assert.match(rendered,/smartsuppchat\.com\/loader\.js/);
  assert.match(rendered,/chat:position/);
});

test("admin save route is protected and site fields have associated labels", () => {
  const routes = readFileSync("routes/admin.js","utf8");
  assert.ok(routes.indexOf('router.post("/admin/settings/smartsupp", updateSmartsupp)') > routes.indexOf('router.use("/admin", requireAdmin)'));
  const view = readFileSync("views/admin/Settings/AppSettings/webinfo.ejs","utf8");
  assert.equal((view.match(/<form\b/g)||[]).length,1);
  assert.doesNotMatch(view,/name="tido"|id="smartsupp-form"/);
  assert.match(view,/name="smartsupp_key"/);
  for (const name of ["site_name","site_title","keywords","site_address","description","whatsapp","smartsupp_key","timezone","logo","favicon"]) {
    assert.match(view,new RegExp('for="site-'+name+'"'));
    assert.match(view,new RegExp('id="site-'+name+'"'));
  }
});
