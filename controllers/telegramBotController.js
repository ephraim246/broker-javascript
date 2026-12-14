import { getPool } from "../database/pool.js";
import { timingSafeEqual } from "node:crypto";

const SIGNAL_API = "https://app.getonlinetrader.pro/api/v1";

function allowedTelegramUsers() {
  return new Set(String(process.env.TELEGRAM_ALLOWED_USER_IDS || "")
    .split(",").map(function (value) { return value.trim(); }).filter(Boolean));
}

function sameSecret(received, expected) {
  if (!received || !expected) return false;
  const left = Buffer.from(String(received));
  const right = Buffer.from(String(expected));
  return left.length === right.length && timingSafeEqual(left, right);
}

async function telegramApi(token, method, payload) {
  const response = await fetch("https://api.telegram.org/bot" + token + "/" + method, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15000)
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.ok !== true) {
    throw new Error(result.description || "Telegram API request failed.");
  }
  return result.result;
}

async function sendMessage(token, chatId, text, keyboard) {
  const payload = { chat_id: chatId, text: String(text).slice(0, 4000), disable_web_page_preview: true };
  if (keyboard) payload.reply_markup = { inline_keyboard: keyboard };
  return telegramApi(token, "sendMessage", payload);
}

function menuKeyboard() {
  return [[
    { text: "Post Signal", callback_data: "post_signal" },
    { text: "Update Result", callback_data: "update_result" }
  ], [{ text: "Pause", callback_data: "pause" }]];
}

function yesNoKeyboard() {
  return [[
    { text: "Yes", callback_data: "yes" },
    { text: "No", callback_data: "no" }
  ], [{ text: "Pause", callback_data: "pause" }]];
}

async function signalProvider(path, method, body) {
  const [[settings]] = await getPool().query("SELECT merchant_key FROM settings WHERE id = 1 LIMIT 1");
  if (!settings?.merchant_key) throw new Error("Signal provider API key is not configured.");
  let url = SIGNAL_API + path;
  const options = {
    method,
    headers: { accept: "application/json", token: settings.merchant_key },
    signal: AbortSignal.timeout(15000)
  };
  if (method === "GET" && body) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(body)) {
      if (value !== undefined && value !== null) query.set(key, String(value));
    }
    if (query.size) url += "?" + query.toString();
  } else if (body) {
    options.headers["content-type"] = "application/json";
    options.body = JSON.stringify(body);
  }
  const response = await fetch(url, options);
  const data = await response.json().catch(() => ({ message: "Signal provider returned an invalid response." }));
  if (!response.ok || data.error) throw new Error(data.message || "Signal provider request failed.");
  return data;
}

async function loadConversation(chatId) {
  const [[row]] = await getPool().query(
    "SELECT state, data, updated_at FROM telegram_bot_sessions WHERE chat_id = ? LIMIT 1",
    [chatId]
  );
  if (!row || Date.now() - new Date(row.updated_at).getTime() > 40 * 60 * 1000) {
    return { state: "idle", data: {} };
  }
  let data = {};
  try { data = typeof row.data === "string" ? JSON.parse(row.data) : (row.data || {}); }
  catch { data = {}; }
  return { state: row.state || "idle", data };
}

async function saveConversation(chatId, userId, state, data) {
  await getPool().query(
    "INSERT INTO telegram_bot_sessions (chat_id, telegram_user_id, state, data, updated_at) VALUES (?, ?, ?, ?, NOW()) ON DUPLICATE KEY UPDATE telegram_user_id = VALUES(telegram_user_id), state = VALUES(state), data = VALUES(data), updated_at = NOW()",
    [chatId, userId, state, JSON.stringify(data || {})]
  );
}

async function clearConversation(chatId) {
  await getPool().query("DELETE FROM telegram_bot_sessions WHERE chat_id = ?", [chatId]);
}

function isPositiveNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0;
}

