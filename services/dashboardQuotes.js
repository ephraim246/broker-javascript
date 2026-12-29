// Display-only quotes. Never used to settle exchanges.
let cached, pending, retryAt = 0;
export async function dashboardQuotes(req,res) {
  res.set("Cache-Control","private, no-store");
  if (!pending && Date.now() >= retryAt) {
    retryAt = Date.now() + 60000;
    pending = Promise.all(["BTC","ETH"].map(async symbol => {
      const response = await fetch("https://api.coinbase.com/v2/prices/" + symbol + "-USD/spot", {signal:AbortSignal.timeout(4500)});
      if (!response.ok) throw new Error("Price unavailable");
      const {data} = await response.json();
      const value = Number(data?.amount);
      if (data?.currency !== "USD" || data.base !== symbol || !Number.isFinite(value) || value <= 0) throw new Error("Invalid quote");
      return value;
    })).then(([btc,eth])=>{cached={btc,eth,at:Date.now()};})
      .catch(()=>{}).finally(()=>{pending=null;});
  }
  await pending;
  if (!cached || Date.now()-cached.at>300000) return res.status(503).json({unavailable:true});
  return res.json({...cached,stale:Date.now()-cached.at>=60000});
}
