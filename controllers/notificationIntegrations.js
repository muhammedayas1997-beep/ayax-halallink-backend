const { createNotification } = require("../utils/notificationHelper");

function getRequestLang(req, targetUser = null) {
  return (
    (targetUser && (targetUser.language || targetUser.lang)) ||
    (req && req.body && (req.body.lang || req.body.language)) ||
    (req && req.headers && (req.headers["x-lang"] || req.headers["accept-language"])) ||
    "ha"
  );
}

async function notifyOnRegister(db, req, newUser) {
  if (!db || !newUser || !newUser.id) return null;
  return createNotification(db, {
    userId: newUser.id,
    type: "welcome",
    lang: getRequestLang(req, newUser),
    referenceId: newUser.id
  });
}

async function notifyOnLike(db, req, { post, postOwner, liker }) {
  if (!db || !post || !liker || String(post.user_id) === String(liker.id)) return null;
  return createNotification(db, {
    userId: post.user_id,
    actorId: liker.id,
    type: "like",
    lang: getRequestLang(req, postOwner),
    actorName: liker.name || liker.full_name || liker.username || "User",
    referenceId: post.id
  });
}

async function notifyOnComment(db, req, { post, postOwner, commenter, commentText }) {
  if (!db || !post || !commenter || String(post.user_id) === String(commenter.id)) return null;
  return createNotification(db, {
    userId: post.user_id,
    actorId: commenter.id,
    type: "comment",
    lang: getRequestLang(req, postOwner),
    actorName: commenter.name || commenter.full_name || commenter.username || "User",
    preview: String(commentText || "").slice(0, 60),
    referenceId: post.id
  });
}

async function notifyOnMessage(db, req, { sender, receiver, receiverId, messageText, conversationId }) {
  const targetId = receiverId || (receiver && receiver.id);
  if (!db || !targetId || !sender || String(targetId) === String(sender.id)) return null;
  return createNotification(db, {
    userId: targetId,
    actorId: sender.id,
    type: "message",
    lang: getRequestLang(req, receiver),
    actorName: sender.name || sender.full_name || sender.username || "User",
    preview: String(messageText || "").slice(0, 100),
    referenceId: conversationId || sender.id
  });
}

module.exports = {
  getRequestLang,
  notifyOnRegister,
  notifyOnLike,
  notifyOnComment,
  notifyOnMessage
};
