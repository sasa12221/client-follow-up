module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const origin = req.headers.origin || "";
  const allowed = new Set(["https://localhost","http://localhost","capacitor://localhost","https://client-follow-up-git-v9-development-sasa12221.vercel.app"]);
  if (allowed.has(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
  }
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  try {
    const authorization = String(req.headers.authorization || "").trim();
    if (!/^Bearer\s+/i.test(authorization)) return res.status(401).json({ error: "سجّل الدخول إلى خُطوة أولاً." });
    const token = authorization.replace(/^Bearer\s+/i, "").trim();
    // Decode identity claims only to locate the user's profile. Firestore then
    // validates the Firebase ID token cryptographically when it authorizes this read.
    const parts = token.split(".");
    if (parts.length !== 3) return res.status(401).json({ error: "جلسة الدخول غير صالحة. سجّل خروج وادخل مرة ثانية." });
    let claims;
    try { claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")); }
    catch (_) { return res.status(401).json({ error: "جلسة الدخول غير صالحة. سجّل خروج وادخل مرة ثانية." }); }
    const uid = String(claims.user_id || claims.sub || "");
    if (!uid || claims.aud !== "corporate412-46912" || claims.iss !== "https://securetoken.google.com/corporate412-46912" || Number(claims.exp || 0) * 1000 <= Date.now()) {
      return res.status(401).json({ error: "انتهت جلسة الدخول. سجّل خروج وادخل مرة ثانية." });
    }
    const profileResponse = await fetch("https://firestore.googleapis.com/v1/projects/corporate412-46912/databases/(default)/documents/users/" + encodeURIComponent(uid), {
      headers: { Authorization: "Bearer " + token }
    });
    if (profileResponse.status === 401) return res.status(401).json({ error: "انتهت جلسة الدخول. سجّل خروج وادخل مرة ثانية." });
    if (!profileResponse.ok) return res.status(403).json({ error: "تعذر التحقق من صلاحيات حسابك في خُطوة." });
    const profile = await profileResponse.json(), role = profile.fields && profile.fields.role && profile.fields.role.stringValue;
    if (!["admin", "manager", "staff"].includes(role)) return res.status(403).json({ error: "حسابك غير مفعل لربط تيليجرام." });
    const payload = req.body && typeof req.body === "object" ? req.body : {};
    const code = String(payload.code || "").trim();
    const createdAt = Number(payload.createdAt || 0);
    if (!/^\\d{8}$/.test(code)) return res.status(400).json({ error: "طلب الربط غير صالح. ابدأ الربط من خُطوة مرة أخرى." });
    if (!Number.isFinite(createdAt) || !createdAt || Date.now() - createdAt > 10 * 60 * 1000 || createdAt > Date.now() + 60 * 1000) {
      return res.status(400).json({ error: "انتهت صلاحية رابط الربط. ابدأ محاولة جديدة من خُطوة." });
    }
    const botToken = process.env.TELEGRAM_BOT_TOKEN;
    if (!botToken) return res.status(503).json({ error: "لم يتم إعداد TELEGRAM_BOT_TOKEN في إعدادات Vercel." });
    const updatesResponse = await fetch("https://api.telegram.org/bot" + botToken + "/getUpdates?limit=100&allowed_updates=%5B%22message%22%5D");
    const updates = await updatesResponse.json();
    if (!updatesResponse.ok || !updates.ok) {
      const description = String(updates.description || "");
      if (description.toLowerCase().includes("webhook")) return res.status(409).json({ error: "البوت مربوط بـ Webhook. لازم نلغي الربط أو نستخدم Webhook بدل getUpdates." });
      return res.status(502).json({ error: "تعذر قراءة رسائل البوت: " + description });
    }
    // Accept the one-tap Telegram deep-link command (/start link_CODE).
    // Keep the older /link CODE command working for users already mid-way through setup.
    const startExpected = new RegExp("^/start(?:@\\w+)?\\s+link_" + code + "$", "i");
    const legacyExpected = new RegExp("^/link(?:@\\w+)?\\s+" + code + "$", "i");
    const match = (updates.result || []).find(update => {
      const message = update.message;
      if (!message || !message.chat || message.chat.type !== "private") return false;
      const messageText = String(message.text || "").trim();
      return startExpected.test(messageText) || legacyExpected.test(messageText);
    });
    if (!match || !match.message || !match.message.chat || !match.message.chat.id) {
      return res.status(409).json({ error: "لسه مش لاقي رسالة بدء الربط. افتح رابط تيليجرام من خُطوة واضغط Start، ثم ارجع واضغط تأكيد الربط." });
    }
    const chatId = String(match.message.chat.id);
    const from = match.message.from || {};
    const telegramUser = from.username ? "@" + from.username : [from.first_name, from.last_name].filter(Boolean).join(" ");
    // Confirm this update so it is not treated as a new link attempt again.
    // Keep other employees' pending link codes available for their own verification.
    return res.status(200).json({ ok: true, chatId, telegramUser, message: "تم التحقق من حساب تيليجرام." });
  } catch (error) {
    console.error("Telegram link error", error);
    return res.status(500).json({ error: "حدث خطأ أثناء ربط تيليجرام. حاول مرة أخرى." });
  }
};
