const bcrypt = require('bcrypt');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const pool = require('../config/db');

const SUPER_ADMIN_EMAIL = 'mohammedayas1997@gmail.com';

let nodemailer = null;
try {
  nodemailer = require('nodemailer');
} catch (_) {
  // Optional if nodemailer is not installed yet
}

const hashResetValue = (value) =>
  crypto.createHash('sha256').update(String(value || '').trim()).digest('hex');

const ensureResetTable = async () => {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS password_reset_tokens (
      id SERIAL PRIMARY KEY,
      user_id INTEGER,
      email VARCHAR(255) NOT NULL,
      token_hash VARCHAR(255) NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL,
      used BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
};

const sendPasswordResetEmail = async ({ toEmail, resetCode, resetToken }) => {
  if (
    !nodemailer ||
    !process.env.SMTP_HOST ||
    !process.env.SMTP_USER ||
    !process.env.SMTP_PASS
  ) {
    console.log(
      `[DEV PASSWORD RESET] Email: ${toEmail} | Code: ${resetCode} | Token: ${resetToken}`
    );
    return;
  }

  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: String(process.env.SMTP_SECURE || 'false') === 'true',
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });

  const fromAddress = process.env.MAIL_FROM || process.env.SMTP_USER;

  await transporter.sendMail({
    from: `"HalalMate" <${fromAddress}>`,
    to: toEmail,
    subject: 'HalalMate — Password Reset Code',
    text:
      `Assalamu Alaikum,\n\n` +
      `We received a request to reset your HalalMate password.\n` +
      `Reset Code: ${resetCode}\n` +
      `Reset Token: ${resetToken}\n\n` +
      `This code expires in 30 minutes. If you did not request this, please ignore this email.`,
    html: `
      <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #0f172a;">
        <h2 style="color: #0E6B50;">HalalMate Password Reset</h2>
        <p>We received a request to reset your password.</p>
        <p><strong>Reset Code:</strong> <span style="font-size:18px;font-weight:bold;letter-spacing:2px;">${resetCode}</span></p>
        <p><strong>Reset Token:</strong> <code>${resetToken}</code></p>
        <p style="font-size: 12px; color: #64748b;">Expires in 30 minutes. If you did not request this, ignore this email.</p>
      </div>
    `,
  });
};

// Generate JWT Token (yana ɗauke da role & isSuperAdmin idan Super Admin ne)
const generateToken = (userId, email, isSuspended = false) => {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const isSuperAdmin = cleanEmail === SUPER_ADMIN_EMAIL;
  const role = isSuperAdmin ? 'super_admin' : 'user';

  return jwt.sign(
    {
      id: userId,
      email: cleanEmail,
      role,
      isSuperAdmin,
      isSuspended: Boolean(isSuspended)
    },
    process.env.JWT_SECRET || 'halalmate_super_secret_key',
    { expiresIn: '30d' }
  );
};

async function fetchUserWithProfileById(userId) {
  try {
    const res = await pool.query(
      `SELECT
        u.*,
        p.age AS prof_age,
        p.country AS prof_country,
        p.city AS prof_city,
        p.bio AS prof_bio,
        p.hobbies AS prof_hobbies,
        p.photo_url AS prof_photo_url,
        p.blur_photo AS prof_blur_photo,
        p.spouse_age_min AS prof_spouse_age_min,
        p.spouse_age_max AS prof_spouse_age_max,
        p.spouse_religiosity AS prof_spouse_religiosity,
        p.spouse_madhab AS prof_spouse_madhab,
        p.spouse_country AS prof_spouse_country,
        p.profession AS prof_profession,
        p.marital_status AS prof_marital_status,
        p.religiosity AS prof_religiosity,
        p.wali AS prof_wali,
        p.partner_gender AS prof_partner_gender,
        p.partner_traits AS prof_partner_traits,
        p.ideal_partner_description AS prof_ideal_partner_description
       FROM users u
       LEFT JOIN profiles p ON u.id = p.user_id
       WHERE u.id = $1
       LIMIT 1`,
      [userId]
    );
    return res.rows[0] || null;
  } catch (colErr) {
    if (colErr.code !== '42703') throw colErr;

    const fallbackRes = await pool.query(
      `SELECT
        u.*,
        p.age AS prof_age,
        p.country AS prof_country,
        p.city AS prof_city,
        p.bio AS prof_bio,
        p.hobbies AS prof_hobbies,
        p.photo_url AS prof_photo_url,
        p.blur_photo AS prof_blur_photo,
        p.spouse_age_min AS prof_spouse_age_min,
        p.spouse_age_max AS prof_spouse_age_max,
        p.spouse_religiosity AS prof_spouse_religiosity,
        p.spouse_madhab AS prof_spouse_madhab,
        p.spouse_country AS prof_spouse_country
       FROM users u
       LEFT JOIN profiles p ON u.id = p.user_id
       WHERE u.id = $1
       LIMIT 1`,
      [userId]
    );
    return fallbackRes.rows[0] || null;
  }
}

