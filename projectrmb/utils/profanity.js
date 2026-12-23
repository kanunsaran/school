// ตรวจคำหยาบในข้อความ (ใช้กับโพสต์และคอมเมนต์ในชุมนุม YC)
//
// รายการคำหลักอยู่ที่ profanity-words.js (รวมจาก GitHub หลายแหล่ง แล้วคัดคำปกติออก — ดูที่มาในไฟล์นั้น)
// เพิ่ม/ลดคำเองได้ที่ EXTRA_BAD / EXTRA_ALLOWED ด้านล่าง ไม่ต้องแก้ไฟล์ที่สร้างจากสคริปต์
//
// วิธีตรวจ
//   ภาษาไทย  : ไทยไม่มีเว้นวรรคระหว่างคำ จึงหาแบบ "มีคำนี้อยู่ในข้อความ" (substring)
//              ก่อนตรวจ: ตัดช่องว่าง/จุด/ขีด ออก (จับ "ค ว ย"), ยุบตัวอักษรซ้ำ (จับ "เหี้ยยยย")
//              แล้วตัดคำปกติที่มีคำหยาบซ้อนอยู่ (เช่น "เชี่ยวชาญ", "กู้", "หีบ") ออกก่อน
//   อังกฤษ   : ตรวจทีละคำ/วลี ("ass" ไม่โดน "class") + คำแรงๆ ตรวจแบบซ้อน (จับ "f.u.c.k")

const { THAI_WORDS, THAI_ALLOWED, EN_WORDS, EN_STRONG } = require('./profanity-words');

// เพิ่มคำหยาบเอง (ภาษาไทยตรวจแบบ substring, อังกฤษตรวจทั้งคำ)
// ไม่ต้องใส่แบบลากเสียง ("ควยยย", "มึงงง") — ระบบยุบตัวอักษรซ้ำให้เองก่อนตรวจ
const EXTRA_BAD = [
  'ไอ้เวน', 'อ้ายเวน', 'อีเวน', 'อิเวน', // "เวน" = สะกดเลี่ยงของ "เวร"
];
// คำปกติที่ถูกบล็อกผิด ใส่ไว้ที่นี่
const EXTRA_ALLOWED = [
  'อีเวนต์', 'อีเวนท์', // event — ชนกับ "อีเวน"
  'ห่าง', 'ห่าน', // ชนกับคำด่าที่ลงท้าย "ห่า" เช่น "หน้าห่า" (หน้าห่างไกล)
];

