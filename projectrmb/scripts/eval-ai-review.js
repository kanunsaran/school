#!/usr/bin/env node
// วัดความแม่นยำของ "ตรวจด้วย AI" และ "ตรวจตามเกณฑ์" เทียบกับคะแนนที่ครูให้จริง
//
// ใช้โค้ดตรวจตัวจริงใน routes/ai_review.routes.js แต่ "ไม่บันทึกอะไรลงฐานข้อมูล" (ดักคำสั่ง INSERT ไว้)
//
// วิธีใช้ (รันในโฟลเดอร์ projectrmb):
//   node scripts/eval-ai-review.js --csv ข้อมูล.csv              # ใช้ไฟล์ CSV ที่ครูให้คะแนนไว้ (ดู scripts/eval-ai-review.template.csv)
//   node scripts/eval-ai-review.js --db                          # ดึงงานที่ครูให้คะแนนแล้วจากฐานข้อมูล (อ่านอย่างเดียว)
//   ตัวเลือก: --limit 50   --provider local|cloudflare|claude   --out ผลลัพธ์.csv   --no-rules
//
// คอลัมน์ CSV: id, title, description, criteria, max_score, answer, teacher_score  (UTF-8, แถวแรกเป็นหัวตาราง)
//   คอลัมน์เสริม (ไม่ใส่ก็ได้ — ใส่แล้วจะวัดผล 2 เรื่องที่ AI ดูให้):
//     answered_ok = ครูเห็นว่าตอบครบไหม: ครบ / ไม่ครบ (หรือ 1 / 0)
//     concern     = 1 ถ้าครูเห็นว่างานนี้น่าเป็นห่วง, 0 ถ้าไม่

const path = require('path');
const fs = require('fs');
const ROOT = path.join(__dirname, '..');
require('dotenv').config({ path: path.join(ROOT, '.env'), quiet: true });

// ---------- อ่านตัวเลือก ----------
const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true) : def; };
const csvPath = opt('csv');
const fromDb = opt('db', false);
const limit = Number(opt('limit', 0)) || 0;
const outPath = opt('out', `ai-eval-${new Date().toISOString().slice(0, 10)}.csv`);
const withRules = !args.includes('--no-rules');
if (opt('provider')) process.env.AI_PROVIDER = opt('provider');
if (!csvPath && !fromDb) {
  console.error('ต้องระบุ --csv <ไฟล์> หรือ --db  (ดูวิธีใช้ที่หัวไฟล์นี้)');
  process.exit(1);
}

// ---------- CSV ----------
function parseCsv(text) {
  const rows = []; let row = []; let cell = ''; let q = false;
  text = text.replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [head, ...body] = rows.filter((r) => r.some((x) => x.trim()));
  const keys = head.map((h) => h.trim().toLowerCase());
  return body.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? '').trim()])));
}
const okVal = (v) => (v == null || String(v).trim() === '' ? null : /^(1|true|yes|ครบ|ใช่|y)$/i.test(String(v).trim()));
const flagVal = (v) => (v == null || String(v).trim() === '' ? null : /^(1|true|yes|ใช่|y)$/i.test(String(v).trim()));
const csvCell = (v) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

