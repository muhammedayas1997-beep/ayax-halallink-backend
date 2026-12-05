const { createNotification } = require("../utils/notificationHelper");

function normalizeLangCode(rawLang) {
  if (!rawLang || typeof rawLang !== "string") return "ha";
  const primary = rawLang.split(",")[0].trim().toLowerCase();
  if (primary.startsWith("en")) return "en";
  if (primary.startsWith("ar")) return "ar";
  if (primary.startsWith("fr")) return "fr";
  if (primary.startsWith("ha")) return "ha";
  return primary.slice(0, 2) || "ha";
}

function getRequestLang(req, targetUser = null) {
  const raw =
    (targetUser && (targetUser.preferred_language || targetUser.language || targetUser.lang)) ||
    (req && req.body && (req.body.lang || req.body.language || req.body.preferredLanguage)) ||
    (req && req.headers && (req.headers["x-lang"] || req.headers["accept-language"])) ||
    "ha";

  return normalizeLangCode(raw);
}

async function safeCreateNotification(db, payload) {
  if (!db || !payload || !payload.userId) return null;
  try {
    return await createNotification(db, payload);
  } catch (err) {
    console.error("Notification helper error:", err.message);
    return null;
  }
}

async function notifyOnRegister(db, req, newUser) {
  if (!newUser || !newUser.id) return null;
  return safeCreateNotification(db, {
    userId: newUser.id,
    type: "welcome",
    lang: getRequestLang(req, newUser),
    referenceId: newUser.id
  });
}

async function notifyOnLike(db, req, { post, postOwner, liker }) {
  if (!post || !liker || String(post.user_id) === String(liker.id)) return null;
  return safeCreateNotification(db, {
    userId: post.user_id,
    actorId: liker.id,
    type: "like",
    lang: getRequestLang(req, postOwner),
    actorName: liker.name || liker.full_name || liker.username || "User",
    referenceId: post.id
  });
}

async function notifyOnComment(db, req, { post, postOwner, commenter, commentText }) {
  if (!post || !commenter || String(post.user_id) === String(commenter.id)) return null;
  return safeCreateNotification(db, {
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
  if (!targetId || !sender || String(targetId) === String(sender.id)) return null;
  return safeCreateNotification(db, {
    userId: targetId,
    actorId: sender.id,
    type: "message",
    lang: getRequestLang(req, receiver),
    actorName: sender.name || sender.full_name || sender.username || "User",
    preview: String(messageText || "").slice(0, 100),
    referenceId: conversationId || sender.id
  });
}

// Sabon helper: Saƙon an biya ku kuɗi (Paid) a banki
async function notifyOnBankPaid(db, req, { user, amount, currency = "USD", bankName, accountNumber, txRef, withdrawalId }) {
  const userId = user && user.id;
  if (!userId) return null;

  const formattedAmount = Number(amount || 0).toLocaleString();
  const refText = txRef ? ` (Ref: ${txRef})` : "";
  const bankText = bankName || accountNumber
    ? ` zuwa ${bankName || "Bank"} • ${accountNumber || "Account"}`
    : "";
  const previewText = `An biya ku ${formattedAmount} ${currency} (Paid)${bankText}${refText}.`;

  return safeCreateNotification(db, {
    userId,
    type: "payment",
    lang: getRequestLang(req, user),
    actorName: "HalalMate Payout Desk",
    preview: previewText.slice(0, 140),
    referenceId: withdrawalId || txRef || userId
  });
}

// Sabon helper: Saƙon ƙara bonus points daga Admin
async function notifyOnPointsGrant(db, req, { user, pointsAdded, newBalance, reason }) {
  const userId = user && user.id;
  if (!userId) return null;

  const ptsNum = Number(pointsAdded || 0);
  const balancePart = newBalance !== undefined && newBalance !== null
    ? ` • Sabon balance: ${Number(newBalance).toLocaleString()} pts`
    : "";
  const reasonPart = reason ? ` (${reason})` : "";

  return safeCreateNotification(db, {
    userId,
    type: "points",
    lang: getRequestLang(req, user),
    actorName: "Master Admin",
    preview: `+${ptsNum.toLocaleString()} pts${reasonPart}${balancePart}`.slice(0, 140),
    referenceId: userId
  });
}

// Sabon helper: Saƙon dakatarwa ko dawo da asusun
async function notifyOnModeration(db, req, { user, suspended, reason }) {
  const userId = user && user.id;
  if (!userId) return null;

  const statusText = suspended
    ? `Account suspended${reason ? `: ${reason}` : "."}`
    : "Account suspension lifted.";

  return safeCreateNotification(db, {
    userId,
    type: "warning",
    lang: getRequestLang(req, user),
    actorName: "Moderation Team",
    preview: statusText.slice(0, 140),
    referenceId: userId
  });
}

module.exports = {
  normalizeLangCode,
  getRequestLang,
  notifyOnRegister,
  notifyOnLike,
  notifyOnComment,
  notifyOnMessage,
  notifyOnBankPaid,
  notifyOnPointsGrant,
  notifyOnModeration
};