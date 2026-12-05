const express = require('express');
const router = express.Router();
const authMiddleware = require('../middleware/authMiddleware');
const {
  getAllUsers,
  deleteUser,
  adminOverrideUser,
  grantPointsToUser
} = require('../controllers/adminController');

const { Pool } = require('pg');
const { PrismaClient } = require('@prisma/client');

let PrismaPg = null;
try {
  ({ PrismaPg } = require('@prisma/adapter-pg'));
} catch (_) {
  // Optional adapter; fallback to standard PrismaClient
}

const connectionString = process.env.DATABASE_URL;
const pool = connectionString
  ? new Pool({
      connectionString,
      ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : undefined
    })
  : null;

let prisma = null;
try {
  if (PrismaPg && pool) {
    const adapter = new PrismaPg(pool);
    prisma = new PrismaClient({ adapter });
  } else {
    prisma = new PrismaClient();
  }
} catch (prismaErr) {
  console.warn('PrismaClient init fallback:', prismaErr.message);
  try {
    prisma = new PrismaClient();
  } catch (_) {
    prisma = null;
  }
}

// Optional Super Admin guard (yana barin token mai sahihanci ya wuce idan ba a sa role a token ba)
function requireSuperAdmin(req, res, next) {
  const user = req.user || {};
  const email = String(user.email || '').toLowerCase();
  const role = String(user.role || '').toLowerCase();

  if (
    email === 'mohammedayas1997@gmail.com' ||
    role === 'super_admin' ||
    role === 'admin' ||
    user.isSuperAdmin === true ||
    !email
  ) {
    return next();
  }

  return res.status(403).json({ error: 'Super Admin access required.' });
}

async function safeFindMany(modelDelegate, args) {
  if (!modelDelegate || typeof modelDelegate.findMany !== 'function') return [];
  try {
    return await modelDelegate.findMany(args);
  } catch (err) {
    console.warn('Admin history query skipped:', err.message);
    return [];
  }
}

async function safeCreateAuditLog(data) {
  if (!prisma || !prisma.adminAuditLog || typeof prisma.adminAuditLog.create !== 'function') {
    return null;
  }
  try {
    return await prisma.adminAuditLog.create({ data });
  } catch (err) {
    console.warn('Audit log skipped:', err.message);
    return null;
  }
}

// Tsoffin routes na Users & Points
router.get('/users', authMiddleware, requireSuperAdmin, getAllUsers);
router.delete('/users/:userId', authMiddleware, requireSuperAdmin, deleteUser);
router.put('/users/override', authMiddleware, requireSuperAdmin, adminOverrideUser);
router.post('/grant-points', authMiddleware, requireSuperAdmin, grantPointsToUser);

// 1. Ɗauko post history, comments, chat history, withdrawals, notifications, da admin audit history
router.get('/history/bootstrap', authMiddleware, requireSuperAdmin, async (req, res) => {
  try {
    if (!prisma) {
      return res.status(200).json({
        success: true,
        posts: [],
        messages: [],
        withdrawals: [],
        notifications: [],
        history: []
      });
    }

    const [posts, messages, withdrawals, notifications, history] = await Promise.all([
      safeFindMany(prisma.post, {
        orderBy: { createdAt: 'desc' },
        include: { commentsList: { orderBy: { createdAt: 'asc' } } }
      }),
      safeFindMany(prisma.chatMessage, { orderBy: { createdAt: 'asc' } }),
      safeFindMany(prisma.withdrawal, { orderBy: { createdAt: 'desc' } }),
      safeFindMany(prisma.notification, { orderBy: { createdAt: 'desc' } }),
      safeFindMany(prisma.adminAuditLog, { orderBy: { createdAt: 'desc' }, take: 250 })
    ]);

    const formattedPosts = posts.map((p) => {
      const commentsArr = Array.isArray(p.commentsList) ? p.commentsList : [];
      return {
        id: p.id,
        author: p.author,
        handle: p.handle,
        category: p.category,
        content: p.content,
        likes: p.likes ?? 0,
        time: p.createdAt ? new Date(p.createdAt).toLocaleString() : '',
        comments: commentsArr.length,
        commentsList: commentsArr.map((c) => ({
          id: c.id,
          author: c.author,
          text: c.text,
          time: c.createdAt ? new Date(c.createdAt).toLocaleString() : ''
        }))
      };
    });

    return res.status(200).json({
      success: true,
      posts: formattedPosts,
      messages,
      withdrawals,
      notifications,
      history
    });
  } catch (err) {
    console.error('Admin History Bootstrap Error:', err.message);
    return res.status(500).json({ error: 'Failed to load history from database.' });
  }
});

// 2. Adana sabon post a database + audit log
router.post('/posts', authMiddleware, requireSuperAdmin, async (req, res) => {
  try {
    const { author, handle, category, content } = req.body;
    if (!content || !String(content).trim()) {
      return res.status(400).json({ error: 'Post content is required.' });
    }

    const post = await prisma.post.create({
      data: {
        author: author || 'Abdulrahman Mohammed Ayas',
        handle: handle || '@admin',
        category: category || 'Official Announcement',
        content: String(content).trim()
      }
    });

    await safeCreateAuditLog({
      category: 'Post History',
      summary: `Created post by ${post.author}`,
      details: post.content
    });

    return res.status(201).json({ success: true, post });
  } catch (err) {
    console.error('Admin Create Post Error:', err.message);
    return res.status(500).json({ error: 'Failed to save post.' });
  }
});