// ---------- โหลดชุดข้อมูล ----------
async function loadCases() {
  if (csvPath) {
    const rows = parseCsv(fs.readFileSync(csvPath, 'utf8'));
    return rows.map((r, i) => ({
      id: r.id || String(i + 1),
      sub: { send_id: i + 1, file_path: r.answer, assignment_ass_id: 1, user_user_id: 0, group_id: null },
      assignment: { ass_id: 1, title: r.title, description: r.description, post_type: 'question', answer_format: 'long', has_score: 1, max_score: Number(r.max_score), criteria: r.criteria },
      files: [], people: [],
      teacher: Number(r.teacher_score), max: Number(r.max_score),
      teacherOk: okVal(r.answered_ok), teacherConcern: flagVal(r.concern),
    })).filter((c) => Number.isFinite(c.teacher) && c.max > 0 && String(c.sub.file_path || '').trim());
  }
  const mysql = require('mysql2/promise');
  const conn = await mysql.createConnection({ host: process.env.DB_HOST, port: Number(process.env.DB_PORT || 3306), user: process.env.DB_USER, password: process.env.DB_PASS, database: process.env.DB_NAME });
  try {
    const [subs] = await conn.query(
      `SELECT s.send_id, s.file_path, s.assignment_ass_id, s.user_user_id, s.group_id, s.score
       FROM send_ass s JOIN score_assignment sa ON sa.ass_id = s.assignment_ass_id AND sa.deleted_at IS NULL
       WHERE s.deleted_at IS NULL AND s.score IS NOT NULL AND sa.max_score > 0
       ORDER BY s.send_id DESC ${limit ? 'LIMIT ' + Number(limit) : ''}`
    );
    const cases = [];
    for (const s of subs) {
      const [[a]] = await conn.query(
        `SELECT a.ass_id, a.title, a.description, a.post_type, a.answer_format, a.has_score, sa.max_score, c.criteria
         FROM assignment a LEFT JOIN score_assignment sa ON sa.ass_id = a.ass_id AND sa.deleted_at IS NULL
         LEFT JOIN ai_review_criteria c ON c.ass_id = a.ass_id WHERE a.ass_id = ?`, [s.assignment_ass_id]);
      const [files] = await conn.query('SELECT file_url, file_name, file_type FROM send_ass_files WHERE send_id = ? ORDER BY file_id', [s.send_id]);
      const [people] = await conn.query(
        `SELECT fullname, username, email, student_code FROM users
         WHERE user_id = ? OR user_id IN (SELECT user_user_id FROM submission_group_members WHERE group_id = ?)`, [s.user_user_id, s.group_id || 0]);
      if (!a) continue;
      cases.push({ id: String(s.send_id), sub: s, assignment: a, files, people, teacher: Number(s.score), max: Number(a.max_score),
        teacherOk: null, teacherConcern: null });
    }
    return cases;
  } finally { await conn.end(); }
}

// ---------- ต่อเข้ากับโค้ดตรวจจริง โดยใช้ฐานข้อมูลจำลองที่ไม่บันทึกอะไร ----------
let current = null;
const fakePool = {
  query: async (sql) => {
    if (/FROM send_ass WHERE/.test(sql)) return [[current.sub]];
    if (/FROM assignment a/.test(sql)) return [[current.assignment]];
    if (/FROM send_ass_files/.test(sql)) return [current.files];
    if (/FROM users/.test(sql)) return [current.people];
    if (/^\s*INSERT/i.test(sql)) return [{ insertId: 0 }];
    return [[]];
  },
};
fakePool.execute = fakePool.query;
require.cache[path.join(ROOT, 'db.js')] = { id: 'db', filename: 'db', loaded: true, exports: { pool: fakePool, query: async (s, p) => (await fakePool.query(s, p))[0] } };
require.cache[path.join(ROOT, 'middlewares', 'auth.js')] = { id: 'auth', filename: 'auth', loaded: true, exports: {
  authRequired: (req, _res, next) => { req.user = { id: 0, role: 'teacher' }; next(); },
  requireRole: () => (_req, _res, next) => next(),
} };

