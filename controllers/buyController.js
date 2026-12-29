import { getPool } from "../database/pool.js";

async function getEthereumUsdPrice() {
  const response = await fetch("https://api.coingecko.com/api/v3/simple/price?ids=ethereum&vs_currencies=usd");
  if (!response.ok) throw new Error("Unable to retrieve the current Ethereum price.");
  const data = await response.json();
  const price = Number(data?.ethereum?.usd);
  if (!Number.isFinite(price) || price <= 0) throw new Error("Ethereum price response was invalid.");
  return price;
}

export async function buyNft(req, res, next) {
  const connection = await getPool().getConnection();
  try {
    const nftId = Number(req.params.nftId);
    const buyerId = req.session.userId;
    const ethPrice = await getEthereumUsdPrice();
    await connection.beginTransaction();
    const [[nft]] = await connection.query("SELECT * FROM nfts WHERE id = ? FOR UPDATE", [nftId]);
    const [[buyer]] = await connection.query("SELECT * FROM users WHERE id = ? FOR UPDATE", [buyerId]);
    if (!nft || !buyer) {
      await connection.rollback();
      req.session.flash = { message: "NFT or buyer account could not be found." };
      return res.redirect("back");
    }
    if (Number(nft.user_id) === Number(buyerId) || nft.status === "sold") {
      await connection.rollback();
      req.session.flash = { message: "This NFT is not available for purchase." };
      return res.redirect("back");
    }
    const totalCost = Number(nft.price) * ethPrice;
    if (!Number.isFinite(totalCost) || totalCost <= 0 || Number(buyer.account_bal) < totalCost) {
      await connection.rollback();
      req.session.flash = { message: "Insufficient balance." };
      return res.redirect("back");
    }
    const [[seller]] = await connection.query("SELECT * FROM users WHERE id = ? FOR UPDATE", [nft.user_id]);
    if (!seller) {
      await connection.rollback();
      req.session.flash = { message: "NFT seller account could not be found." };
      return res.redirect("back");
    }
    await connection.query("UPDATE users SET account_bal = account_bal + ? WHERE id = ?", [totalCost, seller.id]);
    await connection.query("UPDATE users SET account_bal = account_bal - ? WHERE id = ?", [totalCost, buyer.id]);
    await connection.query("UPDATE nfts SET user_id = ?, status = 'sold', updated_at = NOW() WHERE id = ?", [buyer.id, nft.id]);
    await connection.query("INSERT INTO tp_transactions (user, plan, amount, type, created_at, updated_at) VALUES (?, ?, ?, 'Buy NFT', NOW(), NOW())", [buyer.id, `${nft.name} NFT Buy`, totalCost]);
    await connection.commit();
    req.session.flash = { success: "NFT purchased successfully." };
    return res.redirect("/dashboard/nfts/my");
  } catch (error) {
    await connection.rollback().catch(() => {});
    return next(error);
  } finally { connection.release(); }
}