async function handleConversation(token, chatId, userId, text, state, data) {
  const value = String(text || "").trim();
  const lower = value.toLowerCase();
  if (["hi", "hello", "/start", "start"].includes(lower)) {
    await saveConversation(chatId, userId, "choose_action", {});
    return sendMessage(token, chatId, "Hello. What would you like to do?", menuKeyboard());
  }
  if (lower === "pause" || lower === "/cancel") {
    await clearConversation(chatId);
    return sendMessage(token, chatId, "Conversation paused. Send Hi whenever you want to start again.");
  }

  if (state === "choose_action" || state === "idle") {
    if (value === "post_signal" || lower === "post signal") {
      await saveConversation(chatId, userId, "trade_direction", {});
      return sendMessage(token, chatId, "Enter trade direction: BUY or SELL.");
    }
    if (value === "update_result" || lower === "update result") {
      await saveConversation(chatId, userId, "update_ref", {});
      return sendMessage(token, chatId, "Enter the signal reference ID.");
    }
    return sendMessage(token, chatId, "I did not understand. Choose an action or send Hi.", menuKeyboard());
  }

  if (state === "trade_direction") {
    if (!["buy", "sell"].includes(lower)) return sendMessage(token, chatId, "Enter BUY or SELL.");
    data.direction = lower.toUpperCase();
    await saveConversation(chatId, userId, "pair", data);
    return sendMessage(token, chatId, "Enter the currency pair, for example EUR/USD.");
  }
  if (state === "pair") {
    if (!/^[A-Za-z0-9]{2,12}\/[A-Za-z0-9]{2,12}$/.test(value)) {
      return sendMessage(token, chatId, "Enter a valid pair such as EUR/USD.");
    }
    data.pair = value.toUpperCase();
    await saveConversation(chatId, userId, "price", data);
    return sendMessage(token, chatId, "Enter the entry price.");
  }
  if (["price", "tp1", "tp2", "sl1"].includes(state)) {
    if (!isPositiveNumber(value)) return sendMessage(token, chatId, "Enter a positive numeric price.");
    data[state] = Number(value);
    const next = { price: "tp1", tp1: "tp2", tp2: "sl1", sl1: "confirm_signal" }[state];
    await saveConversation(chatId, userId, next, data);
    if (next === "confirm_signal") {
      return sendMessage(token, chatId,
        "Review signal:\n" + data.direction + " " + data.pair +
        "\nEntry: " + data.price + "\nTP1: " + data.tp1 +
        "\nTP2: " + data.tp2 + "\nStop loss: " + data.sl1 +
        "\n\nPublish this signal?", yesNoKeyboard());
    }
    const prompts = { tp1: "Enter the first take profit.", tp2: "Enter the second take profit.", sl1: "Enter the stop loss." };
    return sendMessage(token, chatId, prompts[next]);
  }
  if (state === "confirm_signal") {
    if (["no", "false"].includes(lower)) {
      await saveConversation(chatId, userId, "choose_action", {});
      return sendMessage(token, chatId, "Signal cancelled.", menuKeyboard());
    }
    if (!["yes", "true"].includes(lower)) return sendMessage(token, chatId, "Choose Yes or No.", yesNoKeyboard());
    try {
      const posted = await signalProvider("/post-signals", "POST", {
        direction: data.direction, pair: data.pair, price: data.price,
        tp1: data.tp1, tp2: data.tp2, sl1: data.sl1
      });
      const signalId = posted.data?.signal?.id || posted.signal?.id;
      if (!signalId) throw new Error("The provider did not return a signal ID.");
      const published = await signalProvider("/publish-signals/" + encodeURIComponent(signalId), "GET");
      const message = published.data?.message;
      const channelId = published.data?.chat_id;
      if (message && channelId) await sendMessage(token, channelId, message);
      await saveConversation(chatId, userId, "choose_action", {});
      return sendMessage(token, chatId, "Signal " + signalId + " was submitted for publication.", menuKeyboard());
    } catch (error) {
      await saveConversation(chatId, userId, "choose_action", {});
      return sendMessage(token, chatId, "Signal could not be published: " + error.message, menuKeyboard());
    }
  }
  if (state === "update_ref") {
    if (!value || value.length > 100) return sendMessage(token, chatId, "Enter a valid signal reference ID.");
    try {
      const result = await signalProvider("/signal", "GET", { ref: value });
      const signal = result.data?.signal;
      if (!signal) return sendMessage(token, chatId, "No signal was found with that reference. Enter another reference ID.");
      data.ref = value;
      await saveConversation(chatId, userId, "update_result", data);
      return sendMessage(token, chatId, "Signal found:\n" + (typeof signal === "string" ? signal : JSON.stringify(signal, null, 2)).slice(0, 2500) + "\n\nEnter the result for this signal.");
    } catch (error) {
      await saveConversation(chatId, userId, "choose_action", {});
      return sendMessage(token, chatId, error.message, menuKeyboard());
    }
  }
  if (state === "update_result") {
    if (!value || value.length > 250) return sendMessage(token, chatId, "Enter a result between 1 and 250 characters.");
    data.result = value;
    await saveConversation(chatId, userId, "confirm_result", data);
    return sendMessage(token, chatId, "Post this result for signal " + data.ref + "?\n" + value, yesNoKeyboard());
  }
  if (state === "confirm_result") {
    if (["no", "false"].includes(lower)) {
      await saveConversation(chatId, userId, "choose_action", {});
      return sendMessage(token, chatId, "Result update cancelled.", menuKeyboard());
    }
    if (!["yes", "true"].includes(lower)) return sendMessage(token, chatId, "Choose Yes or No.", yesNoKeyboard());
    try {
      const result = await signalProvider("/update-result", "POST", { ref: data.ref, result: data.result });
      const message = result.data?.message;
      const channelId = result.data?.chat_id;
      if (message && channelId) await sendMessage(token, channelId, message);
      await saveConversation(chatId, userId, "choose_action", {});
      return sendMessage(token, chatId, "Signal result updated successfully.", menuKeyboard());
    } catch (error) {
      await saveConversation(chatId, userId, "choose_action", {});
      return sendMessage(token, chatId, "Result could not be updated: " + error.message, menuKeyboard());
    }
  }

  await saveConversation(chatId, userId, "choose_action", {});
  return sendMessage(token, chatId, "Conversation restarted. Choose an action.", menuKeyboard());
}

