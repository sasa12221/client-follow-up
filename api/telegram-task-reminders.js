const { initializeApp, cert, getApps } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");

const PROJECT_ID = "corporate412-46912";
const HOUR_MS = 60 * 60 * 1000;
const APP_URL = "https://client-follow-up-git-main-sasa12221.vercel.app";

const esc = value => String(value == null || value === "" ? "—" : value)
  .slice(0, 700)
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;");

const statusLabel = value => ({
  new: "جديدة",
  accepted: "تم الاستلام",
  progress: "قيد التنفيذ",
  blocked: "بانتظار إجراء"
}[String(value || "")] || "مفتوحة");

const priorityLabel = value => ({
  urgent: "🔴 عاجلة",
  high: "🟠 عالية",
  normal: "🟡 عادية",
  low: "🟢 منخفضة"
}[String(value || "").toLowerCase()] || "🟡 عادية");

const toMillis = value => {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (value && typeof value.toMillis === "function") return value.toMillis();
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
};

const formatDate = value => {
  const millis = toMillis(value);
  if (!millis) return "غير محدد";
  try {
    return new Intl.DateTimeFormat("ar-EG", {
      timeZone: "Africa/Cairo",
      dateStyle: "medium",
      timeStyle: "short"
    }).format(new Date(millis));
  } catch (_) {
    return new Date(millis).toISOString();
  }
};

function getAdminDb() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON is not configured in Vercel Production.");

  let serviceAccount;
  try {
    serviceAccount = JSON.parse(raw);
  } catch (_) {
    throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON.");
  }
  if (!serviceAccount.project_id || serviceAccount.project_id !== PROJECT_ID ||
      !serviceAccount.client_email || !serviceAccount.private_key) {
    throw new Error("The Firebase service account does not match the configured project or is incomplete.");
  }

  const app = getApps().length
    ? getApps()[0]
    : initializeApp({
        credential: cert(serviceAccount),
        projectId: PROJECT_ID
      });
  return getFirestore(app);
}

const buildReminderMessage = task => {
  const lastActivity = task.updatedAt || task.createdAt;
  return [
    "⏰ <b>خُطوة | تذكير بمهمة متوقفة</b>",
    "━━━━━━━━━━━━━━━━━━",
    "",
    "لم يتم تسجيل أي تعديل أو تحديث أو إتمام للمهمة خلال آخر ساعة.",
    "",
    "📌 <b>المهمة:</b> " + esc(task.title),
    "👤 <b>الموظف المسؤول:</b> " + esc(task.primaryAssigneeName || "الموظف المسؤول"),
    "📍 <b>الحالة:</b> " + statusLabel(task.status),
    "🎯 <b>الأولوية:</b> " + priorityLabel(task.priority),
    "📅 <b>موعد التسليم:</b> " + esc(task.dueAt || "غير محدد"),
    "🕒 <b>آخر تحديث:</b> " + formatDate(lastActivity),
    "",
    "من فضلك حدّث حالة المهمة أو سجّل الإجراء الذي تم.",
    "لا ترسل هذه الرسالة بعد إتمام المهمة أو تحديثها.",
    "",
    '<a href="' + APP_URL + '">فتح نظام خُطوة</a>'
  ].join("\n");
};

async function sendTelegram(botToken, chatId, message) {
  const response = await fetch("https://api.telegram.org/bot" + botToken + "/sendMessage", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: AbortSignal.timeout(10000),
    body: JSON.stringify({
      chat_id: chatId,
      text: message,
      parse_mode: "HTML",
      disable_web_page_preview: true
    })
  });

  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.ok) {
    const error = new Error(String(result.description || "Telegram sendMessage failed.").slice(0, 300));
    error.telegramStatus = response.status;
    throw error;
  }
  return result;
}

