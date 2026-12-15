import { getPool } from "../database/pool.js";

function formatSymbol(symbol, type) {
  if (type === "forex") {
    let value = String(symbol);
    if (value.startsWith("OANDA:")) return value;
    if (value.includes(":")) value = value.split(":").pop();
    if (value.includes("/")) return "OANDA:" + value.replace("/", "_");
    if (value.includes("_")) return "OANDA:" + value;
    if (/^[A-Z]{6}$/.test(value)) return "OANDA:" + value.slice(0, 3) + "_" + value.slice(3);
    return "OANDA:" + value;
  }
  if (type === "index") {
    const map = { GSPC:"SPX", "^GSPC":"SPX", SPX:"SPX", DJI:"DJI", "^DJI":"DJI",
      IXIC:"NDX", "^IXIC":"NDX", NDX:"NDX", FTSE:"FTSE:FTSE", "^FTSE":"FTSE:FTSE",
      GDAXI:"XETR:DAX", "^GDAXI":"XETR:DAX", FCHI:"EURONEXT:PX1", "^FCHI":"EURONEXT:PX1" };
    return map[symbol] || String(symbol).replace(/^\^/, "");
  }
  if (type === "crypto") {
    const value = String(symbol);
    if (value.includes("/")) return "COINBASE:" + value.replace("/", "-");
    return "BINANCE:" + value;
  }
  if (type === "commodity") {
    const map = { XAUUSD:"OANDA:XAU_USD", XAGUSD:"OANDA:XAG_USD",
      XBRUSD:"OANDA:BCO_USD", XTIUSD:"OANDA:WTI_USD" };
    return map[symbol] || symbol;
  }
  return symbol;
}

const wait = function (ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); };

export async function updateMarketInstruments(options) {
  const apiKey = process.env.FINNHUB_API_KEY;
  if (!apiKey) throw new Error("FINNHUB_API_KEY is not configured");
  const pool = getPool();
  const [symbols] = await pool.query("SELECT symbol, type FROM instruments ORDER BY id ASC");
  const defaults = [
    ["AAPL","stock"],["MSFT","stock"],["AMZN","stock"],["GOOGL","stock"],["TSLA","stock"],["META","stock"],["NVDA","stock"],
    ["^GSPC","index"],["^DJI","index"],["^IXIC","index"],["^FTSE","index"],["^GDAXI","index"],
    ["EUR/USD","forex"],["GBP/USD","forex"],["USD/JPY","forex"],["USD/CHF","forex"],
    ["XAUUSD","commodity"],["XAGUSD","commodity"],["XBRUSD","commodity"]
  ];
  let items = symbols.length ? symbols : defaults.map(function (x) { return { symbol:x[0], type:x[1] }; });
  if (options && options.forexOnly) items = items.filter(function (x) { return x.type === "forex"; });

  let updated = 0, failed = 0, rateLimited = 0;
  for (const item of items) {
    try {
      const apiSymbol = formatSymbol(item.symbol, item.type);
      const url = new URL("https://finnhub.io/api/v1/quote");
      url.searchParams.set("symbol", apiSymbol);
      url.searchParams.set("token", apiKey);
      let response = await fetch(url, { signal: AbortSignal.timeout(12000) });
      if (response.status === 429) {
        rateLimited++;
        await wait(60000);
        response = await fetch(url, { signal: AbortSignal.timeout(12000) });
      }
      if (response.status === 404 && item.type === "index") {
        const alternateSymbol = apiSymbol.replace(/I:|\\^/g, "");
        if (alternateSymbol && alternateSymbol !== apiSymbol) {
          const alternateUrl = new URL("https://finnhub.io/api/v1/quote");
          alternateUrl.searchParams.set("symbol", alternateSymbol);
          alternateUrl.searchParams.set("token", apiKey);
          response = await fetch(alternateUrl, { signal: AbortSignal.timeout(12000) });
        }
      }
      if (response.status === 401) throw new Error("Finnhub rejected the API key (HTTP 401)");
      if (!response.ok) {
        const [existing] = await pool.query("SELECT id, price FROM instruments WHERE symbol = ? LIMIT 1", [item.symbol]);
        if (existing.length && Number(existing[0].price) > 0) {
          await pool.query("UPDATE instruments SET updated_at = NOW() WHERE id = ?", [existing[0].id]);
          updated++;
          continue;
        }
        throw new Error("Finnhub HTTP " + response.status);
      }
      const quote = await response.json();
      if (!quote || quote.c == null) throw new Error("Finnhub quote missing current price");

      let price = Number(quote.c || 0);
      const previous = Number(quote.pc || 0);
      if (price === 0 && previous > 0) price = previous;
      let name = item.symbol, logo = null, marketCap = null, volume = null;

      if (item.type === "stock") {
        const profileUrl = new URL("https://finnhub.io/api/v1/stock/profile2");
        profileUrl.searchParams.set("symbol", apiSymbol);
        profileUrl.searchParams.set("token", apiKey);
        await wait(1200);
        const profileResponse = await fetch(profileUrl, { signal: AbortSignal.timeout(12000) });
        if (profileResponse.ok) {
          const profile = await profileResponse.json();
          name = profile.name || name;
          logo = profile.logo || null;
          marketCap = profile.marketCapitalization || null;
        }

        await wait(1200);
        const candleUrl = new URL("https://finnhub.io/api/v1/stock/candle");
        candleUrl.searchParams.set("symbol", apiSymbol);
        candleUrl.searchParams.set("resolution", "D");
        candleUrl.searchParams.set("from", String(Math.floor(Date.now() / 1000) - 86400));
        candleUrl.searchParams.set("to", String(Math.floor(Date.now() / 1000)));
        candleUrl.searchParams.set("token", apiKey);
        const candleResponse = await fetch(candleUrl, { signal: AbortSignal.timeout(12000) });
        if (candleResponse.ok) {
          const candle = await candleResponse.json();
          if (Array.isArray(candle.v) && candle.v.length) volume = Number(candle.v[candle.v.length - 1]);
        }
      }

      await pool.query(
        `INSERT INTO instruments
          (symbol, name, type, open, high, low, close, price, \`change\`, percent_change_24h, market_cap, volume, logo, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())
         ON DUPLICATE KEY UPDATE name=VALUES(name), type=VALUES(type), open=VALUES(open),
          high=VALUES(high), low=VALUES(low), close=VALUES(close), price=VALUES(price),
          \`change\`=VALUES(\`change\`), percent_change_24h=VALUES(percent_change_24h),
          market_cap=COALESCE(VALUES(market_cap), market_cap), volume=COALESCE(VALUES(volume), volume),
          logo=COALESCE(VALUES(logo), logo), updated_at=NOW()`,
        [item.symbol, name, item.type, Number(quote.o || price), Number(quote.h || price),
         Number(quote.l || price), previous, price, previous > 0 ? price - previous : 0,
         previous > 0 ? ((price - previous) / previous) * 100 : 0, marketCap, volume, logo]
      );
      updated++;
      await wait(1200);
    } catch (error) {
      failed++;
      console.error("Market update failed for " + item.symbol + ":", error.message);
    }
  }
  return { total: items.length, updated, failed, rateLimited, provider: "Finnhub" };
}
