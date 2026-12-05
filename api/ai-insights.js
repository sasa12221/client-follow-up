const FIREBASE_API_KEY = "AIzaSyCxRLw8qnoru4YgVjDRBzdahvR8octnKfg";
module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  try {
    const match = String(req.headers.authorization || "").match(/^Bearer\s+(.+)$/i);
    if (!match) return res.status(401).json({ error: "يلزم تسجيل الدخول أولاً." });
    const token = match[1];
    const verify = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" + FIREBASE_API_KEY, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idToken: token })
    });
    const verified = await verify.json(), user = verified.users && verified.users[0];
    if (!verify.ok || !user || !user.localId) return res.status(401).json({ error: "جلسة الدخول غير صالحة." });
    const profileResponse = await fetch("https://firestore.googleapis.com/v1/projects/corporate412-46912/databases/(default)/documents/users/" + encodeURIComponent(user.localId), { headers: { Authorization: "Bearer " + token } });
    if (!profileResponse.ok) return res.status(403).json({ error: "تعذر التحقق من صلاحية المستخدم." });
    const profile = await profileResponse.json(), role = profile.fields && profile.fields.role && profile.fields.role.stringValue;
    if (!["admin", "manager", "staff"].includes(role)) return res.status(403).json({ error: "ليس لديك صلاحية استخدام مستشار الأداء." });
    const b = req.body || {};
    if (!Array.isArray(b.products) || b.products.length > 12) return res.status(400).json({ error: "بيانات مؤشرات الأداء غير صالحة." });
    const num = v => Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : 0;
    const metrics = { year: Math.round(num(b.year)), products: b.products.map(p => ({ product: String(p.name || "").slice(0,60), achieved:num(p.actual), target:num(p.target), unit:String(p.unit || "").slice(0,12), achievementPercent:p.achievementPercent == null ? null : num(p.achievementPercent), gap:num(p.gap) })), customers:Math.round(num(b.customers)), openFollowups:Math.round(num(b.openFollowups)), overdueFollowups:Math.round(num(b.overdueFollowups)), completedFollowups:Math.round(num(b.completedFollowups)), chequesDueSoon:Math.round(num(b.chequesDueSoon)) };
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) return res.status(503).json({ error: "لم يتم إعداد GEMINI_API_KEY في إعدادات Vercel بعد." });
    const prompt = "أنت مستشار أداء لموظف خدمة عملاء في بنك بمصر. حلل المؤشرات التالية فقط، ولا تخترع عملاء أو فرصًا أو أرقامًا. أعط توصيات قابلة للتنفيذ وبالعربية المصرية المهنية. فرّق بين فجوة القيمة وعدد الحسابات حسب الوحدة. اقترح أولويات مبنية على البيانات، واذكر إذا كانت البيانات غير كافية. أعد JSON فقط بالمفاتيح: summary (string), actions (array of 3-6 strings), dailyPlan (string), weeklyPlan (string), caveats (string). المؤشرات: " + JSON.stringify(metrics);
    const gemini = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=" + encodeURIComponent(apiKey), { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({contents:[{parts:[{text:prompt}]}],generationConfig:{responseMimeType:"application/json",temperature:0.35}}) });
    const result = await gemini.json();
    if (!gemini.ok) return res.status(502).json({ error: "تعذر الاتصال بخدمة Gemini. راجع المفتاح وإعدادات الخدمة." });
    const raw = result.candidates && result.candidates[0] && result.candidates[0].content && result.candidates[0].content.parts && result.candidates[0].content.parts[0] && result.candidates[0].content.parts[0].text;
    if (!raw) return res.status(502).json({ error: "لم يصل رد صالح من Gemini." });
    let parsed; try { parsed = JSON.parse(raw); } catch (_) { return res.status(502).json({ error: "صيغة رد الذكاء الاصطناعي غير صالحة." }); }
    return res.status(200).json({ summary:String(parsed.summary||"").slice(0,1500), actions:Array.isArray(parsed.actions)?parsed.actions.slice(0,6).map(x=>String(x).slice(0,500)):[], dailyPlan:String(parsed.dailyPlan||"").slice(0,1000), weeklyPlan:String(parsed.weeklyPlan||"").slice(0,1500), caveats:String(parsed.caveats||"").slice(0,700) });
  } catch (e) { console.error("AI insights error", e); return res.status(500).json({ error: "حدث خطأ داخلي أثناء إعداد التحليل." }); }
};