function buildAuthUserResponse(row, fallbackLang = 'en') {
  const cleanEmail = String(row.email || '').trim().toLowerCase();
  const isSuperAdmin = cleanEmail === SUPER_ADMIN_EMAIL;
  const pts = Number(row.points_balance ?? row.points ?? (isSuperAdmin ? 150000 : 100)) || 0;
  const photo =
    row.prof_photo_url ||
    row.photo_url ||
    row.avatar ||
    null;

  const minAge = row.prof_spouse_age_min ?? row.spouse_age_min ?? 18;
  const maxAge = row.prof_spouse_age_max ?? row.spouse_age_max ?? 45;
  const preferredCountry = row.prof_spouse_country ?? row.spouse_country ?? '';
  const partnerTraits = row.prof_partner_traits ?? row.prof_spouse_madhab ?? row.spouse_madhab ?? '';
  const idealPartnerDescription =
    row.prof_ideal_partner_description ??
    row.ideal_partner_description ??
    '';

  return {
    id: row.id,
    full_name: row.full_name,
    fullName: row.full_name,
    name: row.full_name,
    username: row.username || '',
    email: row.email,
    gender: row.gender,
    preferred_language: row.preferred_language || fallbackLang,
    points_balance: pts,
    points: pts,
    is_verified: Boolean(row.is_verified),
    is_suspended: Boolean(row.is_suspended),
    role: isSuperAdmin ? 'super_admin' : (row.role || 'user'),
    isSuperAdmin,
    age: row.prof_age ?? row.age ?? '',
    country: row.prof_country ?? row.country ?? '',
    city: row.prof_city ?? row.city ?? '',
    profession: row.prof_profession ?? row.profession ?? '',
    maritalStatus: row.prof_marital_status ?? row.marital_status ?? 'Single (Never Married)',
    religiosity: row.prof_religiosity ?? row.prof_spouse_religiosity ?? row.spouse_religiosity ?? '',
    wali: row.prof_wali ?? row.wali ?? '',
    bio: row.prof_bio ?? row.bio ?? '',
    hobbies: Array.isArray(row.prof_hobbies) ? row.prof_hobbies : [],
    avatar: photo,
    photoUrl: photo,
    blurPhoto: Boolean(row.prof_blur_photo),
    partnerGender: row.prof_partner_gender ?? 'Opposite Gender (Halal Spouse)',
    minAge,
    maxAge,
    spouseAgeMin: minAge,
    spouseAgeMax: maxAge,
    preferredCountry,
    spouseCountry: preferredCountry,
    partnerTraits,
    spouseMadhab: row.prof_spouse_madhab ?? row.spouse_madhab ?? '',
    spouseReligiosity: row.prof_spouse_religiosity ?? row.spouse_religiosity ?? '',
    idealPartnerDescription
  };
}

// Register User
exports.registerUser = async (req, res) => {
  try {
    const { fullName, email, password, phoneNumber, gender, preferredLanguage } = req.body;

    if (!email || !password || !fullName) {
      return res.status(400).json({
        error: req.t ? req.t('invalid_credentials') : 'Full name, email, and password are required.'
      });
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const userExists = await pool.query('SELECT id FROM users WHERE LOWER(email) = LOWER($1)', [cleanEmail]);
    if (userExists.rows.length > 0) {
      return res.status(400).json({
        error: req.t ? req.t('user_exists') : 'User with this email already exists.'
      });
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(String(password), salt);

    let newUser;
    try {
      newUser = await pool.query(
        `INSERT INTO users (full_name, email, password_hash, phone_number, gender, preferred_language, points_balance)
         VALUES ($1, $2, $3, $4, $5, $6, 100)
         RETURNING id, full_name, email, gender, preferred_language, points_balance, is_verified, is_suspended`,
        [
          String(fullName).trim(),
          cleanEmail,
          hashedPassword,
          phoneNumber || null,
          gender || null,
          preferredLanguage || 'en'
        ]
      );
    } catch (colErr) {
      // Fallback idan points_balance column ba ya nan a tsohon teburin users
      if (colErr.code !== '42703') throw colErr;
      newUser = await pool.query(
        `INSERT INTO users (full_name, email, password_hash, phone_number, gender, preferred_language)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, full_name, email, gender, preferred_language`,
        [
          String(fullName).trim(),
          cleanEmail,
          hashedPassword,
          phoneNumber || null,
          gender || null,
          preferredLanguage || 'en'
        ]
      );
    }

    const row = newUser.rows[0];
    const combinedRow = (await fetchUserWithProfileById(row.id)) || row;
    const token = generateToken(row.id, row.email, Boolean(row.is_suspended));

    return res.status(201).json({
      message: req.t ? req.t('register_success') : 'Registration successful.',
      token,
      user: buildAuthUserResponse(combinedRow, preferredLanguage || 'en')
    });
  } catch (err) {
    console.error('Register User Error:', err.message);
    return res.status(500).json({
      error: req.t ? req.t('server_error') : 'Server error during registration.'
    });
  }
};

// Login User
exports.loginUser = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(401).json({
        error: req.t ? req.t('invalid_credentials') : 'Email and password are required.'
      });
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const userQuery = await pool.query('SELECT * FROM users WHERE LOWER(email) = LOWER($1)', [cleanEmail]);
    if (userQuery.rows.length === 0) {
      return res.status(401).json({
        error: req.t ? req.t('invalid_credentials') : 'Invalid credentials.'
      });
    }

    const user = userQuery.rows[0];
    const isMatch = await bcrypt.compare(String(password), user.password_hash);
    if (!isMatch) {
      return res.status(401).json({
        error: req.t ? req.t('invalid_credentials') : 'Invalid credentials.'
      });
    }

    if (user.is_suspended === true && cleanEmail !== SUPER_ADMIN_EMAIL) {
      return res.status(403).json({
        error: 'Your account has been suspended by the administrator.'
      });
    }

    const combinedRow = (await fetchUserWithProfileById(user.id)) || user;
    const token = generateToken(user.id, user.email, Boolean(user.is_suspended));

    return res.status(200).json({
      message: req.t ? req.t('login_success') : 'Login successful.',
      token,
      user: buildAuthUserResponse(combinedRow, user.preferred_language || 'en')
    });
  } catch (err) {
    console.error('Login User Error:', err.message);
    return res.status(500).json({
      error: req.t ? req.t('server_error') : 'Server error during login.'
    });
  }
};

