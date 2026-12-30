import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import express from "express";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { getPool } from "../database/pool.js";
import { sanitizeSiteImage } from "../services/siteAssets.js";
import { uploadAppAssets, updateWebInfo } from "../controllers/adminSettingsController.js";

const png = () => sharp({create:{width:800,height:400,channels:4,background:"#005577"}}).png().toBuffer();

test("image uploads are decoded, resized and re-encoded as PNG", async () => {
  const input = Buffer.concat([await png(), Buffer.from("<script>fake executable payload</script>")]);
  const output = await sanitizeSiteImage(input, "logo");
  const metadata = await sharp(output).metadata();
  assert.equal(metadata.format, "png");
  assert.equal(metadata.width, 600);
  assert.equal(metadata.height, 300);
  assert.ok(!output.includes(Buffer.from("fake executable payload")));
  const favicon = await sharp(await sanitizeSiteImage(await png(), "favicon")).metadata();
  assert.equal(favicon.format, "png");
  assert.equal(favicon.width, 64);
  assert.equal(favicon.height, 64);
});

test("rejects SVG, disguised non-images, oversized images and truncated files", async () => {
  for (const buffer of [Buffer.from("<svg onload=alert(1)>"), Buffer.from("not an image"), Buffer.alloc(501*1024), Buffer.from([137,80,78,71,13,10,26,10])]) {
    await assert.rejects(sanitizeSiteImage(buffer,"logo"));
  }
  const huge = await sharp({create:{width:2100,height:2100,channels:3,background:"#fff"}}).png().toBuffer();
  await assert.rejects(sanitizeSiteImage(huge,"logo"));
});

test("multipart settings POST persists sanitized logo, keeps unrelated settings, rejects invalid image and rolls back failed upload", async t => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(),"site-upload-test-"));
  const cwd=process.cwd();
  process.chdir(tmp);
  t.after(async()=>{process.chdir(cwd);await fs.rm(tmp,{recursive:true,force:true});});
  let current={id:1,site_name:"Old name",logo:"photos/old.png",smtp_password:"keep-private",smartsupp_key:"keep-key"};
  const updates=[];
  let fail=false;
  t.mock.method(getPool(),"query", async (sql, values) => {
    if(sql.startsWith("SELECT")) return [[current]];
    if(fail) throw Object.assign(new Error("test database error"),{code:"TEST_DB_ERROR"});
    updates.push([sql,values]);
    return [{affectedRows:1}];
  });
  const app=express();
  let session={};
  app.use((req,_res,next)=>{req.session=session;next();});
  app.post("/admin/settings/app",uploadAppAssets,updateWebInfo);
  const server=app.listen(0,"127.0.0.1");
  await new Promise(resolve=>server.once("listening",resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const endpoint="http://127.0.0.1:"+server.address().port+"/admin/settings/app";
  const post=async (image, filename, mime, name="New name")=>{
    session={};
    const form=new FormData();
    form.set("site_name",name);
    form.set("logo",new Blob([image],{type:mime}),filename);
    const response=await fetch(endpoint,{method:"POST",body:form,redirect:"manual"});
    assert.equal(response.status,303);
    assert.equal(response.headers.get("location"),"/admin/settings/app?tab=info");
    return session.flash;
  };
  const valid=await png();
  assert.match((await post(valid,"file.php","application/octet-stream")).success,/saved/);
  assert.equal(updates.length,1);
  const [sql,values]=updates[0];
  assert.doesNotMatch(sql,/smtp_password|smartsupp_key|favicon|merchant_key/);
  assert.equal(values[0],"New name");
  assert.match(values[1],/^photos\/logo-[a-f0-9]{32}\.png$/);
  const files=await fs.readdir("public/uploads/photos");
  assert.equal(files.length,1);
  assert.equal((await sharp("public/uploads/"+values[1]).metadata()).format,"png");
  assert.match((await post(Buffer.from("<svg>bad</svg>"),"logo.png","image/png")).error,/Logo:/);
  assert.equal(updates.length,1);
  assert.match((await post(Buffer.alloc(501*1024),"large.png","image/png")).error,/500 KB/);
  assert.equal(updates.length,1);
  fail=true;
  assert.match((await post(valid,"another.png","image/png")).error,/could not be saved/);
  assert.deepEqual(await fs.readdir("public/uploads/photos"),files);
});