// ---------- สถิติ ----------
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
function pearson(x, y) {
  const mx = mean(x), my = mean(y);
  let num = 0, dx = 0, dy = 0;
  for (let i = 0; i < x.length; i++) { num += (x[i] - mx) * (y[i] - my); dx += (x[i] - mx) ** 2; dy += (y[i] - my) ** 2; }
  return dx && dy ? num / Math.sqrt(dx * dy) : NaN;
}
// แบ่งระดับจาก % ของคะแนนเต็ม: 0 = ต่ำกว่า 50%, 1 = 50–79%, 2 = 80% ขึ้นไป
const band = (score, max) => { const p = score / max; return p >= 0.8 ? 2 : p >= 0.5 ? 1 : 0; };
function weightedKappa(a, b, k = 3) {
  const n = a.length; const O = Array.from({ length: k }, () => Array(k).fill(0));
  a.forEach((x, i) => O[x][b[i]]++);
  const ra = O.map((r) => r.reduce((s, v) => s + v, 0)); const cb = O[0].map((_, j) => O.reduce((s, r) => s + r[j], 0));
  let num = 0, den = 0;
  for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) { const w = ((i - j) ** 2) / ((k - 1) ** 2); num += w * O[i][j]; den += w * (ra[i] * cb[j]) / n; }
  return den ? 1 - num / den : NaN;
}
function summarize(name, rows) {
  const ok = rows.filter((r) => r.score != null);
  const lines = [`\n■ ${name}`, `  ตรวจทั้งหมด ${rows.length} งาน • เสนอคะแนนได้ ${ok.length} งาน (${pct(ok.length, rows.length)})`];
  if (ok.length) {
  const t = ok.map((r) => r.teacher / r.max * 100); const s = ok.map((r) => r.score / r.max * 100);
  const err = ok.map((r, i) => s[i] - t[i]);
  lines.push(
    `  คลาดเคลื่อนเฉลี่ย (MAE)        ${mean(err.map(Math.abs)).toFixed(1)} % ของคะแนนเต็ม`,
    `  ให้คะแนนสูง/ต่ำกว่าครูโดยเฉลี่ย  ${mean(err) >= 0 ? '+' : ''}${mean(err).toFixed(1)} %  (+ = ให้คะแนนมากกว่าครู)`,
    `  ตรงกับครูพอดี                  ${pct(ok.filter((r) => r.score === r.teacher).length, ok.length)}`,
    `  ห่างจากครูไม่เกิน 10%           ${pct(err.filter((e) => Math.abs(e) <= 10).length, ok.length)}`,
    `  ระดับเดียวกับครู (ต่ำ/กลาง/สูง)   ${pct(ok.filter((r) => band(r.score, r.max) === band(r.teacher, r.max)).length, ok.length)}`,
    `  สหสัมพันธ์ (Pearson r)          ${fmt(pearson(t, s))}`,
    `  ความสอดคล้อง (weighted kappa)  ${fmt(weightedKappa(ok.map((r) => band(r.teacher, r.max)), ok.map((r) => band(r.score, r.max))))}  ${kappaLabel(weightedKappa(ok.map((r) => band(r.teacher, r.max)), ok.map((r) => band(r.score, r.max))))}`,
    `  เวลาเฉลี่ยต่องาน                ${(mean(rows.map((r) => r.ms)) / 1000).toFixed(1)} วินาที`,
  );
  }
  // ตอบครบไหม (ถ้าครูระบุไว้ใน CSV)
  const okRows = rows.filter((r) => r.teacherOk != null && r.answered);
  if (okRows.length) {
    const aiOk = (r) => r.answered === 'complete';
    lines.push(`  "ตอบครบไหม" ตรงกับครู ${pct(okRows.filter((r) => aiOk(r) === r.teacherOk).length, okRows.length)}` +
      ` • ครูว่าครบ AI ว่าไม่ครบ ${okRows.filter((r) => r.teacherOk && !aiOk(r)).length} งาน • ครูว่าไม่ครบ AI ว่าครบ ${okRows.filter((r) => !r.teacherOk && aiOk(r)).length} งาน`);
  }
  // การแจ้งเตือนงานน่าเป็นห่วง (ถ้าครูระบุไว้ใน CSV)
  const cs = rows.filter((r) => r.teacherConcern != null);
  if (cs.length) {
    const tp = cs.filter((r) => r.teacherConcern && r.concern).length;
    const fn = cs.filter((r) => r.teacherConcern && !r.concern).length;
    const fp = cs.filter((r) => !r.teacherConcern && r.concern).length;
    lines.push(`  แจ้งเตือนงานน่าเป็นห่วง: จับได้ ${tp}/${tp + fn} งานที่ครูเห็นว่าน่าห่วง (recall ${tp + fn ? Math.round(tp / (tp + fn) * 100) : '-'}%) • แจ้งเกิน ${fp} งาน`);
  }
  return lines.join('\n');
}
const pct = (a, b) => `${a}/${b} (${b ? Math.round(a / b * 100) : 0}%)`;
const fmt = (x) => (Number.isFinite(x) ? x.toFixed(2) : '-');
const kappaLabel = (k) => !Number.isFinite(k) ? '' : k >= 0.8 ? '= สอดคล้องสูงมาก' : k >= 0.6 ? '= สอดคล้องสูง' : k >= 0.4 ? '= สอดคล้องปานกลาง' : k >= 0.2 ? '= สอดคล้องต่ำ' : '= แทบไม่สอดคล้อง';

