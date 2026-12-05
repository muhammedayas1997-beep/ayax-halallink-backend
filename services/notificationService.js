const pool = require('../config/db');
const { translateMessage } = require('./translationService');

async function insertNotificationRow(db, payload) {
  const client = db && typeof db.query === 'function' ? db : pool;

  const {
    userId,
    actorId = null,
    type = 'general',
    title = 'HalalMate Notification',
    message = '',
    referenceId = null,
    targetHandle = null,
    targetLabel = null
  } = payload;

  if (!userId) return null;

  try {
    const res = await client.query(
      `INSERT INTO notifications (user_id, actor_id, type, title, message, reference_id, is_read)
       VALUES ($1, $2, $3, $4, $5, $6, FALSE)
       RETURNING *`,
      [String(userId), actorId ? String(actorId) : null, type, title, message, referenceId ? String(referenceId) : null]
    );
    return res.rows[0] || null;
  } catch (err) {
    if (err.code !== '42703' && err.code !== '22P02') {
      console.warn('Notification insert fallback:', err.message);
      return null;
    }

    try {
      const fallbackRes = await client.query(
        `INSERT INTO notifications (target_user_id, target_handle, target_label, title, type, message, is_read)
         VALUES ($1, $2, $3, $4, $5, $6, FALSE)
         RETURNING *`,
        [String(userId), targetHandle, targetLabel, title, type, message]
      );
      return fallbackRes.rows[0] || null;
    } catch (fallbackErr) {
      console.warn('Notification fallback skipped:', fallbackErr.message);
      return null;
    }
  }
}

async function resolveTranslatedTitleAndMessage(title, message, recipient) {
  const lang = recipient && recipient.preferred_language ? String(recipient.preferred_language).trim() : '';
  if (!lang || lang.toLowerCase().startsWith('en')) {
    return { title, message };
  }

  try {
    const [tTitle, tMsg] = await Promise.all([
      translateMessage(title, lang),
      translateMessage(message, lang)
    ]);
    return {
      title: tTitle || title,
      message: tMsg || message
    };
  } catch (_) {
    return { title, message };
  }
}

// 1. Notification lokacin da aka yi Like a Post
exports.notifyOnLike = async (db, req, { post, postOwner, liker }) => {
  if (!post || !post.user_id || !liker || String(post.user_id) === String(liker.id)) {
    return null;
  }

  const likerName = liker.full_name || liker.email || 'A HalalMate member';
  const rawTitle = 'New Like on Your Post';
  const rawMessage = `${likerName} liked your post.`;

  const { title, message } = await resolveTranslatedTitleAndMessage(rawTitle, rawMessage, postOwner);

  return insertNotificationRow(db, {
    userId: post.user_id,
    actorId: liker.id,
    type: 'like',
    title,
    message,
    referenceId: post.id || post.post_id || null
  });
};

// 2. Notification lokacin da aka yi Comment a Post
exports.notifyOnComment = async (db, req, { post, postOwner, commenter, commentText }) => {
  if (!post || !post.user_id || !commenter || String(post.user_id) === String(commenter.id)) {
    return null;
  }

  const commenterName = commenter.full_name || commenter.email || 'A HalalMate member';
  const snippet = commentText ? `: "${String(commentText).slice(0, 80)}"` : '.';
  const rawTitle = 'New Comment on Your Post';
  const rawMessage = `${commenterName} commented on your post${snippet}`;

  const { title, message } = await resolveTranslatedTitleAndMessage(rawTitle, rawMessage, postOwner);

  return insertNotificationRow(db, {
    userId: post.user_id,
    actorId: commenter.id,
    type: 'comment',
    title,
    message,
    referenceId: post.id || post.post_id || null
  });
};

// 3. Notification na Payout / Withdrawal
exports.notifyOnPayout = async (db, { userId, amount, status = 'Paid', reference = '' }) => {
  if (!userId) return null;
  const title = status === 'Paid' ? 'Payout Completed' : `Withdrawal ${status}`;
  const message = reference
    ? `Your withdrawal of ${amount} is marked ${status} (Ref: ${reference}).`
    : `Your withdrawal of ${amount} is marked ${status}.`;

  return insertNotificationRow(db, {
    userId,
    type: 'payment',
    title,
    message,
    referenceId: reference || null
  });
};

// 4. Notification na Moderation / Account Status
exports.notifyOnModeration = async (db, { userId, action = 'updated', reason = '' }) => {
  if (!userId) return null;
  const title = 'Account Moderation Update';
  const message = reason
    ? `Your account status was ${action}. Reason: ${reason}`
    : `Your account status was ${action}.`;

  return insertNotificationRow(db, {
    userId,
    type: 'moderation',
    title,
    message
  });
};