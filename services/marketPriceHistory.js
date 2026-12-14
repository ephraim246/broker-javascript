import { getPool } from "../database/pool.js";

function minuteStart(date) {
  const value = new Date(date);
  value.setSeconds(0, 0);
  return value;
}

async function savePrice(pool, instrumentId, timestamp, values, source) {
  const [rows] = await pool.query(
    "SELECT id FROM market_prices WHERE instrument_id = ? AND timestamp = ? AND interval = '1m' LIMIT 1",
    [instrumentId, timestamp]
  );
  const fields = [values.open, values.high, values.low, values.close, values.volume ?? null, source];
  if (rows.length) {
    await pool.query(
      "UPDATE market_prices SET open=?, high=?, low=?, close=?, volume=?, source=?, updated_at=NOW() WHERE id=?",
      [...fields, rows[0].id]
    );
  } else {
    await pool.query(
      "INSERT INTO market_prices (instrument_id, open, high, low, close, volume, timestamp, interval, source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, '1m', ?, NOW(), NOW())",
      [instrumentId, ...fields.slice(0, 5), timestamp, source]
    );
  }
}

function finnhubSymbol(symbol, type) {
  if (type === "forex") return "OANDA:" + String(symbol).replace("/", "_");
  if (type === "crypto") return "COINBASE:" + String(symbol).replace("/", "-");
  if (type === "commodity") {
    const map = { XAUUSD:"OANDA:XAU_USD", XAGUSD:"OANDA:XAG_USD", XBRUSD:"OANDA:BCO_USD", XTIUSD:"OANDA:WTI_USD" };
    return map[symbol] || symbol;
  }
  if (type === "index") {
    const map = { "^GSPC":"SPX", "^DJI":"DJI", "^IXIC":"NDX", "^FTSE":"FTSE:FTSE", "^GDAXI":"XETR:DAX" };
    return map[symbol] || String(symbol).replace(/^\^/, "");
  }
  return symbol;
}

export async function collectMarketPriceHistory() {
  const pool = getPool();
  const [instruments] = await pool.query("SELECT id, symbol, type, price FROM instruments ORDER BY id ASC");
  let saved = 0, skipped = 0, failed = 0;
  const cryptoResponse = await fetch(
    "https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=50&page=1&sparkline=false",
    { signal: AbortSignal.timeout(20000) }
  );
  if (!cryptoResponse.ok) throw new Error("CoinGecko returned HTTP " + cryptoResponse.status);
  const coins = await cryptoResponse.json();
  const cryptoMap = new Map(coins.map(function (coin) { return [String(coin.symbol).toUpperCase() + "/USD", coin]; }));
  const now = new Date();
  const timestamp = minuteStart(now);

  for (const instrument of instruments) {
    try {
      if (instrument.type === "crypto") {
        const coin = cryptoMap.get(instrument.symbol);
        if (!coin || coin.current_price == null) { skipped++; continue; }
        const price = Number(coin.current_price);
        await savePrice(pool, instrument.id, timestamp, {
          open: price, high: price, low: price, close: price, volume: coin.total_volume
        }, "coingecko");
        await pool.query("UPDATE instruments SET price=?, updated_at=NOW() WHERE id=?", [price, instrument.id]);
        saved++;
        continue;
      }

      const apiKey = process.env.FINNHUB_API_KEY;
      if (!apiKey) throw new Error("FINNHUB_API_KEY is not configured");
      const url = new URL("https://finnhub.io/api/v1/stock/candle");
      url.searchParams.set("symbol", finnhubSymbol(instrument.symbol, instrument.type));
      url.searchParams.set("resolution", "1");
      url.searchParams.set("from", String(Math.floor(now.getTime() / 1000) - 300));
      url.searchParams.set("to", String(Math.floor(now.getTime() / 1000)));
      url.searchParams.set("token", apiKey);
      const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error("Finnhub HTTP " + response.status);
      const data = await response.json();
      if (data.s !== "ok" || !Array.isArray(data.t)) { skipped++; continue; }

      for (let i = 0; i < data.t.length; i++) {
        const candleTime = minuteStart(new Date(data.t[i] * 1000));
        await savePrice(pool, instrument.id, candleTime, {
          open: data.o[i], high: data.h[i], low: data.l[i], close: data.c[i], volume: data.v && data.v[i]
        }, "finnhub");
        saved++;
      }
      if (data.c && data.c.length) {
        await pool.query("UPDATE instruments SET price=?, updated_at=NOW() WHERE id=?", [data.c[data.c.length - 1], instrument.id]);
      }
    } catch (error) {
      failed++;
      console.error("Historical market price failed for " + instrument.symbol + ":", error.message);
    }
  }
  return { instruments: instruments.length, saved, skipped, failed };
}