// ตัวอักษรที่ใช้แทรกเพื่อเลี่ยงคำ: ช่องว่าง, zero-width, เครื่องหมายวรรคตอน
const STRIP_RE = /[\s\u200B-\u200D\uFEFF.,\-_*+=~`'"!?@#$%^&()[\]{}<>/\\|:;]+/g;
const THAI_RE = /[\u0E00-\u0E7F]/;

function normalize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/\u0E4D\u0E32/g, '\u0E33') // นิคหิต+สระอา → สระอำ (พิมพ์ได้ 2 แบบ หน้าตาเหมือนกัน)
    .replace(STRIP_RE, '')
    .replace(/(.)\1+/gu, '$1'); // ตัวซ้ำติดกันเหลือตัวเดียว
}

const thaiBad = [...new Set([...THAI_WORDS, ...EXTRA_BAD.filter((w) => THAI_RE.test(w)).map(normalize)])];
const thaiAllowed = [...new Set([...THAI_ALLOWED, ...EXTRA_ALLOWED.map(normalize)])]
  .sort((a, b) => b.length - a.length); // ตัดคำยาวก่อน
const enWords = new Set([...EN_WORDS, ...EXTRA_BAD.filter((w) => !THAI_RE.test(w)).map((w) => w.toLowerCase())]);
const enPhrases = [...enWords].filter((w) => w.includes(' '));

// ---------- คำด่าเบาๆ: บล็อกตามบริบท ----------
// คำพวกนี้ใช้ในประโยคปกติได้ ("ควายในนา", "รู้สึกว่าตัวเองโง่") จึงบล็อกเฉพาะเมื่อมีสัญญาณว่ากำลังด่า
// (แบบมี ไอ้/อี นำหน้า อยู่ใน profanity-words.js แล้ว)
// ค่า = ตัวอักษรที่ห้ามตามหลัง กันชนคำปกติ เช่น บ้า→บ้าน/บ้าง, หมา→หมาย/หมาก, เวร→เวรกรรม
const MILD = {
  'ควาย': '', 'โง่': '', 'บ้า': 'นงย', 'หมา': 'ยกดะ', 'เวร': '', 'เวน': 'ต', 'ห่า': 'งนม',
  'สัตว์': '', 'ชั่ว': 'โมคร', 'เลว': '', 'กาก': 'ะี', 'ขยะ': '', 'ปัญญาอ่อน': '', 'แรด': '',
  'ฟาย': '', 'ฟราย': '', 'เปรต': '', 'หน้าด้าน': '', 'ถ่อย': '', 'ไพร่': '', 'ขี้แพ้': '',
};
// คำที่เป็นเรื่องปกติแม้อยู่หลังคำชี้ตัวคน เช่น "ชีวิตมันเวรกรรม"
const MILD_OK_AFTER = ['เวรกรรม', 'เวรยาม', 'ห่าฝน', 'เจ้ากรรมนายเวร', 'นายเวร', 'หมาจนตรอก'];
const mildAlt = Object.entries(MILD)
  .map(([w, notNext]) => (notNext ? `${w}(?![${notNext}])` : w))
  .join('|');
// 1) ด่าคนอื่นตรงๆ: มึง/แก/เอ็ง/มัน/นาย/เธอ (+ คำเสริม) + คำด่า — "แกมันควาย", "มึงโง่", "เธอนี่บ้า"
//    ไม่นับ ผม/ฉัน/หนู/เรา/ตัวเอง เพราะเป็นการพูดถึงตัวเอง ("รู้สึกว่าตัวเองโง่")
const TARGET_RE = new RegExp(
  `(?:มึง|เมิง|มรึง|แก(?![ง้ะ่])|เอ็ง|มัน|นาย|เธอ|พวกมึง|พวกแก)(?:นี่|นี้|มัน|ก็|เป็น|ช่าง|แม่ง|โคตร|ทำไม|จะ|มาก)*(?:${mildAlt})`
);
// 2) เปรียบเทียบ/ด่าลักษณะ: "เหมือนควาย", "หน้าควาย", "สมองหมา", "ควายเอ้ย"
//    ไม่รวม ขยะ/กาก เพราะเด็กใช้พูดถึงความรู้สึกตัวเอง ("รู้สึกเหมือนขยะ")
const compareAlt = Object.entries(MILD)
  .filter(([w]) => !['ขยะ', 'กาก', 'บ้า'].includes(w))
  .map(([w, notNext]) => (notNext ? `${w}(?![${notNext}])` : w))
  .join('|');
const COMPARE_RE = new RegExp(
  `(?:เหมือน|หน้า|สมอง|ปัญญา|หัว|นิสัย|สันดาน|ชาติ)(?:${compareAlt})|(?:${mildAlt})(?:เอ้ย|เอ๊ย|เอ่ย|เอ้ยย)`
);
// 3) ลากเสียงท้ายคำ: "ควายย", "บ้าาา", "เลวว" (ดูจากข้อความก่อนยุบตัวซ้ำ และต้องจบคำจริง — "ควายยักษ์" ไม่นับ)
const ELONGATE_RE = new RegExp(
  `(?:${Object.keys(MILD).map((w) => `${w}${w.slice(-1)}+`).join('|')})(?![\\u0E00-\\u0E7F])`
);

function findMildInsults(text) {
  const found = [];
  // ข้อความแบบยังไม่ยุบตัวซ้ำ ไว้ดูการลากเสียง
  const raw = String(text || '').toLowerCase().replace(/\u0E4D\u0E32/g, '\u0E33').replace(/[\u200B-\u200D\uFEFF]/g, '');
  const m3 = raw.match(ELONGATE_RE);
  if (m3) found.push(m3[0]);

  let s = normalize(text);
  for (const w of MILD_OK_AFTER) s = s.split(normalize(w)).join('|');
  const m1 = s.match(TARGET_RE);
  if (m1) found.push(m1[0]);
  const m2 = s.match(COMPARE_RE);
  if (m2) found.push(m2[0]);
  return found;
}

/** คืนรายการคำหยาบที่พบในข้อความ (ไม่ซ้ำ) — ถ้าไม่พบคืน [] */
function findBadWords(text) {
  const found = new Set(findMildInsults(text));

  // --- ไทย + คำอังกฤษแรงๆ ที่พิมพ์เลี่ยง ---
  let s = normalize(text);
  // แทนคำปกติด้วยตัวคั่น (ไม่ลบทิ้ง) กันตัวอักษรสองฝั่งมาต่อกันเป็นคำหยาบใหม่
  for (const w of thaiAllowed) if (s.includes(w)) s = s.split(w).join('|');
  for (const w of thaiBad) if (s.includes(w)) found.add(w);
  for (const w of EN_STRONG) if (s.includes(w)) found.add(w);

  // --- อังกฤษ: ทีละคำ / ทั้งวลี ---
  const words = String(text || '').toLowerCase().replace(/[^a-z0-9&\u0E00-\u0E7F]+/g, ' ').trim();
  for (const w of words.split(' ')) if (enWords.has(w)) found.add(w);
  const padded = ` ${words} `;
  for (const p of enPhrases) if (padded.includes(` ${p} `)) found.add(p);

  // ไม่แสดงคำที่เป็นส่วนหนึ่งของคำที่พบอยู่แล้ว (เช่น พบ "เหี้ย" ก็ไม่ต้องแสดง "หี" ซ้ำ)
  const list = [...found];
  return list.filter((w) => !list.some((o) => o !== w && o.includes(w)));
}

/** ข้อความแจ้งเตือนสำหรับส่งกลับไปหน้าเว็บ หรือ null ถ้าข้อความสุภาพ */
function profanityMessage(text) {
  const found = findBadWords(text);
  if (!found.length) return null;
  return `ข้อความมีคำไม่สุภาพ (${found.slice(0, 5).join(', ')}) กรุณาแก้ไขก่อนส่ง`;
}

module.exports = { findBadWords, profanityMessage };
