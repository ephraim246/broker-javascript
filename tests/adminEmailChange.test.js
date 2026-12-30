import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import bcrypt from "bcryptjs";
import { getPool } from "../database/pool.js";
import { updateOwnAdminEmail } from "../controllers/adminEmailController.js";

const password = "Test-only password 123!";
const hash = bcrypt.hashSync(password, 4);
function request(body, id=987) {
  return { body, session: { adminId: id }, admin: { id, email: "old@example.test", password: hash } };
}
async function invoke(req) {
  let redirected;
  await updateOwnAdminEmail(req, { redirect(code, url) { redirected = { code, url }; } }, error => { throw error; });
  return redirected;
}
function connectionMock(t, options={}) {
  const calls=[];
  const conn={
    async beginTransaction(){calls.push("begin");},
    async query(sql, params){
      calls.push({sql,params});
      if(sql.startsWith("UPDATE") && options.duplicate) throw Object.assign(new Error("duplicate"),{code:"ER_DUP_ENTRY"});
      return [{affectedRows:options.affectedRows ?? 1}];
    },
    async commit(){calls.push("commit");},
    async rollback(){calls.push("rollback");},
    release(){calls.push("release");}
  };
  t.mock.method(getPool(),"getConnection",async ()=>conn);
  return calls;
}

test("changes only signed-in admin email, invalidates old recovery codes and keeps password unchanged", async t=>{
  const calls=connectionMock(t);
  const req=request({email:" New@Example.test ",current_password:password,id:1});
  assert.deepEqual(await invoke(req),{code:303,url:"/admin/dashboard/adminprofile"});
  assert.deepEqual(calls[1].params,["admin:old@example.test","admin:new@example.test"]);
  assert.deepEqual(calls[2].params,["new@example.test",987,"old@example.test",hash]);
  assert.match(calls[2].sql,/SET email=\?,email_verified_at=NULL/);
  assert.ok(calls.includes("commit"));
  assert.ok(req.session.flash.success);
});

test("rejects invalid email and incorrect password before connecting to database",async t=>{
  t.mock.method(getPool(),"getConnection",async ()=>{assert.fail("Unexpected database connection");});
  for(const body of [{email:"bad",current_password:password},{email:"a@b.test",current_password:"wrong"}]){
    const req=request(body,988);
    await invoke(req);
    assert.ok(req.session.flash.message);
  }
});

test("duplicate email rolls back all changes",async t=>{
  const calls=connectionMock(t,{duplicate:true});
  const req=request({email:"used@example.test",current_password:password},989);
  await invoke(req);
  assert.match(req.session.flash.message,/already in use/);
  assert.ok(calls.includes("rollback"));
  assert.ok(!calls.includes("commit"));
});

test("concurrent account changes roll back all changes",async t=>{
  const calls=connectionMock(t,{affectedRows:0});
  const req=request({email:"new@example.test",current_password:password},990);
  await invoke(req);
  assert.match(req.session.flash.message,/account changed/);
  assert.ok(calls.includes("rollback"));
  assert.ok(!calls.includes("commit"));
});

test("email change is authenticated POST and form displays current email",()=>{
  const routes=readFileSync("routes/admin.js","utf8");
  const post='router.post("/admin/profile/email", updateOwnAdminEmail)';
  assert.ok(routes.includes(post));
  assert.ok(routes.indexOf(post)>routes.indexOf('router.use("/admin", requireAdmin)'));
  assert.doesNotMatch(routes,/router\.get\("\/admin\/profile\/email/);
  const view=readFileSync("views/admin/profile.ejs","utf8");
  assert.match(view,/method="post" action="\/admin\/profile\/email"/);
  assert.match(view,/name="email" value="<%= admin\?\.email/);
});
