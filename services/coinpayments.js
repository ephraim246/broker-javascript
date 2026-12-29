import { createHmac, timingSafeEqual as requireTimingSafeEqual } from "node:crypto";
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


export async function getCoinPaymentsConfig() {
  const [[record]] = await getPool().query(
    "SELECT cp_p_key, cp_pv_key, cp_m_id, cp_ipn_secret FROM cp_transactions WHERE id = 1 LIMIT 1"
  );
  const publicKey = process.env.COINPAYMENTS_PUBLIC_KEY || record?.cp_p_key;
  const privateKey = process.env.COINPAYMENTS_PRIVATE_KEY || record?.cp_pv_key;
  const merchantId = process.env.COINPAYMENTS_MERCHANT_ID || record?.cp_m_id;
  const ipnSecret = process.env.COINPAYMENTS_IPN_SECRET || record?.cp_ipn_secret;
  if (!publicKey || !privateKey || !merchantId || !ipnSecret) {
    throw new Error("CoinPayments public key, private key, merchant ID, and IPN secret must all be configured.");
  }
  return { publicKey, privateKey, merchantId, ipnSecret };
}

async function coinPaymentsApiCall(command, fields) {
  const keys = await credentials();
  const params = new URLSearchParams({
    version: "1",
    cmd: command,
    key: keys.publicKey,
    format: "json",
    ...fields
  });
  const body = params.toString();
  const signature = createHmac("sha512", keys.privateKey).update(body).digest("hex");
  const response = await fetch(API_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", HMAC: signature, accept: "application/json" },
    body,
    signal: AbortSignal.timeout(20000)
  });
  if (!response.ok) throw new Error("CoinPayments API returned HTTP " + response.status + ".");
  const result = await response.json();
  if (result.error !== "ok" || !result.result) throw new Error(result.error || "CoinPayments request failed.");
  return result.result;
}

export async function createCoinPaymentsDeposit({ amount, currency1, currency2, buyerEmail, buyerName, address, ipnUrl }) {
  if (!Number.isFinite(Number(amount)) || Number(amount) <= 0) throw new Error("CoinPayments deposit amount is invalid.");
  if (!currency1 || !currency2 || !buyerEmail || !ipnUrl) throw new Error("CoinPayments deposit details are incomplete.");
  const result = await coinPaymentsApiCall("create_transaction", {
    amount: String(amount),
    currency1: String(currency1).toUpperCase(),
    currency2: String(currency2).toUpperCase(),
    buyer_email: String(buyerEmail),
    buyer_name: String(buyerName || ""),
    item_name: "Account deposit",
    address: String(address || ""),
    ipn_url: String(ipnUrl)
  });
  if (!result.txn_id || !result.address || !result.amount) throw new Error("CoinPayments returned incomplete payment instructions.");
  return {
    transactionId: String(result.txn_id),
    amount: String(result.amount),
    address: String(result.address),
    qrCodeUrl: result.qrcode_url ? String(result.qrcode_url) : "",
    timeout: Number(result.timeout || 0)
  };
}

export async function getCoinPaymentsTransactionInfo(transactionId) {
  if (!transactionId) throw new Error("CoinPayments transaction ID is required.");
  return coinPaymentsApiCall("get_tx_info", { txid: String(transactionId) });
}

export function verifyCoinPaymentsIpnSignature(rawBody, signature, secret) {
  if (!Buffer.isBuffer(rawBody) || !rawBody.length || !signature || !secret) return false;
  const expected = createHmac("sha512", String(secret)).update(rawBody).digest("hex");
  const supplied = Buffer.from(String(signature).trim().toLowerCase(), "utf8");
  const calculated = Buffer.from(expected, "utf8");
  return supplied.length === calculated.length && requireTimingSafeEqual(supplied, calculated);
}