export async function telegramWebhook(req, res) {
  if (req.method === "GET") return res.status(200).send("Telegram signal bot endpoint is ready.");
  let claimedUpdateId = null;
  const webhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!webhookSecret || !sameSecret(req.headers["x-telegram-bot-api-secret-token"], webhookSecret)) {
    return res.status(403).send("Forbidden");
  }
  try {
    const update = req.body || {};
    const updateId = String(update.update_id || "");
    if (!/^\d+$/.test(updateId)) return res.sendStatus(200);
    const [claim] = await getPool().query(
      "INSERT IGNORE INTO telegram_bot_updates (update_id, received_at) VALUES (?, NOW())",
      [updateId]
    );
    if (!claim.affectedRows) return res.sendStatus(200);
    claimedUpdateId = updateId;
    const callback = update.callback_query;
    const message = update.message || update.edited_message;
    const chat = callback?.message?.chat || message?.chat;
    const chatId = chat?.id;
    const telegramUserId = callback?.from?.id || message?.from?.id;
    if (!chatId || !telegramUserId) return res.sendStatus(200);
    // Keep conversations private so two operators cannot overwrite each other's state in a group chat.
    if (chat.type && chat.type !== "private") return res.sendStatus(200);

    const allowed = allowedTelegramUsers();
    if (!allowed.has(String(telegramUserId))) return res.sendStatus(200);

    const [[settings]] = await getPool().query("SELECT telegram_bot_api FROM settings_conts WHERE id = 1 LIMIT 1");
    const token = String(settings?.telegram_bot_api || "").trim();
    if (!token) return res.sendStatus(200);

    if (callback?.id) {
      await telegramApi(token, "answerCallbackQuery", { callback_query_id: callback.id });
    }
    const text = callback?.data || message?.text || "";
    const conversation = await loadConversation(chatId);
    await handleConversation(token, chatId, telegramUserId, text, conversation.state, conversation.data);
    return res.sendStatus(200);
  } catch (error) {
    console.error("Telegram webhook error:", error.message);
    if (claimedUpdateId) {
      try {
        await getPool().query("DELETE FROM telegram_bot_updates WHERE update_id = ?", [claimedUpdateId]);
      } catch (cleanupError) {
        console.error("Telegram webhook retry cleanup failed:", cleanupError.message);
      }
    }
    return res.sendStatus(500);
  }
}
