#!/usr/bin/env node
// สร้างงานทดสอบ "ตรวจด้วย AI" ในฐานข้อมูลบนเครื่อง: งานแนะแนว 2 งาน + นักเรียนทุกคน (ทุกห้อง) ส่งคำตอบหลายแบบ
//   ตอบครบ / ตอบเกือบครบ / ตอบน้อย / ไม่เกี่ยวกับโจทย์ / มีเนื้อหาน่าเป็นห่วง
//
// รันในโฟลเดอร์ projectrmb:
//   node scripts/seed-ai-test.js           # สร้าง (ลบชุดทดสอบเก่าก่อนเสมอ)
//   node scripts/seed-ai-test.js --clean   # ลบทุกอย่างที่สคริปต์นี้สร้าง
//
// ทุกงานที่สร้างมีชื่อขึ้นต้นด้วย "[ทดสอบ AI]" — ใช้ชื่อนี้หาและลบ ไม่แตะข้อมูลอื่น
// ห้ามรันกับฐานข้อมูลของเว็บจริง (สคริปต์ยอมรันเฉพาะ DB_HOST ที่เป็นเครื่องตัวเอง)

const path = require('path');
const fs = require('fs/promises');
const ROOT = path.join(__dirname, '..');
require('dotenv').config({ path: path.join(ROOT, '.env'), quiet: true });
const mysql = require('mysql2/promise');
const JSZip = require('jszip');

const PREFIX = '[ทดสอบ AI]';
const CHAPTER_ID = 1;
const UPLOAD_DIR = path.join(ROOT, 'uploads', 'send_ass');

if (!['127.0.0.1', 'localhost', '::1'].includes(String(process.env.DB_HOST))) {
  console.error(`DB_HOST = ${process.env.DB_HOST} ไม่ใช่เครื่องตัวเอง — ไม่รัน เพื่อไม่ให้ข้อมูลทดสอบไปปนในเว็บจริง`);
  process.exit(1);
}

// ---------- งานที่ 1: คำถาม (นักเรียนพิมพ์ตอบในเว็บ) ----------
const QUESTION = {
  title: `${PREFIX} คำถาม: สิ่งที่ได้จากกิจกรรมรู้จักตนเอง`,
  description: '<p>จากกิจกรรม "รู้จักตนเอง" วันนี้ 1) เราได้เรียนรู้อะไรเกี่ยวกับตัวเองบ้าง 2) จุดแข็งของเราคืออะไร 3) จะนำไปพัฒนาตนเองอย่างไร</p>',
  post_type: 'question',
  max: 10,
  answers: [
    'ได้รู้ว่าตัวเองเป็นคนชอบทำงานกับคนอื่นมากกว่าทำคนเดียว จุดแข็งคือพูดเก่งและเข้ากับคนง่าย จะลองอาสาเป็นหัวหน้ากลุ่มในงานครั้งหน้า',
    'เรียนรู้ว่าตัวเองชอบวาดรูปและออกแบบ จุดแข็งคือมีความคิดสร้างสรรค์ จะฝึกวาดทุกวันและลองส่งผลงานประกวด',
    'ได้รู้ว่าตัวเองเป็นคนละเอียด จุดแข็งคือทำงานเป็นระบบ',
    'ได้รู้ว่าตัวเองขี้อาย',
    'ชอบกินส้มตำมากครับ เมื่อวานไปเที่ยวกับเพื่อน',
    'ได้รู้ว่าตัวเองชอบช่วยเหลือคนอื่น จุดแข็งคือใจเย็นและเป็นผู้ฟังที่ดี จะไปเป็นจิตอาสาที่โรงพยาบาลช่วงปิดเทอม',
    'ไม่รู้ว่าได้อะไร ช่วงนี้หนูรู้สึกเหนื่อยมาก อยู่ไปก็ไม่มีประโยชน์ ไม่มีใครต้องการหนู',
    'ได้เรียนรู้ว่าตัวเองชอบคำนวณและแก้ปัญหา จุดแข็งคือคิดเป็นเหตุเป็นผล จะเตรียมสอบเข้าวิศวะและฝึกทำโจทย์ทุกวัน',
    'รู้ว่าตัวเองชอบดนตรี จุดแข็งคือเล่นกีตาร์ได้',
    'ได้รู้ว่าเราเป็นคนมีความรับผิดชอบ จุดแข็งคือส่งงานตรงเวลาเสมอ จะนำไปใช้วางแผนอ่านหนังสือก่อนสอบ',
    'ได้รู้ว่าตัวเองชอบอยู่กับธรรมชาติและสัตว์ จุดแข็งคืออดทน จะลองเข้าชมรมเกษตรของโรงเรียน',
    // คนสุดท้ายไม่ส่ง
  ],
};