function buildRecipients(task, contactsByUid) {
  const recipients = new Map();
  const add = (uid, chatId, name) => {
    if (!chatId) return;
    const id = String(chatId);
    if (!recipients.has(id)) recipients.set(id, { chatId: id, uid: String(uid || ""), name: String(name || "مستلم") });
  };

  // Preserve everyone explicitly selected on the task.
  for (const recipient of Array.isArray(task.telegramRecipients) ? task.telegramRecipients : []) {
    if (!recipient) continue;
    const contact = contactsByUid.get(String(recipient.uid || ""));
    add(
      recipient.uid,
      recipient.chatId || (contact && contact.chatId),
      recipient.name || (contact && contact.name) || recipient.telegramUser || (contact && contact.telegramUser)
    );
  }

  // Always include the task assignee and creator when they have linked Telegram accounts.
  for (const uid of [task.primaryAssignee, task.createdBy]) {
    if (!uid) continue;
    const contact = contactsByUid.get(String(uid));
    if (contact && contact.chatId) add(uid, contact.chatId, contact.name || contact.telegramUser || uid);
  }
  return [...recipients.values()];
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "GET" && req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed." });
  }

  const expectedSecret = process.env.CRON_SECRET;
  const authorization = String(req.headers.authorization || "");
  if (!expectedSecret) {
    return res.status(503).json({ error: "CRON_SECRET is not configured in Vercel Production." });
  }
  if (authorization !== "Bearer " + expectedSecret) {
    return res.status(401).json({ error: "Unauthorized." });
  }

  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  if (!botToken) {
    return res.status(503).json({ error: "TELEGRAM_BOT_TOKEN is not configured in Vercel Production." });
  }

  try {
    const db = getAdminDb();
    const now = Date.now();
    const taskSnapshot = await db.collection("tasks")
      .where("status", "in", ["new", "accepted", "progress", "blocked"])
      .limit(500)
      .get();

    const contactsSnapshot = await db.collection("telegramContacts").get();
    const contactsByUid = new Map();
    contactsSnapshot.forEach(doc => {
      const contact = doc.data() || {};
      if (contact.chatId) contactsByUid.set(doc.id, {
        chatId: String(contact.chatId),
        name: String(contact.name || ""),
        telegramUser: String(contact.telegramUser || ""),
        role: String(contact.role || "")
      });
    });

    const stats = {
      checked: taskSnapshot.size,
      stale: 0,
      remindersSent: 0,
      recipientsSent: 0,
      recipientsFailed: 0,
      skippedNoRecipients: 0
    };
    const errors = [];

    for (const doc of taskSnapshot.docs) {
      const task = doc.data() || {};
      const lastActivityAt = toMillis(task.updatedAt) || toMillis(task.createdAt);
      if (!lastActivityAt || now - lastActivityAt < HOUR_MS) continue;

      const lastReminderAt = toMillis(task.telegramReminderLastSentAt);
      if (lastReminderAt && now - lastReminderAt < HOUR_MS) continue;

      stats.stale++;
      const recipients = buildRecipients(task, contactsByUid);
      if (!recipients.length) {
        stats.skippedNoRecipients++;
        continue;
      }

      const nextCycleDueAt = Math.max(lastActivityAt + HOUR_MS, lastReminderAt + HOUR_MS);
      const storedCycleDueAt = toMillis(task.telegramReminderCycleDueAt);
      const sentThisCycle = new Set(
        storedCycleDueAt === nextCycleDueAt && Array.isArray(task.telegramReminderCycleSentTo)
          ? task.telegramReminderCycleSentTo.map(String)
          : []
      );

      const pending = recipients.filter(recipient => !sentThisCycle.has(recipient.chatId));
      if (!pending.length) {
        // A previous invocation sent all messages but may have stopped before saving the cycle marker.
        await doc.ref.update({ telegramReminderLastSentAt: now });
        continue;
      }

      const message = buildReminderMessage(task);
      const results = await Promise.allSettled(
        pending.map(recipient => sendTelegram(botToken, recipient.chatId, message))
      );

      const successful = pending.filter((_, index) => results[index].status === "fulfilled");
      const failed = pending.filter((_, index) => results[index].status === "rejected");
      const successfulIds = [...new Set([
        ...sentThisCycle,
        ...successful.map(recipient => recipient.chatId)
      ])];

      const update = {
        telegramReminderCycleDueAt: nextCycleDueAt,
        telegramReminderCycleSentTo: successfulIds,
        telegramReminderLastAttemptAt: now
      };
      if (successfulIds.length >= recipients.length) {
        update.telegramReminderLastSentAt = now;
        stats.remindersSent++;
      }
      await doc.ref.update(update);

      stats.recipientsSent += successful.length;
      stats.recipientsFailed += failed.length;
      for (const recipient of failed.slice(0, 3)) {
        const index = pending.findIndex(item => item.chatId === recipient.chatId);
        const reason = index >= 0 && results[index].status === "rejected"
          ? String(results[index].reason && results[index].reason.message || "فشل الإرسال")
          : "فشل الإرسال";
        errors.push({ taskId: doc.id, recipient: recipient.name, reason });
      }
    }

    console.info("Khotwa hourly task reminder run", stats);
    return res.status(200).json({
      ok: true,
      message: "تم فحص المهام المفتوحة وإرسال التذكيرات المستحقة.",
      stats,
      errors: errors.slice(0, 20)
    });
  } catch (error) {
    console.error("Khotwa hourly task reminder failed", error);
    return res.status(500).json({
      error: "تعذر تنفيذ تذكيرات المهام.",
      detail: String(error && error.message || error).slice(0, 500)
    });
  }
};
