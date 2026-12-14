import { createHmac } from "node:crypto";
import { getPool } from "../database/pool.js";

const API_URL = "https://www.coinpayments.net/api.php";

async function credentials() {
  if (process.env.COINPAYMENTS_PUBLIC_KEY && process.env.COINPAYMENTS_PRIVATE_KEY) {
    return {
      publicKey: process.env.COINPAYMENTS_PUBLIC_KEY,
      privateKey: process.env.COINPAYMENTS_PRIVATE_KEY
    };
  }
  const [[record]] = await getPool().query(
    "SELECT cp_p_key, cp_pv_key FROM cp_transactions WHERE id = 1 LIMIT 1"
  );
  if (!record?.cp_p_key || !record?.cp_pv_key) {
    throw new Error("CoinPayments API credentials are not configured.");
  }
  return { publicKey: record.cp_p_key, privateKey: record.cp_pv_key };
}

export async function createCoinPaymentsWithdrawal({ amount, coin, address, currency2, addTxFee = true }) {
  if (!Number.isFinite(Number(amount)) || Number(amount) <= 0) {
    throw new Error("CoinPayments withdrawal amount is invalid.");
  }
  if (!coin || !address || !currency2) {
    throw new Error("CoinPayments requires a coin, destination address, and settlement currency.");
  }

  const keys = await credentials();
  const params = new URLSearchParams({
    version: "1",
    cmd: "create_withdrawal",
    key: keys.publicKey,
    format: "json",
    amount: String(amount),
    add_tx_fee: addTxFee ? "1" : "0",
    currency: String(coin),
    currency2: String(currency2),
    address: String(address),
    auto_confirm: "0"
  });
  const body = params.toString();
  const signature = createHmac("sha512", keys.privateKey).update(body).digest("hex");

  const response = await fetch(API_URL, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      HMAC: signature,
      accept: "application/json"
    },
    body,
    signal: AbortSignal.timeout(20000)
  });
  if (!response.ok) throw new Error("CoinPayments API returned HTTP " + response.status + ".");
  const result = await response.json();
  if (result.error !== "ok" || !result.result?.id) {
    throw new Error(result.error || "CoinPayments did not confirm the withdrawal.");
  }
  return {
    transactionId: String(result.result.id),
    status: result.result.status ?? null,
    raw: result
  };
}
