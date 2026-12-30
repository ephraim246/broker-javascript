import test from "node:test";
import assert from "node:assert/strict";
import { statSync } from "node:fs";
import ejs from "ejs";

const context = { settings: { site_name: "Demo & Company", logo: "photos/test-logo.png" }, title: "Sign in", flash: {}, captchaRequired: true, captchaSiteKey: "test-public-key", countries: [{name:"Nigeria"}], currencies: {USD:"$"} };

test("login uses the uploaded logo, local optimized background and a single dynamic image mark", async () => {
  const html = await ejs.renderFile("views/auth/login.ejs", context);
  assert.match(html, /src="\/uploads\/photos\/test-logo\.png"/);
  assert.match(html, /class="art-mark">Demo &amp; Company<\/span>/);
  assert.match(html, /\/images\/auth-architecture\.webp/);
  assert.doesNotMatch(html, /meridian\.svg|brandmark/);
  assert.ok(statSync("public/images/auth-architecture.webp").size < 200_000);
});

test("login and registration preserve native captcha and submission safeguards", async () => {
  for (const name of ["login", "register"]) {
    const html = await ejs.renderFile("views/auth/"+name+".ejs", context);
    assert.match(html, /id="challenge" data-key="test-public-key"/);
    assert.match(html, /theme:'dark',size:challenge\.clientWidth<304\?'compact':'normal'/);
    assert.match(html, /class="primary" disabled/);
    assert.match(html, /grecaptcha\.getResponse\(widget\)/);
    assert.match(html, /submit\.disabled=!verified/);
    assert.match(html, /captcha\{[^}]*align-items:flex-start/);
  }
  const html=await ejs.renderFile("views/auth/login.ejs",{...context,captchaRequired:false,captchaSiteKey:""});
  assert.doesNotMatch(html,/id="challenge"|class="primary" disabled/);
  const register=await ejs.renderFile("views/auth/register.ejs",context);
  assert.match(register,/name="password_confirmation"/);
  assert.match(register,/minlength="12"/);
  assert.match(register,/passwordChecks\(password\.value\)/);
});
