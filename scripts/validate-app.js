const fs = require("node:fs");
const vm = require("node:vm");

const read = (file) => fs.readFileSync(file, "utf8");
const fail = (message) => { console.error("VALIDATION FAILED: " + message); process.exitCode = 1; };

for (const file of ["capacitor.config.json", "manifest.webmanifest", "package.json"]) {
  try { JSON.parse(read(file)); }
  catch (error) { fail(file + " is invalid JSON: " + error.message); }
}

const html = read("index.html");
const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
if (!scripts.length) fail("No inline JavaScript blocks found in index.html");
scripts.forEach((match, index) => {
  const code = match[1].trim();
  if (!code) return;
  try { new vm.Script(code, { filename: "index.html:inline-script-" + (index + 1) }); }
  catch (error) { fail("JavaScript syntax error in inline script " + (index + 1) + ": " + error.message); }
});

for (const [label, pattern] of [
  ["Arabic app title", /<title>خُطوة/],
  ["employee target editor", /function editEmployeeTargets\(id\)/],
  ["visible target save action", /target-save-primary/],
  ["monthly report view", /function reportsView\(\)/],
  ["monthly cheque target adjustment", /annualTarget=k==='c'/],
  ["employee aggregate cheque return handling", /aggregateReturn===true&&x\.status==='bnc'/]
]) if (!pattern.test(html)) fail("Missing required feature/check: " + label);

for (const file of ["api/ai-insights.js", "api/telegram-notify.js", "api/telegram-link.js", "api/telegram-test.js", "api/telegram-task-reminders.js"]) {
  try { new vm.Script(read(file), { filename: file }); }
  catch (error) { fail("API JavaScript syntax error in " + file + ": " + error.message); }
}

for (const [label, pattern] of [
  ["Telegram assignee auto-selection", /checkbox\.checked=person\.uid===primary\.value/],
  ["Telegram failed-recipient retry", /function retryTaskTelegram\(task\)/],
  ["Telegram partial delivery tracking", /telegramCreatedSentTo/],
  ["hourly inactive-task reminders", /telegramReminderLastSentAt/],
  ["reminder cron authorization", /CRON_SECRET/],
  ["reminder task inactivity window", /HOUR_MS/]
]) if (!pattern.test(html) && !pattern.test(read("api/telegram-notify.js")) && !pattern.test(read("api/telegram-task-reminders.js"))) fail("Missing required task notification check: " + label);

const remindersWorkflow = read(".github/workflows/telegram-task-reminders.yml");
if (!/cron:\s*"0 \* \* \* \*"/.test(remindersWorkflow)) fail("Hourly Telegram reminder workflow is not scheduled.");

const cap = JSON.parse(read("capacitor.config.json"));
const web = JSON.parse(read("manifest.webmanifest"));
if (cap.appName !== "خُطوة") fail("Capacitor appName is not خُطوة");
if (web.short_name !== "خُطوة") fail("PWA short_name is not خُطوة");

if (process.exitCode) process.exit(process.exitCode);
console.log("Source validation passed: JSON, inline JS syntax, API syntax, branding and critical target/report features.");
