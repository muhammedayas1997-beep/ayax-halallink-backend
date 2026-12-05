const express = require('express');
const router = express.Router();
const authMiddleware = require('../middleware/authMiddleware');
const pool = require('../config/db');
const {
  getProfile,
  completeOnboarding,
  updateProfile,
  deleteMyAccount
} = require('../controllers/profileController');

async function fetchCombinedUserProfile(userId) {
  try {
    const result = await pool.query(
      `SELECT
        u.id,
        u.full_name,
        u.full_name AS "fullName",
        u.full_name AS name,
        u.username,
        u.email,
        u.phone_number,
        u.gender,
        u.preferred_language,
        u.points_balance,
        u.points_balance AS points,
        u.is_verified,
        u.is_suspended,
        p.age,
        p.country,
        p.city,
        p.bio,
        p.hobbies,
        p.photo_url,
        p.photo_url AS avatar,
        p.photo_url AS "photoUrl",
        p.blur_photo,
        p.spouse_age_min,
        p.spouse_age_max,
        p.spouse_age_min AS "minAge",
        p.spouse_age_max AS "maxAge",
        p.spouse_religiosity,
        p.spouse_madhab,
        p.spouse_country,
        p.spouse_country AS "preferredCountry",
        p.profession,
        p.marital_status,
        p.marital_status AS "maritalStatus",
        p.religiosity,
        p.wali,
        p.partner_gender,
        p.partner_gender AS "partnerGender",
        p.partner_traits,
        p.partner_traits AS "partnerTraits",
        p.ideal_partner_description,
        p.ideal_partner_description AS "idealPartnerDescription",
        p.updated_at
       FROM users u
       LEFT JOIN profiles p ON u.id = p.user_id
       WHERE u.id = $1
       LIMIT 1`,
      [userId]
    );
    return result.rows[0] || null;
  } catch (colErr) {
    if (colErr.code !== '42703') throw colErr;

    const fallbackResult = await pool.query(
      `SELECT
        u.id,
        u.full_name,
        u.full_name AS "fullName",
        u.full_name AS name,
        u.email,
        u.gender,
        u.preferred_language,
        u.points_balance,
        u.points_balance AS points,
        u.is_verified,
        u.is_suspended,
        p.age,
        p.country,
        p.city,
        p.bio,
        p.hobbies,
        p.photo_url,
        p.photo_url AS avatar,
        p.photo_url AS "photoUrl",
        p.blur_photo,
        p.spouse_age_min,
        p.spouse_age_max,
        p.spouse_age_min AS "minAge",
        p.spouse_age_max AS "maxAge",
        p.spouse_religiosity,
        p.spouse_madhab,
        p.spouse_country,
        p.spouse_country AS "preferredCountry",
        p.updated_at
       FROM users u
       LEFT JOIN profiles p ON u.id = p.user_id
       WHERE u.id = $1
       LIMIT 1`,
      [userId]
    );
    return fallbackResult.rows[0] || null;
  }
}

// Fetch logged-in user + profile on both GET / and GET /me
router.get('/', authMiddleware, async (req, res) => {
  try {
    if (typeof getProfile === 'function') {
      return getProfile(req, res);
    }
    const row = await fetchCombinedUserProfile(req.user.id);
    if (!row) {
      return res.status(404).json({ error: 'User profile not found.' });
    }
    return res.status(200).json({
      success: true,
      user: row,
      profile: row
    });
  } catch (err) {
    console.error('Get Profile Error:', err.message);
    return res.status(500).json({ error: 'Server error fetching profile.' });
  }
});

router.get('/me', authMiddleware, async (req, res) => {
  try {
    const row = await fetchCombinedUserProfile(req.user.id);
    if (!row) {
      return res.status(404).json({ error: 'User profile not found.' });
    }

    return res.status(200).json({
      success: true,
      user: row,
      profile: row
    });
  } catch (err) {
    console.error('Get Profile Me Error:', err.message);
    return res.status(500).json({ error: 'Server error fetching profile.' });
  }
});

// Onboarding & Profile update routes
router.post('/onboarding', authMiddleware, completeOnboarding);
router.put('/update', authMiddleware, updateProfile);
router.put('/profile', authMiddleware, updateProfile);
router.put('/', authMiddleware, updateProfile);

// Permanent account deletion
router.delete('/delete-account', authMiddleware, deleteMyAccount);

module.exports = router;