// Forgot Password
exports.forgotPassword = async (req, res) => {
  try {
    const rawEmail = req.body && req.body.email ? String(req.body.email).trim().toLowerCase() : '';
    if (!rawEmail || !rawEmail.includes('@') || !rawEmail.includes('.')) {
      return res.status(400).json({ error: 'Please provide a valid email address.' });
    }

    await ensureResetTable();

    const userQuery = await pool.query(
      'SELECT id, email FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1',
      [rawEmail]
    );

    if (userQuery.rows.length > 0) {
      const user = userQuery.rows[0];
      const resetCode = String(crypto.randomInt(100000, 999999));
      const resetToken = crypto.randomBytes(20).toString('hex');
      const tokenHash = hashResetValue(resetCode);
      const expiresAt = new Date(Date.now() + 30 * 60 * 1000);

      await pool.query(
        `UPDATE password_reset_tokens SET used = TRUE WHERE LOWER(email) = LOWER($1) AND used = FALSE`,
        [rawEmail]
      );

      await pool.query(
        `INSERT INTO password_reset_tokens (user_id, email, token_hash, expires_at, used)
         VALUES ($1, $2, $3, $4, FALSE)`,
        [user.id, rawEmail, tokenHash, expiresAt]
      );

      await sendPasswordResetEmail({
        toEmail: rawEmail,
        resetCode,
        resetToken,
      });
    }

    return res.status(200).json({
      message: `If an account exists for ${rawEmail}, password reset instructions have been sent.`,
    });
  } catch (err) {
    console.error('Forgot Password Error:', err.message);
    return res.status(500).json({
      error: req.t ? req.t('server_error') : 'Server error while processing reset request.'
    });
  }
};

// Reset Password
exports.resetPassword = async (req, res) => {
  try {
    const email = req.body && req.body.email ? String(req.body.email).trim().toLowerCase() : '';
    const tokenOrCode = String(
      (req.body && (req.body.token || req.body.code)) || ''
    ).trim();
    const newPassword = req.body && req.body.newPassword ? String(req.body.newPassword) : '';

    if (!email || !tokenOrCode || newPassword.length < 6) {
      return res.status(400).json({
        error: 'Email, reset code/token, and a new password (at least 6 characters) are required.',
      });
    }

    await ensureResetTable();

    const tokenHash = hashResetValue(tokenOrCode);
    const tokenQuery = await pool.query(
      `SELECT id, user_id, email, expires_at, used
       FROM password_reset_tokens
       WHERE LOWER(email) = LOWER($1)
         AND token_hash = $2
         AND used = FALSE
         AND expires_at > NOW()
       ORDER BY id DESC
       LIMIT 1`,
      [email, tokenHash]
    );

    if (tokenQuery.rows.length === 0) {
      return res.status(400).json({ error: 'Invalid or expired reset code.' });
    }

    const resetRow = tokenQuery.rows[0];
    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(newPassword, salt);

    await pool.query(
      `UPDATE users SET password_hash = $1 WHERE LOWER(email) = LOWER($2)`,
      [hashedPassword, email]
    );

    await pool.query(
      `UPDATE password_reset_tokens SET used = TRUE WHERE id = $1`,
      [resetRow.id]
    );

    return res.status(200).json({
      message: 'Password has been reset successfully. You can now sign in.',
    });
  } catch (err) {
    console.error('Reset Password Error:', err.message);
    return res.status(500).json({
      error: req.t ? req.t('server_error') : 'Server error while resetting password.'
    });
  }
};