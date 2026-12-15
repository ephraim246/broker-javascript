import { getPool } from "../database/pool.js";
const allowedAssetFlags = new Set(["use_crypto_feature", "use_transfer"]);
const allowedCoins = new Set(["btc", "eth", "ltc", "link", "bnb", "aave", "usdt", "bch", "xlm", "xrp", "ada"]);

export async function showCryptoAssetSettings(req, res, next) {
  try {
    const [[moresettings]] = await getPool().query("SELECT * FROM settings_conts WHERE id = 1 LIMIT 1");
    const [[settings]] = await getPool().query("SELECT currency, s_currency FROM settings WHERE id = 1 LIMIT 1");
    return res.render("admin/Settings/Crypto/pageview", { title: "Crypto Assets/Exchange Settings", moresettings: moresettings || {}, settings: settings || {} });
  } catch (error) { return next(error); }
}
export async function setAssetStatus(req, res, next) {
  try {
    const asset = req.params.asset, status = req.params.status;
    const isCoin = allowedCoins.has(asset);
    if ((!isCoin && !allowedAssetFlags.has(asset)) || (isCoin ? !["enabled", "disabled"].includes(status) : !["on", "off", "true", "false", "1", "0"].includes(status))) return res.status(400).send("Invalid asset setting");
    await getPool().query("UPDATE settings_conts SET `" + asset + "` = ? WHERE id = 1", [status]);
    req.session.flash = { success: "Asset status updated: " + status };
    return res.redirect("/admin/dashboard/manage-crypto-assets");
  } catch (error) { return next(error); }
}
export async function setExchangeEnabled(req, res, next) {
  try {
    const value = req.params.value;
    if (!["on", "off", "true", "false", "1", "0"].includes(value)) return res.status(400).send("Invalid value");
    await getPool().query("UPDATE settings_conts SET use_crypto_feature = ? WHERE id = 1", [value]);
    req.session.flash = { success: "Cryptocurrency exchange feature updated." };
    return res.redirect("/admin/dashboard/manage-crypto-assets");
  } catch (error) { return next(error); }
}
export async function updateExchangeFee(req,res,next){try{const fee=Number(req.body.fee);const rate=req.body.rate===""?null:Number(req.body.rate);if(!Number.isFinite(fee)||fee<0||(rate!==null&&(!Number.isFinite(rate)||rate<=0))){req.session.flash={message:"Enter a valid exchange fee and currency rate."};return res.redirect("back")}await getPool().query("UPDATE settings_conts SET fee=?,currency_rate=? WHERE id=1",[fee,rate]);req.session.flash={success:"Exchange fee and rate updated."};res.redirect("back")}catch(e){next(e)}}