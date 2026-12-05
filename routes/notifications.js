const express = require("express");
const router = express.Router();

let authMiddleware = null;
try {
  authMiddleware = require("../middleware/authMiddleware");
} catch (_) {
  // Optional if mounted directly or without middleware
}

function resolveDb(req) {
  return (
    req.app.get("db") ||
    req.db ||
    global.db ||
    require("../config/db") ||
    null
  );
}

function resolveUserId(req) {
  return (
    (req.user && (req.user.id || req.user.userId)) ||
    (req.query && req.query.userId) ||
    (req.body && req.body.userId) ||
    null
  );
}

function optionalAuth(req, res, next) {
  const authHeader = req.headers && req.headers.authorization;
  if (typeof authMiddleware === "function" && authHeader && authHeader.startsWith("Bearer ")) {
    return authMiddleware(req, res, next);
  }
  return next();
}

// GET /api/notifications?userId=...
router.get("/", optionalAuth, async (req, res) => {
  try {
    const db = resolveDb(req);
    const userId = resolveUserId(req);

    if (!userId) {
      return res.status(400).json({ error: "userId is required" });
    }

    if (!db || typeof db.query !== "function") {
      return res.status(200).json({ notifications: [], unreadCount: 0 });
    }

    let result;
    try {
      result = await db.query(
        `SELECT id, user_id, actor_id, type, title, message, reference_id, is_read, created_at
         FROM notifications
         WHERE user_id = $1
         ORDER BY created_at DESC NULLS LAST, id DESC
         LIMIT 100`,
        [String(userId)]
      );
    } catch (pgErr) {
      if (pgErr.code !== "22P02" && pgErr.code !== "42703") throw pgErr;
      result = await db.query(
        `SELECT *
         FROM notifications
         WHERE user_id::text = $1
         ORDER BY created_at DESC NULLS LAST
         LIMIT 100`,
        [String(userId)]
      );
    }

    const notifications = (result.rows || []).map((n) => ({
      ...n,
      is_read: Boolean(n.is_read)
    }));
    const unreadCount = notifications.filter((n) => !n.is_read).length;

    return res.status(200).json({ success: true, notifications, unreadCount });
  } catch (err) {
    console.error("GET /api/notifications error:", err.message);
    return res.status(500).json({ error: "Failed to load notifications" });
  }
});

// PATCH /api/notifications/read
router.patch("/read", optionalAuth, async (req, res) => {
  try {
    const db = resolveDb(req);
    const userId = resolveUserId(req);
    const notificationId = req.body && req.body.id ? req.body.id : null;

    if (!userId) {
      return res.status(400).json({ error: "userId is required" });
    }

    if (!db || typeof db.query !== "function") {
      return res.status(200).json({ success: true });
    }

    try {
      if (notificationId) {
        await db.query(
          `UPDATE notifications SET is_read = TRUE WHERE id = $1 AND user_id = $2`,
          [notificationId, String(userId)]
        );
      } else {
        await db.query(
          `UPDATE notifications SET is_read = TRUE WHERE user_id = $1`,
          [String(userId)]
        );
      }
    } catch (pgErr) {
      if (pgErr.code !== "22P02") throw pgErr;
      if (notificationId) {
        await db.query(
          `UPDATE notifications SET is_read = TRUE WHERE id::text = $1 AND user_id::text = $2`,
          [String(notificationId), String(userId)]
        );
      } else {
        await db.query(
          `UPDATE notifications SET is_read = TRUE WHERE user_id::text = $1`,
          [String(userId)]
        );
      }
    }

    return res.status(200).json({ success: true });
  } catch (err) {
    console.error("PATCH /api/notifications/read error:", err.message);
    return res.status(500).json({ error: "Failed to mark notifications as read" });
  }
});

// DELETE /api/notifications?userId=...&id=...
router.delete("/", optionalAuth, async (req, res) => {
  try {
    const db = resolveDb(req);
    const userId = resolveUserId(req);
    const notificationId = (req.query && req.query.id) || (req.body && req.body.id) || null;

    if (!userId) {
      return res.status(400).json({ error: "userId is required" });
    }

    if (!db || typeof db.query !== "function") {
      return res.status(200).json({ success: true });
    }

    if (notificationId) {
      await db.query(
        `DELETE FROM notifications WHERE id::text = $1 AND user_id::text = $2`,
        [String(notificationId), String(userId)]
      );
    } else {
      await db.query(
        `DELETE FROM notifications WHERE user_id::text = $1`,
        [String(userId)]
      );
    }

    return res.status(200).json({ success: true });
  } catch (err) {
    console.error("DELETE /api/notifications error:", err.message);
    return res.status(500).json({ error: "Failed to delete notifications" });
  }
});

module.exports = router;