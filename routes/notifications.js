const express = require("express");
const router = express.Router();

function resolveDb(req) {
  return req.app.get("db") || req.db || global.db || null;
}

function resolveUserId(req) {
  return (
    (req.user && (req.user.id || req.user.userId)) ||
    req.query.userId ||
    (req.body && req.body.userId) ||
    null
  );
}

// GET /api/notifications?userId=...
router.get("/", async (req, res) => {
  try {
    const db = resolveDb(req);
    const userId = resolveUserId(req);
    if (!userId) {
      return res.status(400).json({ error: "userId is required" });
    }
    if (!db || typeof db.query !== "function") {
      return res.status(200).json({ notifications: [], unreadCount: 0 });
    }

    const result = await db.query(
      `SELECT id, user_id, actor_id, type, title, message, reference_id, is_read, created_at
       FROM notifications
       WHERE user_id = $1
       ORDER BY created_at DESC, id DESC
       LIMIT 100`,
      [String(userId)]
    );

    const notifications = result.rows || [];
    const unreadCount = notifications.filter((n) => !n.is_read).length;

    return res.status(200).json({ notifications, unreadCount });
  } catch (err) {
    console.error("GET /api/notifications error:", err);
    return res.status(500).json({ error: "Failed to load notifications" });
  }
});

// PATCH /api/notifications/read
router.patch("/read", async (req, res) => {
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

    return res.status(200).json({ success: true });
  } catch (err) {
    console.error("PATCH /api/notifications/read error:", err);
    return res.status(500).json({ error: "Failed to mark notifications as read" });
  }
});

module.exports = router;
