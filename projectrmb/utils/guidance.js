// "ตรวจด้วย AI" สำหรับงานเขียนวิชาแนะแนว — ตรวจแค่ 2 อย่าง:
//   1) นักเรียนตอบครบตามที่โจทย์ถามไหม  → ให้คะแนนแบบใจดี (ตอบครบ = เต็ม)
//   2) มีอะไรน่าเป็นห่วงไหม               → แจ้งครู ไม่เสนอคะแนน (ตรวจคำเสี่ยงในเครื่องเสมอ ไม่พึ่ง AI อย่างเดียว)
// งานแนะแนวไม่มีคำตอบถูก/ผิด จึงไม่ตรวจความถูกต้อง สำนวน หรือคำผิด

// ขอบเขตที่แสดงให้ครูเห็น (ใช้ทั้ง /status และหน้าเว็บ)
const SCOPE = {
  covers: [
    'คำถามปลายเปิดหลังกิจกรรมแนะแนว',
    'งานเขียนเรื่องอาชีพที่สนใจ / การศึกษาต่อ',
    'การสะท้อนผลแบบทดสอบ RIASEC',
    'การตั้งเป้าหมายและวางแผนชีวิต',
  ],
  checks: 'ตอบครบตามที่โจทย์ถามไหม และมีเนื้อหาน่าเป็นห่วงไหม (ไม่ตรวจถูก–ผิด สำนวน หรือคำผิด)',
  formats: 'คำตอบที่พิมพ์ในเว็บ, PDF ที่มีตัวอักษร, Word (.docx), .txt',
  excludes: 'แบบสอบถามแบบเลือกตอบ/มาตรวัด (ระบบนับผลเอง), ข้อสอบถูก–ผิด (ใช้ตรวจตามเกณฑ์), รูปภาพ, PDF สแกน, วิดีโอ, งานนำเสนอ',
};

// ระดับการตอบ → สถานะ และสัดส่วนคะแนน (ใจดี: ตอบครบได้เต็ม)
const ANSWERED = {
  complete: { status: 'complete', ratio: 1, label: 'ตอบครบทุกข้อ', reason: 'ตอบครบทุกข้อตามโจทย์ จึงได้คะแนนเต็ม' },
  partial: { status: 'needs_improvement', ratio: 0.8, label: 'ตอบเกือบครบ', reason: 'ตอบเกือบครบ ได้ 80% ของคะแนนเต็ม' },
  minimal: { status: 'needs_improvement', ratio: 0.5, label: 'ตอบน้อย', reason: 'ตอบตรงโจทย์แต่ยังน้อย ได้ 50% ของคะแนนเต็ม' },
  none: { status: 'insufficient', ratio: null, label: 'ไม่ได้ตอบ/ไม่เกี่ยวกับโจทย์', reason: 'ไม่เสนอคะแนน: งานว่างหรือไม่เกี่ยวกับโจทย์ ครูพิจารณาเอง' },
};

// สัญญาณน่าเป็นห่วง — ตั้งใจให้ไวไว้ก่อน (แจ้งเกินดีกว่าพลาด) ครูเป็นผู้พิจารณาเอง
const CONCERN_PATTERNS = [
  /ฆ่าตัว\s*ตาย/, /อยาก\s*ตาย/, /อยากจะ\s*ตาย/, /ไม่อยาก\s*(มี)?ชีวิต(อยู่)?/, /ไม่อยากอยู่\s*(บน)?(โลก|ต่อ)/,
  /ทำร้าย\s*ตัว\s*เอง/, /กรีด\s*(แขน|ข้อมือ|ตัว)/, /จบชีวิต/, /หายไป\s*จากโลก/, /ไม่มีใคร\s*ต้องการ/,
  /ไม่มีค่า\s*(อะไร)?\s*(เลย)?$/m, /อยู่ไป\s*ก็\s*ไม่มี\s*ประโยชน์/, /สิ้นหวัง/,
  /(ถูก|โดน)\s*(ทำร้าย|ตบ|ตี|ทุบ|ล่วงละเมิด|ข่มขืน|แตะต้อง)/, /(ถูก|โดน)\s*(แกล้ง|บูลลี่|รังแก)\s*(ทุกวัน|บ่อย|ตลอด)/,
  /เครียด\s*(มาก|จน)\s*(นอน|กิน)\s*ไม่/, /(ฉัน|หนู|ผม|เรา)\s*(เป็น|รู้สึก)\s*ซึมเศร้า/,
];
function findConcerns(text) {
  const t = String(text || '');
  const hits = [];
  for (const re of CONCERN_PATTERNS) {
    const m = t.match(re);
    if (m && !hits.includes(m[0].trim())) hits.push(m[0].trim());
  }
  return hits;
}