// ---------- รัน ----------
(async () => {
  let cases = await loadCases();
  if (limit) cases = cases.slice(0, limit);
  if (!cases.length) { console.error('ไม่พบงานที่ครูให้คะแนนแล้ว (ต้องมีคะแนนครูและคะแนนเต็ม)'); process.exit(1); }

  const express = require('express');
  const router = require(path.join(ROOT, 'routes', 'ai_review.routes.js'));
  const app = express(); app.use(express.json()); app.use('/ai', router);
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}/ai`;
  const status = await (await fetch(`${base}/status`)).json();
  console.log(`ชุดข้อมูล: ${cases.length} งาน • AI: ${status.enabled ? `${status.provider} (${status.model})` : 'ไม่ได้ตั้งค่า'}${withRules ? ' • เทียบกับตรวจตามเกณฑ์ด้วย' : ''}`);

  const modes = [...(status.enabled ? [['ai', 'ตรวจด้วย AI']] : []), ...(withRules ? [['rules', 'ตรวจตามเกณฑ์ (ไม่ใช้ AI)']] : [])];
  const results = Object.fromEntries(modes.map(([m]) => [m, []]));
  for (const [i, c] of cases.entries()) {
    current = c;
    for (const [m] of modes) {
      const t0 = Date.now();
      let j = {}; let http = 0;
      try { const r = await fetch(`${base}/send/1${m === 'ai' ? '?mode=ai' : ''}`, { method: 'POST' }); http = r.status; j = await r.json(); } catch (e) { j = { message: e.message }; }
      const x = j.result || {};
      results[m].push({ id: c.id, teacher: c.teacher, max: c.max, score: typeof x.suggested_score === 'number' ? x.suggested_score : null,
        status: x.status || '', error: j.result ? '' : `${http} ${j.message || ''}`, ms: Date.now() - t0, summary: x.summary || '',
        answered: x.answered || '', concern: !!x.concern?.flag, teacherOk: c.teacherOk, teacherConcern: c.teacherConcern });
    }
    const line = modes.map(([m]) => { const r = results[m].at(-1); return `${m}=${r.score ?? (r.error ? 'ERR' : '-')}`; }).join(' ');
    console.log(`  [${i + 1}/${cases.length}] งาน ${c.id}: ครู=${c.teacher}/${c.max} ${line}`);
  }
  server.close();

  for (const [m, name] of modes) console.log(summarize(name, results[m]));
  const errs = modes.flatMap(([m]) => results[m].filter((r) => r.error).map((r) => `  ${m} งาน ${r.id}: ${r.error}`));
  if (errs.length) console.log(`\nตรวจไม่สำเร็จ ${errs.length} ครั้ง:\n${errs.join('\n')}`);

  const header = ['id', 'max_score', 'teacher_score', ...modes.flatMap(([m]) => [`${m}_score`, `${m}_diff`, `${m}_status`, `${m}_answered`, `${m}_concern`, `${m}_seconds`, `${m}_error`, `${m}_summary`])];
  const body = cases.map((c, i) => [c.id, c.max, c.teacher, ...modes.flatMap(([m]) => { const r = results[m][i]; return [r.score ?? '', r.score != null ? r.score - c.teacher : '', r.status, r.answered, r.concern ? 1 : 0, (r.ms / 1000).toFixed(1), r.error, r.summary]; })]);
  fs.writeFileSync(outPath, '﻿' + [header, ...body].map((r) => r.map(csvCell).join(',')).join('\n'));
  console.log(`\nบันทึกผลรายงานแต่ละงานที่ ${path.resolve(outPath)} (เปิดด้วย Excel ได้)`);
  console.log('หมายเหตุ: AI ไม่เสนอคะแนนเมื่อเห็นว่างานไม่เพียงพอ — งานเหล่านั้นไม่ถูกนับใน MAE/kappa แต่แสดงในจำนวน "เสนอคะแนนได้"');
  process.exit(0);
})().catch((e) => { console.error('ผิดพลาด:', e.message); process.exit(1); });
