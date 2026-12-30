import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { getPool } from "../database/pool.js";
import { verifyUserProfile } from "../controllers/adminProfileVerificationController.js";
import { readFileSync } from "node:fs";

test("manual profile verification updates only the selected user without changing KYC or email",async t=>{
  const db=new DatabaseSync(":memory:");
  t.after(()=>db.close());
  db.exec(`
    CREATE TABLE users (id INTEGER PRIMARY KEY, account_verify TEXT, email_verified_at TEXT, updated_at TEXT);
    CREATE TABLE kycs (id INTEGER PRIMARY KEY, user_id INTEGER, status TEXT);
    INSERT INTO users(id) VALUES(1),(2),(3),(4);
    INSERT INTO kycs VALUES(1,1,'Verified'),(2,2,'Pending'),(3,3,'Verified'),(4,3,'Pending');
  `);
  t.mock.method(getPool(),"query",async (sql,params)=>{
    const s=db.prepare(sql.replaceAll("NOW()","CURRENT_TIMESTAMP"));
    return [sql.startsWith("SELECT")?s.all(...params):s.run(...params)];
  });
  for(const id of [1,2,4,1]){
    const req={params:{id:String(id)},session:{}};
    await verifyUserProfile(req,{redirect(code,url){
      assert.equal(code,303);
      assert.equal(url,"/admin/dashboard/viewuser/"+id);
    }},err=>{throw err});
    assert.equal(!!req.session.flash.success,true);
  }
  assert.deepEqual(db.prepare("SELECT account_verify FROM users ORDER BY id").all().map(r=>r.account_verify),["Verified","Verified",null,"Verified"]);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM users WHERE email_verified_at IS NOT NULL").get().n,0);
  assert.deepEqual(db.prepare("SELECT status FROM kycs ORDER BY id").all().map(r=>r.status),["Verified","Pending","Verified","Pending"]);
});

test("profile verification is exposed only through the authenticated admin POST",()=>{
  const routes=readFileSync("routes/admin.js","utf8");
  const post='router.post("/admin/dashboard/profile-verify/:id", verifyUserProfile)';
  assert.ok(routes.includes(post));
  assert.ok(routes.indexOf(post)>routes.indexOf('router.use("/admin", requireAdmin)'));
  assert.doesNotMatch(routes,/router\.get\("\/admin\/dashboard\/profile-verify/);
  const view=readFileSync("views/admin/Users/userdetails.ejs","utf8");
  assert.match(view,/data-target="#verifyProfileModal"/);
  assert.match(view,/method="post" action="\/admin\/dashboard\/profile-verify\//);
});
