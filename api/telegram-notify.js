const PROJECT = "corporate412-46912";
const APP_URL = "https://client-follow-up-git-v9-development-sasa12221.vercel.app";
const DB = "https://firestore.googleapis.com/v1/projects/" + PROJECT + "/databases/(default)/documents";
const esc = value => String(value == null || value === "" ? "—" : value).slice(0, 900)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const readValue = value => {
  if (!value || typeof value !== "object") return null;
  for (const key of ["stringValue", "integerValue", "doubleValue", "booleanValue", "timestampValue"]) {
    if (value[key] !== undefined) return value[key];
  }
  if (value.mapValue) {
    const out = {};
    for (const [key, item] of Object.entries(value.mapValue.fields || {})) out[key] = readValue(item);
    return out;
  }
  if (value.arrayValue) return (value.arrayValue.values || []).map(readValue);
  return null;
};
const decodeDoc = doc => {
  const out = {};
  for (const [key, value] of Object.entries(doc && doc.fields || {})) out[key] = readValue(value);
  return out;
};
const getDoc = async (path, token) => {
  const response = await fetch(DB + "/" + path, { headers: { Authorization: "Bearer " + token } });
  if (response.status === 404) return null;
  const json = await response.json();
  if (!response.ok) throw new Error(json.error && json.error.message || "تعذر قراءة بيانات خُطوة.");
  return json;
};
const queryManagers = async token => {
  const response = await fetch(DB + ":runQuery", {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: "telegramContacts" }],
        where: { fieldFilter: {
          field: { fieldPath: "role" }, op: "IN",
          value: { arrayValue: { values: [{ stringValue: "admin" }, { stringValue: "manager" }] } }
        } }
      }
    })
  });
  const rows = await response.json();
  if (!response.ok) throw new Error(rows.error && rows.error.message || "تعذر قراءة حسابات المديرين المرتبطة.");
  return (rows || []).map(row => row.document).filter(Boolean).map(doc => decodeDoc(doc));
};
const sendMessage = async (botToken, chatId, message) => {
  const response = await fetch("https://api.telegram.org/bot" + botToken + "/sendMessage", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId, text: message, parse_mode: "HTML", disable_web_page_preview: true,
      reply_markup: { inline_keyboard: [[{ text: "فتح نظام خُطوة", url: APP_URL }]] }
    })
  });
  const result = await response.json();
  if (!response.ok || !result.ok) throw new Error(result.description || "فشل إرسال الرسالة.");
};
const priorityLabel = value => ({
  urgent: "🔴 عاجلة", high: "🟠 عالية", normal: "🟡 عادية", low: "🟢 منخفضة"
}[String(value || "").toLowerCase()] || "🟡 عادية");
const dueLabel = value => {
  if (!value) return "غير محدد";
  const raw = String(value);
  const d = new Date(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(raw) ? raw + ":00+02:00" : /^\d+$/.test(raw) ? Number(raw) : value);
  return Number.isNaN(d.getTime()) ? raw : new Intl.DateTimeFormat("ar-EG", {
    timeZone: "Africa/Cairo", dateStyle: "medium", timeStyle: "short"
  }).format(d);
};
const employeeMessage = (task, employeeName) =>
  "🟦 <b>خُطوة | تم إسناد مهمة جديدة</b>\n" +
  "━━━━━━━━━━━━━━━━━━\n\n" +
  "أهلاً <b>" + esc(employeeName) + "</b>، عندك تكليف جديد.\n\n" +
  "📌 <b>المهمة</b>\n" + esc(task.title) + "\n\n" +
  "📝 <b>التفاصيل</b>\n" + esc(task.details) + "\n\n" +
  "🎯 <b>الأولوية:</b> " + priorityLabel(task.priority) + "\n" +
  "📅 <b>موعد التسليم:</b> " + esc(dueLabel(task.dueAt)) + "\n" +
  "🏢 <b>العميل:</b> " + esc(task.customerName || "غير مرتبط") + "\n\n" +
  "يرجى متابعة التكليف وتحديث حالته من نظام خُطوة.";
const managerCreatedMessage = (task, employeeName, creatorName) =>
  "🔔 <b>خُطوة | تكليف جديد</b>\n" +
  "━━━━━━━━━━━━━━━━━━\n\n" +
  "تم إسناد مهمة جديدة إلى الموظف: <b>" + esc(employeeName) + "</b>.\n\n" +
  "📌 <b>المهمة:</b> " + esc(task.title) + "\n" +
  "📝 <b>التفاصيل:</b> " + esc(task.details) + "\n" +
  "🎯 <b>الأولوية:</b> " + priorityLabel(task.priority) + "\n" +
  "📅 <b>موعد التسليم:</b> " + esc(dueLabel(task.dueAt)) + "\n" +
  "🏢 <b>العميل:</b> " + esc(task.customerName || "غير مرتبط") + "\n" +
  "✍️ <b>بواسطة:</b> " + esc(creatorName) + "\n\n" +
  "الحالة الحالية: <b>جديدة</b>.";
