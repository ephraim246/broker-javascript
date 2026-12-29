import { getPool } from "../database/pool.js";

export async function propertiesPage(req,res,next){
  try{
    const [properties]=await getPool().query("SELECT * FROM properties ORDER BY id DESC");
    const [purchases]=await getPool().query("SELECT plan,amount FROM tp__transactions WHERE user=? AND type='Property' ORDER BY id DESC",[req.user.id]);
    const purchased=new Set(purchases.map(row=>String(row.plan)));
    return res.render("user/properties",{title:"Tesla Marketplace",properties,purchases,purchased});
  }catch(error){next(error)}
}

export async function buyProperty(req,res,next){
  const connection=await getPool().getConnection();
  try{
    await connection.beginTransaction();
    const [[user]]=await connection.query("SELECT id,account_bal FROM users WHERE id=? FOR UPDATE",[req.user.id]);
    const [[property]]=await connection.query("SELECT id,name,price FROM properties WHERE id=? LIMIT 1 FOR UPDATE",[req.params.id]);
    if(!user||!property){await connection.rollback();req.session.flash={message:"Property not found."};return res.redirect("/dashboard/properties")}
    const [[already]]=await connection.query("SELECT id FROM tp__transactions WHERE user=? AND type='Property' AND plan=? LIMIT 1",[user.id,property.name]);
    if(already){await connection.rollback();req.session.flash={success:"You have already purchased this property."};return res.redirect("/dashboard/properties")}
    const price=Number(property.price);
    if(!Number.isFinite(price)||price<0){await connection.rollback();throw new Error("Invalid property price in database.")}
    if(Number(user.account_bal)<price){await connection.rollback();req.session.flash={message:"Insufficient funds. Please deposit before purchasing."};return res.redirect("/dashboard/deposits")}
    await connection.query("UPDATE users SET account_bal=account_bal-?,updated_at=NOW() WHERE id=?",[price,user.id]);
    await connection.query("INSERT INTO tp__transactions (user,plan,amount,type,created_at,updated_at) VALUES (?,?,?,'Property',NOW(),NOW())",[user.id,property.name,price]);
    await connection.commit();
    req.session.flash={success:"Property purchased successfully."};
    return res.redirect("/dashboard/properties");
  }catch(error){await connection.rollback().catch(()=>{});next(error)}finally{connection.release()}
}

export async function connectWalletInfo(req,res){
  return res.render("user/connect-wallet",{title:"Connect Wallet"});
}
