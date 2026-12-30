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

test("widget loads throughout the customer site including impersonation, but not admin console", () => {
  for (const path of ["/", "/faq", "/contact", "/dashboard", "/dashboard/trade", "/login", "/register", "/dashboard/deposits", "/dashboard/kyc-form", "/dashboard/manage-account-security", "/plans/payment/1", "/new-page"]) assert.equal(smartsuppMode(path), "widget");
  assert.equal(smartsuppMode("/admin/settings/app"), "");
  assert.equal(smartsuppMode("/adminlogin/remedy"), "");
  assert.equal(smartsuppMode("/dashboard", {adminId: 1}), "widget");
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

test("shared widget uses the official Smartsupp loader once and only with a configured key", async () => {
  const path="views/partials/smartsupp.ejs";
  for (const locals of [{},{smartsuppKey:"",chatMode:"widget"},{smartsuppKey:"abc-123",chatMode:""}]) {
    assert.ok(!(await ejs.renderFile(path,locals)).includes("loader.js"));
  }
  const rendered=await ejs.renderFile(path,{smartsuppKey:"abc-123",chatMode:"widget"});
  assert.ok(rendered.includes("_smartsupp.key = 'abc-123'"));
  assert.ok(rendered.includes("window.smartsupp||(function(d)"));
  assert.ok(rendered.includes("https://www.smartsuppchat.com/loader.js?"));
  assert.equal(rendered.trim(), "<!-- Smartsupp Live Chat script -->\n<script type=\"text/javascript\">\nvar _smartsupp = _smartsupp || {};\n_smartsupp.key = 'abc-123';\nwindow.smartsupp||(function(d) {\n  var s,c,o=smartsupp=function(){ o._.push(arguments)};o._=[];\n  s=d.getElementsByTagName('script')[0];c=d.createElement('script');\n  c.type='text/javascript';c.charset='utf-8';c.async=true;\n  c.src='https://www.smartsuppchat.com/loader.js?';s.parentNode.insertBefore(c,s);\n})(document);\n</script>\n<noscript>Powered by <a href=\"https://www.smartsupp.com\" target=\"_blank\">Smartsupp</a></noscript>");
  assert.equal(rendered.split("loader.js").length-1,1);
  assert.ok(!rendered.includes("chat:position"));
});

test("all customer layouts and standalone account and error pages share one loader partial", () => {
  for (const path of ["views/layouts/base.ejs","views/layouts/dasht.ejs","views/auth/account.ejs","views/errors/404.ejs","views/errors/500.ejs","views/errors/status.ejs"]) {
    const view=readFileSync(path,"utf8");
    assert.equal(view.split('include("../partials/smartsupp")').length-1,1,path);
    assert.ok(view.indexOf('include("../partials/smartsupp")') > view.indexOf("</head>"), path);
    assert.ok(view.indexOf('include("../partials/smartsupp")') < view.lastIndexOf("</body>"), path);
  }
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