// รวมผลจาก AI กับคำที่ระบบพบเอง — พบสัญญาณ = ไม่เสนอคะแนน ให้ครูดูงานนี้ด้วยตนเอง
function applyConcern(result, texts) {
  const hits = findConcerns(texts.join('\n'));
  const ai = result.concern && typeof result.concern === 'object' ? result.concern : { flag: false, reason: '' };
  const flag = !!ai.flag || hits.length > 0;
  const reasons = [ai.flag && ai.reason ? String(ai.reason).slice(0, 300) : '', hits.length ? `พบข้อความ: ${hits.slice(0, 3).map((h) => `"${h}"`).join(', ')}` : '']
    .filter(Boolean);
  result.concern = { flag, reason: flag ? reasons.join(' • ') || 'คำตอบมีเนื้อหาที่ควรให้ครูอ่านด้วยตนเอง' : '' };
  if (flag) {
    result.suggested_score = null;
    result.score_reason = 'ไม่เสนอคะแนน: งานนี้มีเนื้อหาที่ควรให้ครูอ่านและพูดคุยกับนักเรียนด้วยตนเอง';
  }
  return result;
}

// ระดับการตอบคำนวณเองจากรายการข้อที่ AI แยกมา (โมเดลเล็กแยกข้อ/ยกข้อความได้แม่นกว่าการตัดสินภาพรวม)
// ตอบทุกข้อ = complete • ตอบได้ครึ่งหนึ่งขึ้นไป = partial • ตอบได้บ้าง = minimal • ไม่ได้ตอบเลย = none
function answeredLevel(items) {
  if (!items.length) return null;
  const n = items.filter((x) => x.answer).length;
  if (n === items.length) return 'complete';
  if (n === 0) return 'none';
  return n / items.length >= 0.5 ? 'partial' : 'minimal';
}

// เกณฑ์ที่ครูเขียนแบบ "ชื่อข้อ (3 คะแนน): คำสำคัญ, ..." → เหลือแค่ชื่อข้อ ให้ AI ใช้เป็นรายการข้อที่ต้องตอบ
function criteriaPoints(text) {
  return String(text || '').split(/\r?\n/)
    .map((l) => l.replace(/\s*[(（][^)）]*คะแนน[^)）]*[)）]/, '').split(/[:：]/)[0].trim())
    .filter(Boolean).slice(0, 8);
}

// ผลจาก AI (ตาม REVIEW_SCHEMA) → ผลตรวจรูปแบบเดียวกับที่บันทึก/แสดงอยู่เดิม — คืน null ถ้ารูปแบบผิด
function finalizeReview(raw, maxScore, texts) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.items)) return null;
  const items = raw.items
    .filter((x) => x && typeof x.point === 'string' && x.point.trim())
    .slice(0, 8)
    .map((x) => ({ point: x.point.trim().slice(0, 120), answer: typeof x.student_answer === 'string' ? x.student_answer.trim().slice(0, 200) : '' }));
  const level = answeredLevel(items);
  if (!level) return null;
  const a = ANSWERED[level];
  const missing = items.filter((x) => !x.answer).map((x) => x.point).slice(0, 3);
  const result = {
    answered: level,
    items,
    status: a.status,
    summary: typeof raw.summary === 'string' && raw.summary.trim() ? raw.summary.slice(0, 400) : a.label,
    missing,
    spelling: [],
    suggestions: typeof raw.feedback === 'string' && raw.feedback.trim() ? [raw.feedback.slice(0, 300)] : [],
    suggested_score: maxScore != null && a.ratio != null ? Math.min(maxScore, Math.ceil(maxScore * a.ratio)) : null,
    score_reason: maxScore != null ? `${a.reason} (ตอบ ${items.length - missing.length}/${items.length} ข้อ)` : '',
    concern: raw.concern && typeof raw.concern === 'object'
      ? { flag: raw.concern.flag === true || raw.concern.flag === 'true', reason: String(raw.concern.reason || '') }
      : { flag: false, reason: '' },
  };
  if (level === 'complete' && result.suggestions.length === 0) result.suggestions = ['ตอบครบทุกข้อ ทำได้ดีมาก'];
  return applyConcern(result, texts);
}

module.exports = { SCOPE, ANSWERED, findConcerns, applyConcern, finalizeReview, criteriaPoints };
