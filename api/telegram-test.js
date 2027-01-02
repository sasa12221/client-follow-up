const FIREBASE_API_KEY = "AIzaSyCxRLw8qnoru4YgVjDRBzdahvR8octnKfg";
module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const origin = req.headers.origin || "";
  const allowed = new Set(["https://localhost","http://localhost","capacitor://localhost","https://client-follow-up-git-main-sasa12221.vercel.app","https://client-follow-up-git-main-sasa12221.vercel.app"]);
  if (allowed.has(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
  }
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({error:"Method not allowed"});
  try {
    const authorization = String(req.headers.authorization || "").trim();
    if (authorization.slice(0, 7).toLowerCase() !== "bearer ") return res.status(401).json({error:"سجّل الدخول إلى خُطوة أولاً."});
    const token = authorization.slice(7).trim();
    if (!token) return res.status(401).json({error:"سجّل الدخول إلى خُطوة أولاً."});
    const verify = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" + FIREBASE_API_KEY, {
      method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({idToken:token})
    });
    const verified = await verify.json(), user = verified.users && verified.users[0];
    if (!verify.ok || !user || !user.localId) return res.status(401).json({error:"جلسة الدخول غير صالحة."});
    const profileResponse = await fetch("https://firestore.googleapis.com/v1/projects/corporate412-46912/databases/(default)/documents/users/" + encodeURIComponent(user.localId), {headers:{Authorization:"Bearer "+token}});
    if (!profileResponse.ok) return res.status(403).json({error:"تعذر التحقق من حسابك في خُطوة."});
    const profile = await profileResponse.json();
    const role = profile.fields && profile.fields.role && profile.fields.role.stringValue;
    if (!["admin","manager","staff"].includes(role)) return res.status(403).json({error:"حسابك غير مفعل لإرسال إشعارات تيليجرام."});
    const botToken = process.env.TELEGRAM_BOT_TOKEN;
    if (!botToken) return res.status(503).json({error:"لم يتم العثور على TELEGRAM_BOT_TOKEN في إعدادات Vercel."});
    const updatesResponse = await fetch("https://api.telegram.org/bot"+botToken+"/getUpdates?limit=100&allowed_updates=%5B%22message%22%5D");
    const updates = await updatesResponse.json();
    if (!updatesResponse.ok || !updates.ok) {
      const description = String(updates.description || "تعذر قراءة رسائل البوت.");
      if (description.toLowerCase().includes("webhook")) return res.status(409).json({error:"البوت مربوط بـ Webhook آخر. نحتاج إلغاء الربط قبل اختبار الاستقبال."});
      return res.status(502).json({error:"Telegram: "+description});
    }
    const starts = (updates.result || []).filter(u => { const command = String(u.message && u.message.text || "").trim().split(" ")[0].split("@")[0]; return command === "/start"; });
    if (!starts.length) return res.status(409).json({error:"مش لاقي رسالة /start لسه. افتح @KhotwaTasksBot واضغط Start ثم جرّب تاني."});
    const latest = starts[starts.length-1].message;
    const chatId = latest.chat && latest.chat.id;
    if (!chatId) return res.status(502).json({error:"Telegram لم يرجع معرّف المحادثة."});
    const displayName = [latest.from && latest.from.first_name, latest.from && latest.from.last_name].filter(Boolean).join(" ") || "صديقي";
    const payload = req.body && typeof req.body === "object" ? req.body : {};
    const task = payload.task && typeof payload.task === "object" ? payload.task : null;
    const esc = value => String(value || "").slice(0, 700).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const priorityLabel = value => ({urgent:"🔴 عاجلة",high:"🟠 عالية",medium:"🟡 متوسطة",low:"🟢 منخفضة"}[String(value || "").toLowerCase()] || esc(value || "عادية"));
    const message = task
      ? "🟣 <b>خُطوة | مهمة جديدة</b>\n<i>━━━━━━━━━━━━━━━━━━</i>\n\n"+"<b>📋 "+esc(task.title || "مهمة بدون عنوان")+"</b>\n\n"+"<b>📝 التفاصيل</b>\n"+esc(task.details || "لا توجد تفاصيل مضافة")+"\n\n"+"<i>بيانات التكليف</i>\n"+"🎯 <b>الأولوية:</b> "+priorityLabel(task.priority)+"\n"+"👤 <b>المسؤول:</b> "+esc(task.primaryAssignee || "غير محدد")+"\n"+"⏰ <b>موعد التسليم:</b> "+esc(task.dueAt || "غير محدد")+"\n"+"🏢 <b>العميل:</b> "+esc(task.customerName || "غير مرتبط")+"\n\n"+"<i>يرجى متابعة المهمة من نظام خُطوة.</i>"
      : "✨ <b>خُطوة | الاتصال أصبح جاهزًا</b>\n\nأهلاً "+esc(displayName)+"، تم ربط حسابك بنجاح.\nستصلك هنا تنبيهات المهام والتكليفات.";
    const sent = await fetch("https://api.telegram.org/bot"+botToken+"/sendMessage", {
      method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({chat_id:chatId,text:message,parse_mode:"HTML",disable_web_page_preview:true,reply_markup:{inline_keyboard:[[{text:"فتح نظام خُطوة",url:"https://client-follow-up-git-main-sasa12221.vercel.app"}]]}})
    });
    const sentResult = await sent.json();
    if (!sent.ok || !sentResult.ok) return res.status(502).json({error:"تعذر إرسال رسالة الاختبار: "+String(sentResult.description || "خطأ من Telegram")});
    return res.status(200).json({ok:true,message:"تم إرسال رسالة اختبار إلى @KhotwaTasksBot.",telegramName:displayName});
  } catch (e) {
    console.error("Telegram test error", e);
    return res.status(500).json({error:"حدث خطأ أثناء اختبار اتصال تيليجرام."});
  }
};