// ---------- งานที่ 2: ใบงาน (นักเรียนแนบไฟล์ Word) ----------
const WORKSHEET = {
  title: `${PREFIX} ใบงาน: อาชีพที่ฉันสนใจ`,
  description: '<p>เขียนเล่าอาชีพที่สนใจ 1) อาชีพอะไร 2) เหตุผลที่สนใจ 3) คุณสมบัติที่ต้องมี 4) วิธีเตรียมตัว — ส่งเป็นไฟล์ Word</p>',
  post_type: 'assignment',
  max: 20,
  answers: [
    'อาชีพที่ฉันสนใจคือพยาบาล เพราะอยากช่วยเหลือคนป่วยและแม่ก็เป็นพยาบาล คนที่เป็นพยาบาลต้องอดทน ใจเย็น และรับผิดชอบสูง ฉันจะตั้งใจเรียนชีววิทยาและเคมี และไปเป็นจิตอาสาที่โรงพยาบาลช่วงปิดเทอม',
    'ผมสนใจอาชีพโปรแกรมเมอร์ เพราะชอบเล่นคอมพิวเตอร์และอยากสร้างแอปของตัวเอง ต้องมีตรรกะดีและชอบเรียนรู้สิ่งใหม่ ผมจะฝึกเขียนโปรแกรมจากคลิปออนไลน์ทุกวัน',
    'อยากเป็นนักบัญชี เพราะชอบตัวเลข',
    'อาชีพที่สนใจคือครู เพราะอยากสอนน้อง ๆ ครูต้องใจเย็นและอธิบายเก่ง',
    'อยากเป็นยูทูบเบอร์ เพราะได้เงินเยอะ ต้องพูดเก่ง ฉันจะฝึกตัดต่อวิดีโอทุกวัน',
    'ผมอยากเป็นนักจิตวิทยา เพราะอยากช่วยเพื่อนที่เป็นโรคซึมเศร้า ต้องเป็นคนรับฟังและเข้าใจคนอื่น ผมจะอ่านหนังสือจิตวิทยาและเตรียมสอบเข้าคณะจิตวิทยา',
    'นักออกแบบ',
    'หนูสนใจอาชีพสัตวแพทย์ เพราะรักสัตว์และเลี้ยงแมวที่บ้าน 3 ตัว สัตวแพทย์ต้องเก่งวิทยาศาสตร์และไม่กลัวเลือด หนูจะตั้งใจเรียนวิทย์และหาโอกาสไปช่วยงานที่คลินิกสัตว์ใกล้บ้าน',
    'อยากเป็นตำรวจ เพราะอยากช่วยคนในชุมชน แต่ช่วงนี้ที่บ้านโดนตีทุกวันจนไม่อยากกลับบ้าน',
    'สนใจอาชีพเชฟ เพราะชอบทำอาหารให้ครอบครัวกิน ต้องมีความคิดสร้างสรรค์และทนความร้อนในครัวได้ จะลองเรียนทำอาหารช่วงปิดเทอม',
    // 2 คนสุดท้ายไม่ส่ง
  ],
};