const managerCompletedMessage = (task, employeeName) =>
  "✅ <b>خُطوة | تم إنجاز المهمة</b>\n" +
  "━━━━━━━━━━━━━━━━━━\n\n" +
  "أتمّ الموظف <b>" + esc(employeeName) + "</b> المهمة بنجاح.\n\n" +
  "📌 <b>المهمة:</b> " + esc(task.title) + "\n" +
  "🎯 <b>الأولوية:</b> " + priorityLabel(task.priority) + "\n" +
  "🕒 <b>وقت الإنجاز:</b> " + esc(dueLabel(task.completedAt || Date.now())) + "\n\n" +
  "تم تحديث حالة المهمة في نظام خُطوة إلى <b>مكتملة</b>.";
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
    const uid = user.localId;
    // Task access rules below authorize the requester as creator or assignee.
    // No cross-user profile read is needed here.
    const payload = req.body && typeof req.body === "object" ? req.body : {};
    const taskId = String(payload.taskId || "").trim();
    const event = String(payload.event || "").trim();
    if (!/^[\w-]{1,100}$/.test(taskId) || !["created", "completed"].includes(event)) return res.status(400).json({ error: "بيانات إشعار المهمة غير صحيحة." });
    const taskDoc = await getDoc("tasks/" + encodeURIComponent(taskId), token);
    if (!taskDoc) return res.status(404).json({ error: "المهمة غير موجودة." });
    const task = decodeDoc(taskDoc);
    const isCreator = task.createdBy === uid;
    const isAssignee = task.primaryAssignee === uid;
    if (event === "created" && (!isCreator || task.status !== "new")) {
      return res.status(403).json({ error: "لا تملك صلاحية إرسال إشعار إنشاء هذه المهمة." });
    }
    if (event === "completed" && (!isAssignee || task.status !== "done")) {
      return res.status(403).json({ error: "لا يمكن إرسال إشعار الإنجاز إلا من الموظف المسؤول بعد اكتمال المهمة." });
    }
    const marker = event === "created" ? "telegramCreatedNotifiedAt" : "telegramCompletedNotifiedAt";
    if (task[marker]) return res.status(200).json({ ok: true, alreadySent: true, message: "تم إرسال إشعار هذه المرحلة مسبقًا." });
    const botToken = process.env.TELEGRAM_BOT_TOKEN;
    if (!botToken) return res.status(503).json({ error: "لم يتم إعداد TELEGRAM_BOT_TOKEN في إعدادات Vercel." });
    const assigneeDirectoryDoc = await getDoc("teamDirectory/" + encodeURIComponent(task.primaryAssignee), token);
    const assigneeDirectory = assigneeDirectoryDoc ? decodeDoc(assigneeDirectoryDoc) : null;
    const employeeName = task.primaryAssigneeName || assigneeDirectory && assigneeDirectory.name || "الموظف المسؤول";
    const creatorDirectoryDoc = await getDoc("teamDirectory/" + encodeURIComponent(task.createdBy), token);
    const creatorDirectory = creatorDirectoryDoc ? decodeDoc(creatorDirectoryDoc) : null;
    const creatorName = task.createdByName || creatorDirectory && creatorDirectory.name || "الإدارة";
    // Recipient selection is made by the manager at task creation and saved with the task.
    // The same selected people receive both the assignment and completion notifications.
    const selectedRecipients = Array.isArray(task.telegramRecipients) ? task.telegramRecipients : [];
    const recipients = new Map();
    for (const recipient of selectedRecipients) {
      if (!recipient || !recipient.chatId) continue;
      const chatId = String(recipient.chatId);
      if (event === "created") {
        const message = String(recipient.uid || "") === String(task.primaryAssignee)
          ? employeeMessage(task, employeeName)
          : managerCreatedMessage(task, employeeName, creatorName);
        recipients.set(chatId, message);
      } else {
        recipients.set(chatId, managerCompletedMessage(task, employeeName));
      }
    }
    if (!recipients.size) {
      return res.status(200).json({
        ok: true, sent: 0, failed: 0, skipped: true,
        message: "لم يتم اختيار مستلمين لإشعارات هذه المهمة."
      });
    }
    const results = await Promise.allSettled([...recipients.entries()].map(([chatId, message]) => sendMessage(botToken, chatId, message)));
    const sent = results.filter(result => result.status === "fulfilled").length;
    const failed = results.length - sent;
    if (!sent) return res.status(502).json({ error: "لم تصل أي رسالة. تأكد أن الموظفين والمديرين بدأوا محادثة مع البوت." });
    // Save a stage marker to suppress duplicate notifications on repeated UI events.
    const patchUrl = DB + "/tasks/" + encodeURIComponent(taskId) + "?updateMask.fieldPaths=" + marker;
    const patch = await fetch(patchUrl, {
      method: "PATCH",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify({ fields: { [marker]: { integerValue: String(Date.now()) } } })
    });
    if (!patch.ok) {
      const body = await patch.json().catch(() => ({}));
      console.error("Could not save Telegram notification marker", body.error && body.error.message);
    }
    return res.status(200).json({
      ok: true, sent, failed,
      message: failed ? "وصلت بعض الإشعارات، لكن تعذر إرسال الباقي." : "تم إرسال إشعارات تيليجرام بنجاح."
    });
  } catch (error) {
    console.error("Telegram notification error", error);
    return res.status(500).json({ error: "حدث خطأ أثناء إرسال إشعارات المهمة." });
  }
};