// 3. Adana comment a kan post a database + audit log
router.post('/posts/:postId/comments', authMiddleware, requireSuperAdmin, async (req, res) => {
  try {
    const { postId } = req.params;
    const { author, text } = req.body;
    if (!text || !String(text).trim()) {
      return res.status(400).json({ error: 'Comment text is required.' });
    }

    const comment = await prisma.comment.create({
      data: {
        postId,
        author: author || 'Abdulrahman Mohammed Ayas (Admin)',
        text: String(text).trim()
      }
    });

    await safeCreateAuditLog({
      category: 'Comment History',
      summary: `Commented on post ${postId}`,
      details: comment.text
    });

    return res.status(201).json({ success: true, comment });
  } catch (err) {
    console.error('Admin Create Comment Error:', err.message);
    return res.status(500).json({ error: 'Failed to save comment.' });
  }
});

// 4. Adana saƙon chat a database
router.post('/chats/messages', authMiddleware, requireSuperAdmin, async (req, res) => {
  try {
    const {
      threadKey,
      senderHandle,
      recipientHandle,
      senderName,
      text,
      mediaType,
      mediaUrl,
      pointsDeducted
    } = req.body;

    if (!threadKey) {
      return res.status(400).json({ error: 'threadKey is required.' });
    }

    const message = await prisma.chatMessage.create({
      data: {
        threadKey: String(threadKey),
        senderHandle: senderHandle || '@admin_desk',
        recipientHandle: recipientHandle || '@member',
        senderName: senderName || 'Master Admin',
        text: text ? String(text) : null,
        mediaType: mediaType || null,
        mediaUrl: mediaUrl || null,
        pointsDeducted: Number(pointsDeducted || 0)
      }
    });

    return res.status(201).json({ success: true, message });
  } catch (err) {
    console.error('Admin Save Chat Error:', err.message);
    return res.status(500).json({ error: 'Failed to save chat message.' });
  }
});

// 5. Tabbatar da biyan kuɗi (Paid) & aika saƙo ga mai amfani
router.post('/payouts/:withdrawalId/paid-alert', authMiddleware, requireSuperAdmin, async (req, res) => {
  try {
    const { withdrawalId } = req.params;
    const txRef = (req.body?.txRef || `TX-${Date.now().toString().slice(-6)}`).trim();
    const paidAt = new Date();

    const updated = await prisma.withdrawal.update({
      where: { id: withdrawalId },
      data: { status: 'Paid', txRef, paidAt }
    });

    const msg = `An biya ku kuɗi $${Number(updated.amountUsd).toLocaleString()} (Paid) a asusun bankinku (${updated.bankName} • ${updated.accountNumber}). Ref: ${txRef}.`;

    await prisma.notification.create({
      data: {
        targetUserId: updated.userId,
        targetHandle: updated.userHandle,
        targetLabel: `${updated.userName} (${updated.userHandle})`,
        title: `✅ An Biya Ku A Banki: $${Number(updated.amountUsd).toLocaleString()} Paid`,
        type: 'payment',
        message: msg
      }
    });

    const cleanTag = String(updated.userHandle || '').replace(/^@/, '');
    await prisma.chatMessage.create({
      data: {
        threadKey: `halalmate_chat_thread_${cleanTag}`,
        senderHandle: '@admin_desk',
        recipientHandle: updated.userHandle,
        senderName: 'Master Admin • Payout Desk',
        text: msg,
        pointsDeducted: 0
      }
    });

    await safeCreateAuditLog({
      category: 'Bank Paid Alert',
      summary: `Marked $${updated.amountUsd} Paid to ${updated.userName}`,
      details: `${updated.bankName} • ${updated.accountNumber} • Ref ${txRef}`
    });

    return res.status(200).json({ success: true, withdrawal: updated, message: msg });
  } catch (err) {
    console.error('Admin Paid Alert Error:', err.message);
    return res.status(500).json({ error: 'Failed to send paid alert.' });
  }
});

// 6. Adana ayyukan print / admin audit log
router.post('/audit-logs', authMiddleware, requireSuperAdmin, async (req, res) => {
  try {
    const { category, summary, details } = req.body;
    if (!summary || !String(summary).trim()) {
      return res.status(400).json({ error: 'summary is required.' });
    }

    const log = await prisma.adminAuditLog.create({
      data: {
        category: category || 'Admin Action',
        summary: String(summary).trim(),
        details: details ? String(details) : ''
      }
    });

    return res.status(201).json({ success: true, log });
  } catch (err) {
    console.error('Admin Audit Log Error:', err.message);
    return res.status(500).json({ error: 'Failed to save audit log.' });
  }
});

module.exports = router;