const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const pool = require('../config/db');

const SUPER_ADMIN_EMAIL = 'mohammedayas1997@gmail.com';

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
    process.env.JWT_SECRET || 'jaliq_super_secret_key',
    { expiresIn: '30d' }
  );
};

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
    const isSuperAdmin = cleanEmail === SUPER_ADMIN_EMAIL;
    const token = generateToken(row.id, row.email, Boolean(row.is_suspended));
    const pts = Number(row.points_balance ?? 100) || 100;

    return res.status(201).json({
      message: req.t ? req.t('register_success') : 'Registration successful.',
      token,
      user: {
        id: row.id,
        full_name: row.full_name,
        name: row.full_name,
        email: row.email,
        gender: row.gender,
        preferred_language: row.preferred_language || preferredLanguage || 'en',
        points_balance: pts,
        points: pts,
        is_verified: Boolean(row.is_verified),
        is_suspended: Boolean(row.is_suspended),
        role: isSuperAdmin ? 'super_admin' : 'user',
        isSuperAdmin
      }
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

    const isSuperAdmin = cleanEmail === SUPER_ADMIN_EMAIL;
    const token = generateToken(user.id, user.email, Boolean(user.is_suspended));
    const pts = Number(user.points_balance ?? user.points ?? 0) || 0;

    return res.status(200).json({
      message: req.t ? req.t('login_success') : 'Login successful.',
      token,
      user: {
        id: user.id,
        full_name: user.full_name,
        name: user.full_name,
        email: user.email,
        gender: user.gender,
        preferred_language: user.preferred_language || 'en',
        points_balance: pts,
        points: pts,
        is_verified: Boolean(user.is_verified),
        is_suspended: Boolean(user.is_suspended),
        role: isSuperAdmin ? 'super_admin' : 'user',
        isSuperAdmin
      }
    });
  } catch (err) {
    console.error('Login User Error:', err.message);
    return res.status(500).json({
      error: req.t ? req.t('server_error') : 'Server error during login.'
    });
  }
};