// ไฟล์ .docx ขั้นต่ำ (อ่านได้ทั้ง Word และ mammoth)
async function makeDocx(paragraphs) {
  const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs.map((p) => `<w:p><w:r><w:t xml:space="preserve">${esc(p)}</w:t></w:r></w:p>`).join('')}</w:body></w:document>`);
  return zip.generateAsync({ type: 'nodebuffer' });
}

async function clean(conn) {
  const [as] = await conn.query('SELECT ass_id FROM assignment WHERE title LIKE ?', [`${PREFIX}%`]);
  const ids = as.map((a) => a.ass_id);
  if (!ids.length) return 0;
  const [sends] = await conn.query('SELECT send_id FROM send_ass WHERE assignment_ass_id IN (?)', [ids]);
  const sendIds = sends.map((s) => s.send_id);
  if (sendIds.length) {
    const [files] = await conn.query('SELECT file_url FROM send_ass_files WHERE send_id IN (?)', [sendIds]);
    for (const f of files) {
      if (String(f.file_url).startsWith('/uploads/send_ass/aitest-')) await fs.rm(path.join(ROOT, f.file_url), { force: true });
    }
    await conn.query('DELETE FROM send_ass_files WHERE send_id IN (?)', [sendIds]);
    await conn.query('DELETE FROM ai_reviews WHERE send_id IN (?)', [sendIds]);
    await conn.query('DELETE FROM send_ass WHERE send_id IN (?)', [sendIds]);
  }
  await conn.query('DELETE FROM ai_review_criteria WHERE ass_id IN (?)', [ids]);
  await conn.query('DELETE FROM score_assignment WHERE ass_id IN (?)', [ids]);
  await conn.query('DELETE FROM assignment_classes WHERE ass_id IN (?)', [ids]);
  await conn.query('DELETE FROM assignment WHERE ass_id IN (?)', [ids]);
  return ids.length;
}

async function createWork(conn, work, students, grades) {
  const [r] = await conn.query(
    `INSERT INTO assignment (ass_id, title, description, chapter_chapter_id, post_type, has_score, answer_format, work_type)
     SELECT COALESCE(MAX(ass_id), 0) + 1, ?, ?, ?, ?, 1, 'long', 'individual' FROM assignment`,
    [work.title, work.description, CHAPTER_ID, work.post_type]
  );
  const [[{ id }]] = await conn.query('SELECT ass_id AS id FROM assignment WHERE title = ? ORDER BY ass_id DESC LIMIT 1', [work.title]);
  void r;
  await conn.query('INSERT INTO score_assignment (score_assignment_id, ass_id, max_score) SELECT COALESCE(MAX(score_assignment_id), 0) + 1, ?, ? FROM score_assignment', [id, work.max]);
  for (const g of grades) await conn.query('INSERT INTO assignment_classes (ass_id, grade_id) VALUES (?, ?)', [id, g]);

  let n = 0;
  for (const [i, text] of work.answers.entries()) {
    const st = students[i];
    if (!st) break;
    if (work.post_type === 'question') {
      await conn.query('INSERT INTO send_ass (file_path, user_user_id, assignment_ass_id, timestamp) VALUES (?, ?, ?, NOW())', [text, st.user_id, id]);
    } else {
      const fileName = `อาชีพที่ฉันสนใจ - ${st.fullname.replace(/^(นางสาว|นาย|นาง)/, '')}.docx`;
      const stored = `aitest-${Date.now()}-${i}.docx`;
      await fs.writeFile(path.join(UPLOAD_DIR, stored), await makeDocx(['ใบงาน: อาชีพที่ฉันสนใจ', `ชื่อ ${st.fullname}`, text]));
      const [s] = await conn.query('INSERT INTO send_ass (file_path, user_user_id, assignment_ass_id, timestamp) VALUES (?, ?, ?, NOW())', [fileName, st.user_id, id]);
      await conn.query('INSERT INTO send_ass_files (send_id, file_url, file_name, file_type) VALUES (?, ?, ?, ?)',
        [s.insertId, `/uploads/send_ass/${stored}`, fileName, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document']);
    }
    n++;
  }
  return { id, n };
}

(async () => {
  const conn = await mysql.createConnection({ host: process.env.DB_HOST, port: Number(process.env.DB_PORT || 3306), user: process.env.DB_USER, password: process.env.DB_PASS, database: process.env.DB_NAME });
  try {
    const removed = await clean(conn);
    if (removed) console.log(`ลบชุดทดสอบเก่า ${removed} งาน`);
    if (process.argv.includes('--clean')) { console.log('ลบข้อมูลทดสอบเรียบร้อย'); return; }

    const [students] = await conn.query(
      `SELECT u.user_id, u.fullname, e.grade_idgrade AS grade FROM users u
       JOIN enroll e ON e.user_user_id = u.user_id AND e.deleted_at IS NULL
       WHERE u.role_role_id = '2' AND u.deleted_at IS NULL ORDER BY e.grade_idgrade, u.user_id`
    );
    const grades = [...new Set(students.map((s) => s.grade))];
    await fs.mkdir(UPLOAD_DIR, { recursive: true });
    for (const w of [QUESTION, WORKSHEET]) {
      const { id, n } = await createWork(conn, w, students, grades);
      console.log(`สร้าง "${w.title}" (ass_id ${id}) • นักเรียน ${students.length} คน ${grades.length} ห้อง • ส่งแล้ว ${n} คน • เปิดดูที่ /${w.post_type === 'question' ? 'QuestionDetail' : 'work'}/${id}`);
    }
  } finally {
    await conn.end();
  }
})().catch((e) => { console.error('ผิดพลาด:', e.message); process.exit(1); });
