const express = require('express');
const router = express.Router();
const { pool } = require('../db');
const { authRequired } = require('../middlewares/auth');
const { profanityMessage } = require('../utils/profanity');

// ---------------------- GET ทั้งหมด ----------------------
router.get('/', async (_req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT comment_id, comment_text, timestamp, user_user_id, postit_post_id, created_at, updated_at
       FROM post_comment
       WHERE deleted_at IS NULL
       ORDER BY comment_id DESC`
    );
    res.json(rows);
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Server error' });
  }
});

// ---------------------- GET รายการเดียว ----------------------
router.get('/:id', async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT comment_id, comment_text, timestamp, user_user_id, postit_post_id, created_at, updated_at
       FROM post_comment
       WHERE comment_id = ? AND deleted_at IS NULL`,
      [req.params.id]
    );

    if (!rows.length) return res.status(404).json({ message: 'Not found' });
    res.json(rows[0]);
  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Server error' });
  }
});

// ---------------------- POST เพิ่ม Comment ----------------------
// คนคอมเมนต์ = ผู้ที่ล็อกอินอยู่ (อ่านจาก token) ไม่เชื่อ user_user_id ที่หน้าเว็บส่งมา
router.post('/', authRequired, async (req, res) => {
  try {
    const { comment_text, postit_post_id } = req.body;
    const user_user_id = req.user.id;

    if (!comment_text || !postit_post_id) {
      return res.status(400).json({ message: 'comment_text and postit_post_id are required' });
    }
    const badComment = profanityMessage(comment_text);
    if (badComment) return res.status(400).json({ message: badComment, code: 'PROFANITY' });

    const [result] = await pool.query(
      `INSERT INTO post_comment (comment_text, user_user_id, postit_post_id)
       VALUES (?, ?, ?)`,
      [comment_text, user_user_id, postit_post_id]
    );

    res.status(201).json({
      comment_id: result.insertId,
      comment_text,
      user_user_id: user_user_id,
      postit_post_id
    });

  } catch (e) {
    console.error(e);
    res.status(500).json({ message: e.message || 'Server error' });
  }
});

// ---------------------- PUT แก้ไข Comment (เฉพาะเจ้าของ) ----------------------
router.put('/:id', authRequired, async (req, res) => {
  try {
    const comment_text = String(req.body.comment_text ?? '').trim();
    const id = req.params.id;

    if (!comment_text) return res.status(400).json({ message: 'comment_text is required' });

    const badEdit = profanityMessage(comment_text);
    if (badEdit) return res.status(400).json({ message: badEdit, code: 'PROFANITY' });

    const [rows] = await pool.query(
      `SELECT user_user_id FROM post_comment WHERE comment_id = ? AND deleted_at IS NULL`,
      [id]
    );
    if (!rows.length) return res.status(404).json({ message: 'Not found' });
    if (String(rows[0].user_user_id) !== String(req.user.id)) {
      return res.status(403).json({ message: 'แก้ไขได้เฉพาะคอมเมนต์ของตัวเอง' });
    }

    await pool.query(
      `UPDATE post_comment SET comment_text = ? WHERE comment_id = ? AND deleted_at IS NULL`,
      [comment_text, id]
    );

    res.json({ message: 'Updated', comment_id: Number(id), comment_text });

  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Server error' });
  }
});

// ---------------------- DELETE (Soft Delete) — เจ้าของ หรือครู ----------------------
router.delete('/:id', authRequired, async (req, res) => {
  try {
    const id = req.params.id;

    const [rows] = await pool.query(
      `SELECT user_user_id FROM post_comment WHERE comment_id = ? AND deleted_at IS NULL`,
      [id]
    );
    if (!rows.length) return res.status(404).json({ message: 'Not found or already deleted' });
    const isOwner = String(rows[0].user_user_id) === String(req.user.id);
    if (!isOwner && req.user.role !== 'teacher') {
      return res.status(403).json({ message: 'ลบได้เฉพาะคอมเมนต์ของตัวเอง' });
    }

    await pool.query(
      `UPDATE post_comment SET deleted_at = NOW() WHERE comment_id = ? AND deleted_at IS NULL`,
      [id]
    );

    res.json({ message: 'Soft deleted' });

  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'Server error' });
  }
});

module.exports = router;
