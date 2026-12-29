import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
function key(){const value=process.env.APP_KEY||process.env.SESSION_SECRET;if(!value||value==="replace-before-deployment")throw new Error("Configure APP_KEY or SESSION_SECRET before enabling account 2FA.");return createHash("sha256").update(value).digest();}
export function seal(value){const iv=randomBytes(12),c=createCipheriv("aes-256-gcm",key(),iv),data=Buffer.concat([c.update(JSON.stringify(value)),c.final()]);return ["enc","v1",iv.toString("base64url"),c.getAuthTag().toString("base64url"),data.toString("base64url")].join(":");}
export function unseal(value){
 const stored=String(value||"");
 if(stored.startsWith("enc:v1:")){
  const p=stored.split(":");
  if(p.length!==5)throw Error("Invalid encrypted 2FA data.");
  const d=createDecipheriv("aes-256-gcm",key(),Buffer.from(p[2],"base64url"));
  d.setAuthTag(Buffer.from(p[3],"base64url"));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(p[4],"base64url")),d.final()]).toString());
 }
 // Laravel's encrypted casts use APP_KEY with AES-256-CBC by default.
 const configured=process.env.APP_KEY||"";
 const legacyKey=configured.startsWith("base64:")?Buffer.from(configured.slice(7),"base64"):Buffer.from(configured);
 if(legacyKey.length!==32)throw Error("This account uses Laravel-encrypted two-factor data. Configure the original Laravel APP_KEY to preserve existing authenticator access.");
 try{
  const payload=JSON.parse(Buffer.from(stored,"base64").toString("utf8"));
  const iv=Buffer.from(payload.iv,"base64"),ciphertext=Buffer.from(payload.value,"base64");
  const expected=createHmac("sha256",legacyKey).update(payload.iv+payload.value).digest("hex");
  const actual=Buffer.from(String(payload.mac||""));
  const wanted=Buffer.from(expected);
  if(actual.length!==wanted.length||!timingSafeEqual(actual,wanted))throw Error("Laravel encryption MAC verification failed.");
  const decipher=createDecipheriv("aes-256-cbc",legacyKey,iv);
  const plain=Buffer.concat([decipher.update(ciphertext),decipher.final()]).toString("utf8");
  try{return JSON.parse(plain);}catch{return plain;}
 }catch(error){throw new Error("Unable to decrypt the existing Laravel two-factor data. Check that APP_KEY matches the original Laravel application. "+error.message);}
}
const alphabet="ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export function newSecret(){let bits="";for(const b of randomBytes(20))bits+=b.toString(2).padStart(8,"0");let out="";for(let i=0;i<bits.length;i+=5)out+=alphabet[parseInt(bits.slice(i,i+5).padEnd(5,"0"),2)];return out;}
function decode(s){let bits="";for(const c of s){const n=alphabet.indexOf(c);if(n<0)throw Error("Invalid TOTP secret.");bits+=n.toString(2).padStart(5,"0");}const a=[];for(let i=0;i+8<=bits.length;i+=8)a.push(parseInt(bits.slice(i,i+8),2));return Buffer.from(a);}
export function verifyCode(secret,code,now=Date.now()){if(!/^\d{6}$/.test(String(code)))return false;const keyBytes=decode(secret),counter=Math.floor(now/30000);for(let step=-1;step<=1;step++){const b=Buffer.alloc(8);b.writeBigUInt64BE(BigInt(counter+step));const h=createHmac("sha1",keyBytes).update(b).digest(),i=h[h.length-1]&15,n=(h[i]&127)*0x1000000+(h[i+1]&255)*0x10000+(h[i+2]&255)*0x100+(h[i+3]&255),expected=Buffer.from(String(n%1e6).padStart(6,"0")),actual=Buffer.from(String(code));if(timingSafeEqual(expected,actual))return true;}return false;}
export function newRecoveryCodes(){return Array.from({length:8},()=>{const s=randomBytes(5).toString("hex").toUpperCase();return s.slice(0,5)+"-"+s.slice(5);});}
export function useRecoveryCode(codes,value){const normalized=String(value||"").replace(/\s/g,"").toUpperCase(),i=codes.findIndex(x=>x.replace(/\s/g,"").toUpperCase()===normalized);return i<0?null:codes.filter((_,n)=>n!==i);}
