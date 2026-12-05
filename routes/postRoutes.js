const express = require('express');
const router = express.Router();
const authMiddleware = require('../middleware/authMiddleware');
const pool = require('../config/db');
const { createPost, getFeed, toggleLike } = require('../controllers/postController');
const { notifyOnComment } = require('../services/notificationService');

// Create post & fetch feed (yana goyon bayan GET /feed da GET /)
router.post('/', authMiddleware, createPost);
router.get('/feed', authMiddleware, getFeed);
router.get('/', authMiddleware, getFeed);

// Like / Unlike post
router.post('/like', authMiddleware, toggleLike);

// Optional: Add comment to a post & trigger notification
router.post('/:postId/comments', authMiddleware, async (req, res) => {
  try {
    const userId = req.user.id;
    const { postId } = req.params;
    const { text, content } = req.body;
    const commentText = String(text ?? content ?? '').trim();

    if (!commentText) {
      return res.status(400).json({ error: 'Comment text is required.' });
    }

    let insertedComment;
    try {
      insertedComment = await pool.query(
        `INSERT INTO post_comments (post_id, user_id, content)
         VALUES ($1, $2, $3)
         RETURNING *`,
        [postId, userId, commentText]
      );
      await pool.query(
        `UPDATE posts
         SET comments_count = COALESCE(comments_count, 0) + 1
         WHERE post_id = $1`,
        [postId]
      );
    } catch (pgErr) {
      if (pgErr.code !== '42P01') throw pgErr;
      insertedComment = {
        rows: [{ id: Date.now().toString(), post_id: postId, user_id: userId, content: commentText }]
      };
    }

    try {
      const postRes = await pool.query('SELECT post_id, user_id FROM posts WHERE post_id = $1', [postId]);
      if (postRes.rows.length > 0) {
        const [ownerRes, commenterRes] = await Promise.all([
          pool.query('SELECT id, full_name, email, preferred_language FROM users WHERE id = $1', [postRes.rows[0].user_id]),
          pool.query('SELECT id, full_name, email FROM users WHERE id = $1', [userId])
        ]);

        await notifyOnComment(pool, req, {
          post: { id: postId, user_id: postRes.rows[0].user_id },
          postOwner: ownerRes.rows[0] || null,
          commenter: commenterRes.rows[0] || { id: userId, full_name: req.user.email || 'User' },
          commentText
        });
      }
    } catch (notifErr) {
      console.warn('Comment notification skipped:', notifErr.message);
    }

    return res.status(201).json({
      success: true,
      comment: insertedComment.rows[0]
    });
  } catch (err) {
    console.error('Create Comment Error:', err.message);
    return res.status(500).json({ error: 'Server error adding comment.' });
  }
});

module.exports = router;