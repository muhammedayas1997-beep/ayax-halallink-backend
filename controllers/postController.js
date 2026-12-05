const pool = require('../config/db');
const { notifyOnLike } = require('../services/notificationService');

function normalizeHandle(raw, fallbackEmail = '', fallbackName = '') {
  const clean = String(raw || '').trim();
  if (clean) return clean.startsWith('@') ? clean : `@${clean}`;
  if (fallbackEmail && fallbackEmail.includes('@')) {
    return `@${fallbackEmail.split('@')[0].replace(/[^a-zA-Z0-9_]/g, '_')}`;
  }
  if (fallbackName) {
    return `@${fallbackName.toLowerCase().replace(/[^a-z0-9_]/g, '_')}`;
  }
  return '@member';
}

// 1. Create a New Post
exports.createPost = async (req, res) => {
  try {
    const userId = req.user.id;
    const { content, mediaUrl } = req.body;

    const cleanContent = content ? String(content).trim() : '';
    const cleanMedia = mediaUrl ? String(mediaUrl).trim() : null;

    if (!cleanContent && !cleanMedia) {
      return res.status(400).json({ error: 'Post content or media is required.' });
    }

    const newPost = await pool.query(
      `INSERT INTO posts (user_id, content, media_url)
       VALUES ($1, $2, $3)
       RETURNING *`,
      [userId, cleanContent, cleanMedia]
    );

    const row = newPost.rows[0];
    const postId = row.post_id || row.id;

    return res.status(201).json({
      success: true,
      message: 'Post published successfully!',
      post: {
        ...row,
        id: postId,
        post_id: postId,
        likes: Number(row.likes_count ?? 0) || 0,
        comments: Number(row.comments_count ?? 0) || 0
      }
    });
  } catch (err) {
    console.error('Create Post Error:', err.message);
    return res.status(500).json({ error: 'Server error creating post.' });
  }
};

// 2. Fetch Community Feed
exports.getFeed = async (req, res) => {
  try {
    let result;
    try {
      result = await pool.query(
        `SELECT
          p.post_id,
          p.content,
          p.media_url,
          COALESCE(p.likes_count, 0) AS likes_count,
          COALESCE(p.comments_count, 0) AS comments_count,
          p.created_at,
          u.id AS user_id,
          u.full_name,
          u.username,
          u.email,
          u.is_verified,
          pr.photo_url AS profile_photo,
          pr.country,
          pr.city
         FROM posts p
         JOIN users u ON p.user_id = u.id
         LEFT JOIN profiles pr ON u.id = pr.user_id
         WHERE COALESCE(u.is_suspended, false) = false
         ORDER BY p.created_at DESC
         LIMIT 50`
      );
    } catch (colErr) {
      if (colErr.code !== '42703') throw colErr;
      result = await pool.query(
        `SELECT
          p.post_id,
          p.content,
          p.media_url,
          COALESCE(p.likes_count, 0) AS likes_count,
          COALESCE(p.comments_count, 0) AS comments_count,
          p.created_at,
          u.id AS user_id,
          u.full_name,
          u.email,
          u.is_verified,
          pr.photo_url AS profile_photo,
          pr.country,
          pr.city
         FROM posts p
         JOIN users u ON p.user_id = u.id
         LEFT JOIN profiles pr ON u.id = pr.user_id
         ORDER BY p.created_at DESC
         LIMIT 50`
      );
    }

    const formattedPosts = result.rows.map((p) => {
      const postId = p.post_id || p.id;
      const authorName = p.full_name || 'HalalMate Member';
      return {
        id: postId,
        post_id: postId,
        user_id: p.user_id,
        author: authorName,
        full_name: authorName,
        handle: normalizeHandle(p.username, p.email, authorName),
        content: p.content || '',
        media_url: p.media_url || null,
        likes: Number(p.likes_count ?? 0) || 0,
        likes_count: Number(p.likes_count ?? 0) || 0,
        comments: Number(p.comments_count ?? 0) || 0,
        comments_count: Number(p.comments_count ?? 0) || 0,
        is_verified: Boolean(p.is_verified),
        profile_photo: p.profile_photo || null,
        country: p.country || null,
        city: p.city || null,
        created_at: p.created_at
      };
    });

    return res.status(200).json({
      success: true,
      count: formattedPosts.length,
      posts: formattedPosts
    });
  } catch (err) {
    console.error('Get Feed Error:', err.message);
    return res.status(500).json({ error: 'Server error fetching feed.' });
  }
};

// 3. Like / Unlike Post
exports.toggleLike = async (req, res) => {
  try {
    const userId = req.user.id;
    const { postId } = req.body;

    if (!postId) {
      return res.status(400).json({ error: 'postId is required.' });
    }

    const postRes = await pool.query(
      'SELECT post_id, user_id, content, likes_count FROM posts WHERE post_id = $1',
      [postId]
    );

    if (postRes.rows.length === 0) {
      return res.status(404).json({ error: 'Post not found.' });
    }

    const postRow = postRes.rows[0];
    const existingLike = await pool.query(
      'SELECT id FROM post_likes WHERE post_id = $1 AND user_id = $2',
      [postId, userId]
    );

    if (existingLike.rows.length > 0) {
      await pool.query(
        'DELETE FROM post_likes WHERE post_id = $1 AND user_id = $2',
        [postId, userId]
      );

      const updatedPost = await pool.query(
        `UPDATE posts
         SET likes_count = GREATEST(COALESCE(likes_count, 0) - 1, 0)
         WHERE post_id = $1
         RETURNING likes_count`,
        [postId]
      );

      const likesCount = Number(updatedPost.rows[0]?.likes_count ?? 0);
      return res.status(200).json({
        success: true,
        liked: false,
        likes: likesCount,
        likes_count: likesCount
      });
    }

    await pool.query(
      'INSERT INTO post_likes (post_id, user_id) VALUES ($1, $2)',
      [postId, userId]
    );

    const updatedPost = await pool.query(
      `UPDATE posts
       SET likes_count = COALESCE(likes_count, 0) + 1
       WHERE post_id = $1
       RETURNING likes_count`,
      [postId]
    );

    const likesCount = Number(updatedPost.rows[0]?.likes_count ?? 0);

    // Send notification to post owner if liker is another user
    try {
      const [ownerRes, likerRes] = await Promise.all([
        pool.query('SELECT id, full_name, email, preferred_language FROM users WHERE id = $1', [postRow.user_id]),
        pool.query('SELECT id, full_name, email FROM users WHERE id = $1', [userId])
      ]);

      await notifyOnLike(pool, req, {
        post: { id: postId, user_id: postRow.user_id },
        postOwner: ownerRes.rows[0] || null,
        liker: likerRes.rows[0] || { id: userId, full_name: req.user.email || 'User' }
      });
    } catch (notifErr) {
      console.warn('Like notification skipped:', notifErr.message);
    }

    return res.status(200).json({
      success: true,
      liked: true,
      likes: likesCount,
      likes_count: likesCount
    });
  } catch (err) {
    console.error('Toggle Like Error:', err.message);
    return res.status(500).json({ error: 'Server error toggling like.' });
  }
};