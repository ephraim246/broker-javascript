import test from "node:test";
import assert from "node:assert/strict";
import ejs from "ejs";
import { captchaView, passesCaptcha } from "../services/recaptcha.js";

test("admin reCAPTCHA keys work as a pair and missing tokens fail closed", async ()=>{
  const settings={captcha:"true",capt_sitekey:"site",capt_secret:"private"};
  assert.deepEqual(captchaView(settings),{captchaRequired:true,captchaSiteKey:"site"});
  assert.equal(await passesCaptcha(settings,{body:{}}),false);
  const req={body:{"g-recaptcha-response":"test"}};
  assert.equal(await passesCaptcha(settings,req,async (_,options)=>({
    ok:true,json:async()=>({success:options.body.get("secret")==="private"})
  })),true);
  for(const page of ["login","register"]){
    const html=await ejs.renderFile("views/auth/"+page+".ejs",{
      settings,...captchaView(settings),flash:{},title:page,countries:[],currencies:{}
    });
    assert.match(html,/data-key="site"/);
    assert.doesNotMatch(html,/private/);
  }
});

test("listing cards open product details and only details offer checkout",async()=>{
  const data={layout(){},properties:[{id:3,category:"car",name:"Test",price:123}],
    purchased:new Set(),purchases:[],detail:false};
  const render=()=>ejs.renderFile("views/user/properties.ejs",data);
  const grid=await render();
  assert.match(grid,/properties\?item=3/);
  assert.doesNotMatch(grid,/properties\/buy/);
  data.detail=true;
  assert.match(await render(),/properties\/buy\/3/);
  data.properties[0].sold_at="2026-12-29";
  assert.doesNotMatch(await render(),/properties\/buy/);
});

test("settings form does not echo secrets",async()=>{
  const settings={smtp_password:"private1",capt_secret:"private2",google_secret:"private3"};
  const html=await ejs.renderFile("views/admin/Settings/AppSettings/email.ejs",{settings,emailEnabled:false});
  assert.doesNotMatch(html,/private[123]/);
  assert.match(html,/disabled on the server/);
});
