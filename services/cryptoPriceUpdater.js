import { getPool } from "../database/pool.js";

export async function updateCryptoPrices() {
  const response = await fetch("https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=50&page=1&sparkline=false", {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(20000)
  });
  if (!response.ok) throw new Error("CoinGecko returned HTTP " + response.status);
  const coins = await response.json();
  if (!Array.isArray(coins)) throw new Error("CoinGecko returned an invalid response");

  const pool = getPool();
  let updated = 0;
  for (const coin of coins) {
    if (!coin.symbol || !coin.name || coin.current_price == null) continue;
    const symbol = String(coin.symbol).toUpperCase() + "/USD";
    await pool.query(
      `INSERT INTO instruments
        (symbol, name, type, open, high, low, close, price, percent_change_24h, \`change\`, market_cap, volume, logo, created_at, updated_at)
       VALUES (?, ?, 'crypto', NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())
       ON DUPLICATE KEY UPDATE
        name=VALUES(name), type='crypto', high=VALUES(high), low=VALUES(low),
        close=VALUES(close), price=VALUES(price), percent_change_24h=VALUES(percent_change_24h),
        \`change\`=VALUES(\`change\`), market_cap=VALUES(market_cap), volume=VALUES(volume),
        logo=VALUES(logo), updated_at=NOW()`,
      [symbol, coin.name, coin.high_24h, coin.low_24h, coin.current_price,
       coin.current_price, coin.price_change_percentage_24h, coin.price_change_24h,
       coin.market_cap, coin.total_volume, coin.image]
    );
    updated++;
  }
  return { updated, provider: "CoinGecko" };
}
