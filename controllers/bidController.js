import { getPool } from "../database/pool.js";

async function getEthereumUsdPrice() {
  const response = await fetch("https://api.coingecko.com/api/v3/simple/price?ids=ethereum&vs_currencies=usd");
  if (!response.ok) throw new Error("Unable to retrieve the current Ethereum price.");
  const data = await response.json();
  const price = Number(data?.ethereum?.usd);
  if (!Number.isFinite(price) || price <= 0) throw new Error("Ethereum price response was invalid.");
  return price;
}

export async function placeBid(req, res, next) {
  try {
    const amount = Number(req.body.amount);
    const nftId = Number(req.params.nftId);
    if (!Number.isFinite(amount) || amount <= 0) {
      req.session.flash = { message: "Enter a valid bid amount." };
      return res.redirect("back");
    }
    const ethPrice = await getEthereumUsdPrice();
    const connection = await getPool().getConnection();
    try {
      await connection.beginTransaction();
      const [[nft]] = await connection.query("SELECT * FROM nfts WHERE id = ? FOR UPDATE", [nftId]);
      if (!nft) { await connection.rollback(); req.session.flash = { message: "NFT not found." }; return res.redirect("back"); }
      const [[user]] = await connection.query("SELECT * FROM users WHERE id = ? FOR UPDATE", [req.session.userId]);
      if (!user || Number(user.account_bal) < amount * ethPrice) {
        await connection.rollback();
        req.session.flash = { message: "Insufficient balance to place bid." };
        return res.redirect("back");
      }
      await connection.query("INSERT INTO bids (nft_id, user_id, amount, status, expires_at, created_at, updated_at) VALUES (?, ?, ?, 'pending', DATE_ADD(NOW(), INTERVAL 2 DAY), NOW(), NOW())", [nftId, user.id, amount]);
      await connection.commit();
      req.session.flash = { success: "Bid placed successfully." };
      return res.redirect("back");
    } catch (error) { await connection.rollback(); throw error; }
    finally { connection.release(); }
  } catch (error) { next(error); }
}
