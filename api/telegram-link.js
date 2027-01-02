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
    const verify = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" + "AIzaSyCxRL8wqnoru4YgVjDRBzdahvR8octnKfg", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idToken: token })
    });
    const verified = await verify.json(), user = verified.users && verified.users[0];
    if (!verify.ok || !user || !user.localId) return res.status(401).json({ error: "جلسة الدخول غير صالحة." });
    const profileResponse = await fetch("https://firestore.googleapis.com/v1/projects/corporate412-46912/databases/(default)/documents/users/" + encodeURIComponent(user.localId), { headers: { Authorization: "Bearer " + token } });
    if (!profileResponse.ok) return res.status(403).json({ error: "تعذر التحقق من حسابك في خُطوة." });
    const profile = await profileResponse.json(), role = profile.fields && profile.fields.role && profile.fields.role.stringValue;
    if (!["admin", "manager", "staff"].includes(role)) return res.status(403).json({ error: "حسابك غير مفعل لربط تيليجرام." });
    const code = String(req.body && req.body.code || "").trim();
    if (!/^\d{6}$/.test(code)) return res.status(400).json({ error: "كود الربط غير صحيح. أنشئ كودًا جديدًا من خُطوة." });
    const botToken = process.env.TELEGRAM_BOT_TOKEN;
    if (!botToken) return res.status(503).json({ error: "لم يتم إعداد TELEGRAM_BOT_TOKEN في إعدادات Vercel." });
    const updatesResponse = await fetch("https://api.telegram.org/bot" + botToken + "/getUpdates?limit=100&allowed_updates=%5B%22message%22%5D");
    const updates = await updatesResponse.json();
    if (!updatesResponse.ok || !updates.ok) {
      const description = String(updates.description || "");
      if (description.toLowerCase().includes("webhook")) return res.status(409).json({ error: "البوت مربوط بـ Webhook. لازم نلغي الربط أو نستخدم Webhook بدل getUpdates." });
      return res.status(502).json({ error: "تعذر قراءة رسائل البوت: " + description });
    }
    const expected = new RegExp("^\\/link(?:@\\w+)?\\s+" + code + "$", "i");
    const match = (updates.result || []).find(update => expected.test(String(update.message && update.message.text || "").trim()));
    if (!match || !match.message || !match.message.chat || !match.message.chat.id) {
      return res.status(409).json({ error: "لسه مش لاقي كود الربط. ابعت للبوت الرسالة كما هي: /link " + code + " ثم اضغط تأكيد الربط." });
    }
    const chatId = String(match.message.chat.id);
    const from = match.message.from || {};
    const telegramUser = from.username ? "@" + from.username : [from.first_name, from.last_name].filter(Boolean).join(" ");
    // Confirm this update so it is not treated as a new link attempt again.
    const offset = Number(match.update_id) + 1;
    await fetch("https://api.telegram.org/bot" + botToken + "/getUpdates?offset=" + offset + "&limit=1");
    return res.status(200).json({ ok: true, chatId, telegramUser, message: "تم التحقق من حساب تيليجرام." });
  } catch (error) {
    console.error("Telegram link error", error);
    return res.status(500).json({ error: "حدث خطأ أثناء ربط تيليجرام. حاول مرة أخرى." });
  }
};
