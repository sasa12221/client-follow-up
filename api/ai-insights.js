const FIREBASE_API_KEY = "AIzaSyCxRLw8qnoru4YgVjDRBzdahvR8octnKfg";
module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  // Capacitor Android WebView sends cross-origin requests from its local app origin.
  const origin = req.headers.origin || "";
  const allowedOrigins = new Set([
    "https://localhost",
    "http://localhost",
    "capacitor://localhost",
    "https://client-follow-up-git-v9-development-sasa12221.vercel.app"
  ]);
  if (allowedOrigins.has(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
    res.setHeader("Access-Control-Max-Age", "86400");
  }
  if (req.method === "OPTIONS") return res.status(204).end();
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
    // Gemini 2.0 Flash was retired by Google on June 1, 2026.
    // Use a currently supported, cost-efficient model; this can be changed in Vercel via GEMINI_MODEL.
    const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
    const endpoint = "https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) + ":generateContent";
    const requestBody = JSON.stringify({
      contents:[{role:"user",parts:[{text:prompt}]}],
      generationConfig:{responseMimeType:"application/json",temperature:0.35,maxOutputTokens:1400}
    });
    const retryableStatuses = new Set([408, 425, 429, 500, 502, 503, 504]);
    const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
    let gemini = null, result = null, requestError = null, attempts = 0;

    // Google recommends bounded exponential backoff for transient 429/5xx responses.
    // Two retries (three attempts total) avoid failing immediately without keeping the user waiting indefinitely.
    for (let attempt = 0; attempt < 3; attempt++) {
      attempts = attempt + 1;
      try {
        gemini = await fetch(endpoint, {
          method:"POST",
          headers:{"Content-Type":"application/json","x-goog-api-key":apiKey},
          body:requestBody
        });
        requestError = null;
      } catch (networkError) {
        requestError = networkError;
        if (attempt >= 2) break;
        await sleep(Math.min(2500, 800 * (2 ** attempt) + Math.floor(Math.random() * 250)));
        continue;
      }

      if (gemini.ok) {
        try { result = await gemini.json(); }
        catch (_) { return res.status(502).json({ error:"خدمة Gemini أعادت استجابة غير مفهومة.", code:"AI_INVALID_RESPONSE", retryable:false }); }
        break;
      }

      let errorBody = {};
      try { errorBody = await gemini.clone().json(); } catch (_) {}
      result = errorBody;
      if (!retryableStatuses.has(gemini.status) || attempt >= 2) break;

      const retryAfter = Number(gemini.headers.get("retry-after"));
      const waitMs = Number.isFinite(retryAfter) && retryAfter > 0
        ? Math.min(4000, retryAfter * 1000)
        : Math.min(2500, 800 * (2 ** attempt) + Math.floor(Math.random() * 250));
      await sleep(waitMs);
    }

    if (requestError) {
      console.error("Gemini network error", { model, attempts, message:String(requestError.message || requestError).slice(0,300) });
      return res.status(503).json({
        error:"تعذر الوصول لخدمة الذكاء الاصطناعي حاليًا. راجع اتصال الإنترنت وحاول مرة أخرى.",
        code:"AI_TEMPORARILY_UNAVAILABLE", retryable:true, attempts
      });
    }

    if (!gemini) return res.status(503).json({ error:"خدمة الذكاء الاصطناعي غير متاحة مؤقتًا. حاول مرة أخرى بعد قليل.", code:"AI_TEMPORARILY_UNAVAILABLE", retryable:true, attempts });

    if (!gemini.ok) {
      const upstreamMessage = result && result.error && result.error.message ? String(result.error.message).slice(0,500) : "لم توضح Google سبب الرفض.";
      const upstreamStatus = result && result.error && result.error.status ? String(result.error.status).slice(0,80) : "";
      const requestId = gemini.headers.get("x-goog-request-id") || gemini.headers.get("x-request-id") || null;
      console.error("Gemini upstream error", { httpStatus:gemini.status, status:upstreamStatus, message:upstreamMessage, model, attempts, requestId });
      if (retryableStatuses.has(gemini.status)) {
        return res.status(503).json({
          error:"خدمة التحليل مشغولة حاليًا بسبب ضغط مؤقت على Gemini. حاول مرة أخرى بعد دقيقة.",
          code:"AI_TEMPORARILY_UNAVAILABLE", retryable:true, attempts, requestId
        });
      }
      return res.status(502).json({
        error:"تعذر إكمال التحليل من Gemini (HTTP " + gemini.status + ").",
        code:"AI_PROVIDER_ERROR", retryable:false, attempts, requestId
      });
    }
    const raw = result.candidates && result.candidates[0] && result.candidates[0].content && result.candidates[0].content.parts && result.candidates[0].content.parts[0] && result.candidates[0].content.parts[0].text;
    if (!raw) return res.status(502).json({ error: "لم يصل رد صالح من Gemini." });
    let parsed; try { parsed = JSON.parse(raw); } catch (_) { return res.status(502).json({ error: "صيغة رد الذكاء الاصطناعي غير صالحة." }); }
    return res.status(200).json({ summary:String(parsed.summary||"").slice(0,1500), actions:Array.isArray(parsed.actions)?parsed.actions.slice(0,6).map(x=>String(x).slice(0,500)):[], dailyPlan:String(parsed.dailyPlan||"").slice(0,1000), weeklyPlan:String(parsed.weeklyPlan||"").slice(0,1500), caveats:String(parsed.caveats||"").slice(0,700) });
  } catch (e) { console.error("AI insights error", e); return res.status(500).json({ error: "حدث خطأ داخلي أثناء إعداد التحليل." }); }
};