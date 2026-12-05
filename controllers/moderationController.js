const pool = require('../config/db');

function normalizeHandle(raw, fallbackEmail = '') {
  const clean = String(raw || '').trim();
  if (clean) return clean.startsWith('@') ? clean : `@${clean}`;
  if (fallbackEmail && fallbackEmail.includes('@')) {
    return `@${fallbackEmail.split('@')[0].replace(/[^a-zA-Z0-9_]/g, '_')}`;
  }
  return '@member';
}

async function safeAuditLog(category, summary, details = '') {
  try {
    await pool.query(
      `INSERT INTO admin_audit_logs (category, summary, details) VALUES ($1, $2, $3)`,
      [category, summary, details]
    );
  } catch (_) {
    // Ignore if admin_audit_logs table is not yet pushed
  }
}

// 1. Submit a Report against a User
exports.reportUser = async (req, res) => {
  try {
    const reporterId = req.user.id;
    const { reportedUserId, reason, description } = req.body;

    if (!reportedUserId) {
      return res.status(400).json({ error: 'reportedUserId is required.' });
    }

    if (String(reporterId) === String(reportedUserId)) {
      return res.status(400).json({ error: 'You cannot report yourself.' });
    }

    if (!reason || !String(reason).trim()) {
      return res.status(400).json({ error: 'Report reason is required.' });
    }

    const targetCheck = await pool.query('SELECT id FROM users WHERE id = $1', [reportedUserId]);
    if (targetCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Reported user not found.' });
    }

    const inserted = await pool.query(
      `INSERT INTO reports (reporter_id, reported_user_id, reason, description, status)
       VALUES ($1, $2, $3, $4, 'Pending')
       RETURNING *`,
      [
        reporterId,
        reportedUserId,
        String(reason).trim(),
        description ? String(description).trim() : ''
      ]
    );

    return res.status(201).json({
      success: true,
      report: inserted.rows[0],
      message: 'Report submitted successfully. Our moderation team will review it.'
    });
  } catch (err) {
    console.error('Report User Error:', err.message);
    return res.status(500).json({ error: 'Server error submitting report.' });
  }
};

// 2. Admin: Get All Pending / Moderation Reports
exports.getAdminReports = async (req, res) => {
  try {
    let result;
    try {
      result = await pool.query(
        `SELECT
          r.report_id,
          r.reason,
          r.description,
          r.status,
          r.created_at,
          reporter.id AS reporter_id,
          reporter.full_name AS reporter_name,
          reported.id AS reported_user_id,
          reported.full_name AS reported_user_name,
          reported.username AS reported_username,
          reported.email AS reported_email,
          reported.is_suspended
         FROM reports r
         JOIN users reporter ON r.reporter_id = reporter.id
         JOIN users reported ON r.reported_user_id = reported.id
         ORDER BY r.created_at DESC`
      );
    } catch (colErr) {
      if (colErr.code !== '42703') throw colErr;
      result = await pool.query(
        `SELECT
          r.report_id,
          r.reason,
          r.description,
          r.status,
          r.created_at,
          reporter.id AS reporter_id,
          reporter.full_name AS reporter_name,
          reported.id AS reported_user_id,
          reported.full_name AS reported_user_name,
          reported.email AS reported_email,
          reported.is_suspended
         FROM reports r
         JOIN users reporter ON r.reporter_id = reporter.id
         JOIN users reported ON r.reported_user_id = reported.id
         ORDER BY r.created_at DESC`
      );
    }

    const formattedReports = result.rows.map((r) => ({
      id: r.report_id,
      report_id: r.report_id,
      reportedUserId: r.reported_user_id,
      reportedUser: r.reported_user_name || 'Member',
      reportedHandle: normalizeHandle(r.reported_username, r.reported_email),
      category: r.reason || 'Community Report',
      reason: r.reason || '',
      description: r.description || '',
      reportedBy: r.reporter_name || 'Member',
      date: r.created_at ? new Date(r.created_at).toLocaleDateString() : '',
      created_at: r.created_at,
      status: r.status || 'Pending',
      is_suspended: Boolean(r.is_suspended)
    }));

    return res.status(200).json({
      success: true,
      count: formattedReports.length,
      reports: formattedReports
    });
  } catch (err) {
    console.error('Get Admin Reports Error:', err.message);
    return res.status(500).json({ error: 'Server error fetching reports.' });
  }
};

// 3. Admin: Suspend or Unsuspend a User
exports.toggleUserSuspension = async (req, res) => {
  try {
    const { userId, suspend, reason } = req.body;

    if (!userId) {
      return res.status(400).json({ error: 'userId is required.' });
    }

    const isSuspend = Boolean(suspend);
    const cleanReason = isSuspend ? (reason || 'Community guidelines violation') : null;

    let updated;
    try {
      updated = await pool.query(
        `UPDATE users
         SET is_suspended = $1, suspension_reason = $2
         WHERE id = $3
         RETURNING id, full_name, email, is_suspended`,
        [isSuspend, cleanReason, userId]
      );
    } catch (colErr) {
      if (colErr.code !== '42703') throw colErr;
      updated = await pool.query(
        `UPDATE users
         SET is_suspended = $1
         WHERE id = $2
         RETURNING id, full_name, email, is_suspended`,
        [isSuspend, userId]
      );
    }

    if (updated.rows.length === 0) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const userRow = updated.rows[0];
    const nextStatusLabel = isSuspend ? 'Suspended' : 'Active';

    try {
      await pool.query(
        `INSERT INTO notifications (user_id, title, message, type, is_read)
         VALUES ($1, $2, $3, 'warning', false)`,
        [
          userId,
          isSuspend ? 'Account Suspended by Admin' : 'Account Suspension Lifted',
          isSuspend
            ? `Your account has been suspended. Reason: ${cleanReason}`
            : 'Your account suspension has been lifted. Full access is restored.'
        ]
      );
    } catch (_) {}

    await safeAuditLog(
      'Account Status',
      `${nextStatusLabel} user ${userRow.full_name || userRow.email || userId}`,
      cleanReason || 'Suspension lifted'
    );

    return res.status(200).json({
      success: true,
      userId: userRow.id,
      is_suspended: Boolean(userRow.is_suspended),
      status: nextStatusLabel,
      message: isSuspend ? 'User successfully suspended.' : 'User suspension lifted.'
    });
  } catch (err) {
    console.error('Toggle Suspension Error:', err.message);
    return res.status(500).json({ error: 'Server error updating user suspension status.' });
  }
};