import { getPool } from "../database/pool.js";
const API="https://app.getonlinetrader.pro/api/v1";
async function providerGet(path){
 const [[settings]]=await getPool().query("SELECT merchant_key,modules FROM settings WHERE id=1 LIMIT 1");
 if(!settings?.merchant_key)throw new Error("Trading signal provider is not configured.");
 let modules=settings.modules;
 if(typeof modules==="string"){try{modules=JSON.parse(modules)}catch{modules={}}}
 if(modules?.signal===false||modules?.signal===0)throw new Error("Trading signals are currently disabled.");
 const response=await fetch(API+path,{headers:{accept:"application/json",token:settings.merchant_key},signal:AbortSignal.timeout(12000)});
 const data=await response.json().catch(()=>({message:"Invalid response from signal provider."}));
 if(!response.ok||data.error)throw new Error(data.message||"Signal provider request failed.");
 return data;
}
export async function tradeSignalsPage(req,res,next){
 try{
  const [subscription,settings]=await Promise.all([providerGet("/subscription?id="+encodeURIComponent(req.user.id)),providerGet("/signal-settings")]);
  return res.render("user/signals/subscribe",{title:"Trade signals",subscription:subscription.data||null,set:settings.data?.settings||settings.settings||{}});
 }catch(e){next(e)}
}
