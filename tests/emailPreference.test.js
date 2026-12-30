import test from "node:test";
import assert from "node:assert/strict";
import nodemailer from "nodemailer";
import ejs from "ejs";
import { getPool } from "../database/pool.js";
import { isEmailEnabled } from "../services/emailPreference.js";
import { sendCustomEmail, verifyEmailTransport } from "../services/mailer.js";
import { updatePreferences } from "../controllers/adminSettingsController.js";

test("saved email preference overrides the installation default in both directions", () => {
  assert.equal(isEmailEnabled({email_enabled:null},{EMAIL_ENABLED:"false"}),false);
  assert.equal(isEmailEnabled({},{}),true);
  assert.equal(isEmailEnabled({email_enabled:1},{EMAIL_ENABLED:"false"}),true);
  assert.equal(isEmailEnabled({email_enabled:0},{EMAIL_ENABLED:"true"}),false);
  assert.equal(isEmailEnabled({email_enabled:"0"},{}),false);
});

test("saving the email preference updates only the supplied settings and validates the value", async t=>{
  const writes=[];
  t.mock.method(getPool(),"query",async (sql,params)=>{writes.push([sql,params]);return [{affectedRows:1}]});
  let result,status;
  const res={status(n){status=n;return this},json(v){result=v;return this}};
  for(const [value,expected] of [["true",1],["false",0]]) {
    await updatePreferences({body:{email_enabled:value}},res,e=>{throw e});
    assert.deepEqual(writes.at(-1),["UPDATE settings SET email_enabled=?,updated_at=NOW() WHERE id=1",[expected]]);
    assert.equal(result.emailEnabled,Boolean(expected));
  }
  await updatePreferences({body:{email_enabled:["true","false"]}},res,e=>{throw e});
  assert.equal(status,422);
  assert.equal(writes.length,2);
});

test("mailer reads preference on each send and verify, without restart or SMTP calls when disabled", async t=>{
  let enabled=1;
  const original=process.env.EMAIL_ENABLED;
  process.env.EMAIL_ENABLED="false";
  t.after(()=>{if(original===undefined)delete process.env.EMAIL_ENABLED;else process.env.EMAIL_ENABLED=original});
  t.mock.method(getPool(),"query",async()=>[[{email_enabled:enabled,mail_server:"smtp",emailfrom:"sender@example.com",smtp_host:"smtp.example.com",smtp_port:587,smtp_user:"sender@example.com",smtp_password:"test-password"}]]);
  const transport=t.mock.method(nodemailer,"createTransport",()=>({sendMail:async()=>({accepted:["recipient@example.com"],rejected:[]}),verify:async()=>true}));
  assert.deepEqual(await sendCustomEmail({to:"recipient@example.com",subject:"Test",message:"Test"}),{sent:true});
  enabled=0;
  await assert.rejects(verifyEmailTransport(),{code:"EMAIL_DISABLED"});
  await assert.rejects(sendCustomEmail({to:"recipient@example.com",subject:"Test",message:"Test"}),{code:"EMAIL_DISABLED"});
  assert.equal(transport.mock.callCount(),1);
});

test("a failed DB settings read never falls back to sending email",async t=>{
  t.mock.method(getPool(),"query",async()=>{throw new Error("DB unavailable")});
  const transport=t.mock.method(nodemailer,"createTransport",()=>{throw new Error("unexpected transport")});
  await assert.rejects(verifyEmailTransport(),{code:"EMAIL_SETTINGS_UNAVAILABLE"});
  assert.equal(transport.mock.callCount(),0);
});

test("preferences displays a checked ON or OFF radio based on the effective value",async()=>{
  for(const enabled of [true,false]){
    const html=await ejs.renderFile("views/admin/Settings/AppSettings/webpreference.ejs",{settings:{},emailEnabled:enabled});
    assert.match(html,new RegExp('name="email_enabled" value="'+enabled+'" class="selectgroup-input" checked'));
    assert.doesNotMatch(html,new RegExp('name="email_enabled" value="'+!enabled+'" class="selectgroup-input" checked'));
  }
});
