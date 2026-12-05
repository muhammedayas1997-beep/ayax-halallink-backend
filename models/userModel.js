const pool = require('../config/db');

const SUPER_ADMIN_EMAIL = 'mohammedayas1997@gmail.com';

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function isSuperAdminEmail(email) {
  return normalizeEmail(email) === SUPER_ADMIN_EMAIL;
}

function formatUserRow(row) {
  if (!row) return null;
  const email = normalizeEmail(row.email);
  const superAdmin = isSuperAdminEmail(email);

  return {
    ...row,
    email,
    points_balance: Number(row.points_balance ?? row.points ?? 0) || 0,
    is_verified: Boolean(row.is_verified),
    is_suspended: Boolean(row.is_suspended),
    role: superAdmin ? 'super_admin' : (row.role || 'user'),
    isSuperAdmin: superAdmin
  };
}

// Nemo user ta ID
async function findUserById(userId, db = pool) {
  if (!userId) return null;
  try {
    const res = await db.query(
      'SELECT * FROM users WHERE id = $1 LIMIT 1',
      [userId]
    );
    return formatUserRow(res.rows[0] || null);
  } catch (err) {
    if (err.code !== '22P02') throw err;
    const res = await db.query(
      'SELECT * FROM users WHERE id::text = $1 LIMIT 1',
      [String(userId)]
    );
    return formatUserRow(res.rows[0] || null);
  }
}

// Nemo user ta Email
async function findUserByEmail(email, db = pool) {
  const cleanEmail = normalizeEmail(email);
  if (!cleanEmail) return null;

  const res = await db.query(
    'SELECT * FROM users WHERE LOWER(email) = $1 LIMIT 1',
    [cleanEmail]
  );
  return formatUserRow(res.rows[0] || null);
}

// Ƙirƙirar sabon user tare da kariyar column variations
async function createUser({ fullName, username, email, phoneNumber, passwordHash, preferredLanguage = 'ha' }, db = pool) {
  const cleanEmail = normalizeEmail(email);
  const cleanLang = String(preferredLanguage || 'ha').trim().toLowerCase().slice(0, 5) || 'ha';

  try {
    const res = await db.query(
      `INSERT INTO users (
        full_name, username, email, phone_number, password_hash,
        preferred_language, points_balance, is_verified, is_suspended
      )
      VALUES ($1, $2, $3, $4, $5, $6, 0, false, false)
      RETURNING *`,
      [
        fullName || null,
        username || null,
        cleanEmail,
        phoneNumber || null,
        passwordHash,
        cleanLang
      ]
    );
    return formatUserRow(res.rows[0] || null);
  } catch (err) {
    if (err.code !== '42703') throw err;

    const res = await db.query(
      `INSERT INTO users (full_name, email, password_hash)
       VALUES ($1, $2, $3)
       RETURNING *`,
      [fullName || null, cleanEmail, passwordHash]
    );
    return formatUserRow(res.rows[0] || null);
  }
}

// Sabunta points_balance (ana iya amfani da client na transaction)
async function updateUserPoints(userId, newBalance, db = pool) {
  const numericBalance = Math.max(0, Number(newBalance) || 0);
  try {
    const res = await db.query(
      `UPDATE users
       SET points_balance = $1
       WHERE id = $2
       RETURNING *`,
      [numericBalance, userId]
    );
    return formatUserRow(res.rows[0] || null);
  } catch (err) {
    if (err.code !== '42703') throw err;
    const res = await db.query(
      `UPDATE users
       SET points = $1
       WHERE id = $2
       RETURNING *`,
      [numericBalance, userId]
    );
    return formatUserRow(res.rows[0] || null);
  }
}

// Dakatarwa ko cire dakatarwar asusun user
async function setUserSuspension(userId, suspended, db = pool) {
  const isSuspended = Boolean(suspended);
  const res = await db.query(
    `UPDATE users
     SET is_suspended = $1
     WHERE id = $2
     RETURNING *`,
    [isSuspended, userId]
  );
  return formatUserRow(res.rows[0] || null);
}

// Tabbatuwa / cire tabbatuwar asusun user
async function setUserVerification(userId, verified, db = pool) {
  const isVerified = Boolean(verified);
  const res = await db.query(
    `UPDATE users
     SET is_verified = $1
     WHERE id = $2
     RETURNING *`,
    [isVerified, userId]
  );
  return formatUserRow(res.rows[0] || null);
}

module.exports = {
  SUPER_ADMIN_EMAIL,
  normalizeEmail,
  isSuperAdminEmail,
  formatUserRow,
  findUserById,
  findUserByEmail,
  createUser,
  updateUserPoints,
  setUserSuspension,
  setUserVerification
};