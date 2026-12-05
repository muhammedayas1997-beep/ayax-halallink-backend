const express = require('express');
const router = express.Router();
const authMiddleware = require('../middleware/authMiddleware');
const pool = require('../config/db');
const {
  completeOnboarding,
  updateProfile,
  deleteMyAccount
} = require('../controllers/profileController');

// Onboarding & Profile update routes
router.post('/onboarding', authMiddleware, completeOnboarding);
router.put('/update', authMiddleware, updateProfile);
router.put('/profile', authMiddleware, updateProfile);

// Optional: ɗauko cikakken bayanin user + profile na wanda ya yi login
router.get('/me', authMiddleware, async (req, res) => {
  try {
    const userId = req.user.id;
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
          u.preferred_language,
          u.points_balance,
          u.is_verified,
          u.is_suspended,
          p.*
         FROM users u
         LEFT JOIN profiles p ON u.id = p.user_id
         WHERE u.id = $1
         LIMIT 1`,
        [userId]
      );
    } catch (colErr) {
      if (colErr.code !== '42703') throw colErr;
      result = await pool.query(
        `SELECT
          u.id,
          u.full_name,
          u.email,
          u.gender,
          u.preferred_language,
          u.points_balance,
          u.is_verified,
          u.is_suspended,
          p.*
         FROM users u
         LEFT JOIN profiles p ON u.id = p.user_id
         WHERE u.id = $1
         LIMIT 1`,
        [userId]
      );
    }

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'User profile not found.' });
    }

    return res.status(200).json({
      success: true,
      profile: result.rows[0]
    });
  } catch (err) {
    console.error('Get Profile Me Error:', err.message);
    return res.status(500).json({ error: 'Server error fetching profile.' });
  }
});

// Permanent account deletion
router.delete('/delete-account', authMiddleware, deleteMyAccount);

module.exports = router;