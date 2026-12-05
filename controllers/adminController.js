const pool = require('../config/db');

function normalizeHandle(raw, fallbackEmail = '') {
  const clean = String(raw || '').trim();
  if (clean) return clean.startsWith('@') ? clean : `@${clean}`;
  if (fallbackEmail && fallbackEmail.includes('@')) {
    return `@${fallbackEmail.split('@')[0].replace(/[^a-zA-Z0-9_]/g, '_')}`;
  }
  return '@member';
}

function formatAdminUserRow(row) {
  const isSuspended = Boolean(row.is_suspended);
  const pts = Number(row.points_balance ?? row.points ?? 0) || 0;
  const fullName = row.full_name || row.name || 'HalalMate Member';
  const handle = normalizeHandle(row.username, row.email);

  return {
    id: row.id,
    name: fullName,
    full_name: fullName,
    username: handle,
    email: row.email || 'N/A',
    phone: row.phone || row.phone_number || 'N/A',
    country: row.country || 'Nigeria',
    city: row.city || '',
    age: row.age ?? null,
    bio: row.bio || 'Registered HalalMate user.',
    gender: row.gender || null,
    points: pts,
    points_balance: pts,
    is_verified: Boolean(row.is_verified),
    is_suspended: isSuspended,
    status: isSuspended ? 'Suspended' : 'Active',
    bankName: row.bank_name || 'N/A',
    bank_name: row.bank_name || 'N/A',
    accountNumber: row.account_number || 'N/A',
    account_number: row.account_number || 'N/A',
    created_at: row.created_at,
    joined: row.created_at ? new Date(row.created_at).toISOString().slice(0, 10) : ''
  };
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

// 1. Fetch All Registered Users for Admin Dashboard
exports.getAllUsers = async (req, res) => {
  try {
    let result;
    try {
      result = await pool.query(
        `SELECT 
          u.id,
          u.full_name,
          u.username,
          u.email,
          u.phone_number,
          u.gender,
          u.points_balance,
          u.is_verified,
          u.is_suspended,
          u.bank_name,
          u.account_number,
          u.created_at,
          p.country,
          p.city,
          p.age,
          p.bio
         FROM users u
         LEFT JOIN profiles p ON u.id = p.user_id
         ORDER BY u.created_at DESC`
      );
    } catch (innerErr) {
      if (innerErr.code !== '42703') throw innerErr;
      result = await pool.query(
        `SELECT 
          u.id,
          u.full_name,
          u.email,
          u.gender,
          u.points_balance,
          u.is_verified,
          u.is_suspended,
          u.created_at,
          p.country,
          p.city,
          p.age
         FROM users u
         LEFT JOIN profiles p ON u.id = p.user_id
         ORDER BY u.created_at DESC`
      );
    }

    const formattedUsers = result.rows.map(formatAdminUserRow);

    return res.status(200).json({
      success: true,
      count: formattedUsers.length,
      users: formattedUsers
    });
  } catch (err) {
    console.error('Admin Get Users Error:', err.message);
    return res.status(500).json({ error: 'Server error fetching users list.' });
  }
};

// 2. Admin: Delete a User
exports.deleteUser = async (req, res) => {
  try {
    const { userId } = req.params;

    const result = await pool.query(
      'DELETE FROM users WHERE id = $1 RETURNING id, full_name, email',
      [userId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const deleted = result.rows[0];
    await safeAuditLog(
      'User Deleted',
      `Deleted user ${deleted.full_name || deleted.email || userId}`,
      `User ID: ${userId}`
    );

    return res.status(200).json({
      success: true,
      deletedId: deleted.id,
      message: 'User deleted successfully by Admin.'
    });
  } catch (err) {
    console.error('Admin Delete User Error:', err.message);
    return res.status(500).json({ error: 'Server error deleting user.' });
  }
};

// 3. Admin: Override / Update User Points Balance or Status
exports.adminOverrideUser = async (req, res) => {
  try {
    const { userId, pointsBalance, points, isSuspended, status } = req.body;

    if (!userId) {
      return res.status(400).json({ error: 'userId is required.' });
    }

    const rawPts = pointsBalance ?? points;
    const nextPoints =
      rawPts !== undefined && rawPts !== null && rawPts !== ''
        ? Math.max(0, Number(rawPts))
        : null;

    let nextSuspended = null;
    if (typeof isSuspended === 'boolean') {
      nextSuspended = isSuspended;
    } else if (typeof status === 'string') {
      nextSuspended = status.toLowerCase() === 'suspended';
    }

    const updated = await pool.query(
      `UPDATE users
       SET points_balance = COALESCE($1, points_balance),
           is_suspended = COALESCE($2, is_suspended)
       WHERE id = $3
       RETURNING id, full_name, email, points_balance, is_suspended`,
      [nextPoints, nextSuspended, userId]
    );

    if (updated.rows.length === 0) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const row = updated.rows[0];
    await safeAuditLog(
      'Admin Override',
      `Updated ${row.full_name || row.email || userId}`,
      `Points: ${row.points_balance} • Status: ${row.is_suspended ? 'Suspended' : 'Active'}`
    );

    return res.status(200).json({
      success: true,
      message: 'User record updated successfully via Admin override.',
      user: formatAdminUserRow(row)
    });
  } catch (err) {
    console.error('Admin Override Error:', err.message);
    return res.status(500).json({ error: 'Server error performing admin override.' });
  }
};

// 4. Admin: Grant Bonus Points to a User
exports.grantPointsToUser = async (req, res) => {
  try {
    const { userId, pointsToAdd, points, amount, reason } = req.body;
    const rawAdd = pointsToAdd ?? points ?? amount;
    const numericAdd = Number(rawAdd);

    if (!userId) {
      return res.status(400).json({ error: 'userId is required.' });
    }

    if (!Number.isFinite(numericAdd) || numericAdd <= 0) {
      return res.status(400).json({ error: 'Please specify a valid positive point amount.' });
    }

    // 1. Update user points balance
    const updatedUser = await pool.query(
      `UPDATE users
       SET points_balance = COALESCE(points_balance, 0) + $1
       WHERE id = $2
       RETURNING id, full_name, email, points_balance`,
      [numericAdd, userId]
    );

    if (updatedUser.rows.length === 0) {
      return res.status(404).json({ error: 'User not found.' });
    }

    // 2. Record transaction in ledger
    try {
      await pool.query(
        `INSERT INTO point_transactions (user_id, amount, transaction_type, description)
         VALUES ($1, $2, 'admin_grant', $3)`,
        [userId, numericAdd, reason || 'Admin bonus grant']
      );
    } catch (txErr) {
      console.warn('Ledger insert skipped:', txErr.message);
    }

    const userRow = updatedUser.rows[0];
    await safeAuditLog(
      'Points Grant',
      `Granted +${numericAdd} pts to ${userRow.full_name || userRow.email || userId}`,
      reason || 'Admin bonus grant'
    );

    return res.status(200).json({
      success: true,
      message: `Successfully granted ${numericAdd} points to ${userRow.full_name}.`,
      newBalance: userRow.points_balance,
      points: userRow.points_balance
    });
  } catch (err) {
    console.error('Admin Grant Points Error:', err.message);
    return res.status(500).json({ error: 'Server error granting points.' });
  }
};