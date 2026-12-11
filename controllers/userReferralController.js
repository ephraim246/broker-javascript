import { getPool } from "../database/pool.js";

export async function referralPage(req,res,next){
 try{
  const [[user]]=await getPool().query("SELECT id,name,username,ref_link,ref_earnings FROM users WHERE id=? LIMIT 1",[req.user.id]);
  const [settingsRows]=await getPool().query("SELECT site_name,site_address FROM settings WHERE id=1 LIMIT 1");
  const [allUsers]=await getPool().query("SELECT id,name,l_name,username,ref_by,status,created_at FROM users WHERE ref_by IS NOT NULL ORDER BY created_at DESC");
  const children=new Map();
  for(const member of allUsers){const key=String(member.ref_by);if(!children.has(key))children.set(key,[]);children.get(key).push(member)}
  const referrals=[];const queue=(children.get(String(req.user.id))||[]).map(member=>({member,level:0,parent:req.user.id}));
  const visited=new Set();
  while(queue.length){const item=queue.shift();if(visited.has(item.member.id)||item.level>5)continue;visited.add(item.member.id);referrals.push({...item.member,level:item.level,parent_id:item.parent});for(const child of children.get(String(item.member.id))||[])queue.push({member:child,level:item.level+1,parent:item.member.id})}
  const origin=String(settingsRows[0]?.site_address||req.protocol+"://"+req.get("host")).replace(/\/$/,"");
  const referralLink=user.ref_link||origin+"/ref/"+encodeURIComponent(user.username||"");
  return res.render("user/referuser",{title:"Refer users",settings:settingsRows[0]||{},user,referrals,referralLink});
 }catch(e){next(e)}
}
