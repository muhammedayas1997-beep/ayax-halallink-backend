const express = require('express');
const router = express.Router();
const authMiddleware = require('../middleware/authMiddleware');
const pool = require('../config/db');
const {
  upsertProfile,
  discoverMatches,
  swipeProfile,
  getMyMatches
} = require('../controllers/matchController');

// All matchmaking routes require a valid JWT token
router.post('/profile', authMiddleware, upsertProfile);
router.put('/profile', authMiddleware, upsertProfile);

// Optional: ɗauko matchmaking profile ɗin mai amfani da ya shiga yanzu
router.get('/profile', authMiddleware, async (req, res) => {
  try {
    const userId = req.user.id;
    const result = await pool.query(
      'SELECT * FROM profiles WHERE user_id = $1 LIMIT 1',
      [userId]
    );
    return res.status(200).json({
      success: true,
      profile: result.rows[0] || null
    });
  } catch (err) {
    console.error('Get Match Profile Error:', err.message);
    return res.status(500).json({ error: 'Server error fetching profile.' });
  }
});

router.get('/discover', authMiddleware, discoverMatches);
router.post('/swipe', authMiddleware, swipeProfile);
router.get('/my-matches', authMiddleware, getMyMatches);

module.exports = router;