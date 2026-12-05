const express = require('express');
const router = express.Router();
const authMiddleware = require('../middleware/authMiddleware');
const pool = require('../config/db');
const {
  deductPoints,
  sendGift,
  requestWithdrawal
} = require('../controllers/walletController');

// Optional: ɗauko points_balance na mai amfani da ya yi login
router.get('/balance', authMiddleware, async (req, res) => {
  try {
    const userId = req.user.id;
    let result;
    try {
      result = await pool.query(
        'SELECT id, points_balance FROM users WHERE id = $1 LIMIT 1',
        [userId]
      );
    } catch (colErr) {
      if (colErr.code !== '42703') throw colErr;
      result = await pool.query(
        'SELECT id, points FROM users WHERE id = $1 LIMIT 1',
        [userId]
      );
    }

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const row = result.rows[0];
    const pts = Number(row.points_balance ?? row.points ?? 0) || 0;

    return res.status(200).json({
      success: true,
      points_balance: pts,
      points: pts,
      balance: pts
    });
  } catch (err) {
    console.error('Get Wallet Balance Error:', err.message);
    return res.status(500).json({ error: 'Server error fetching wallet balance.' });
  }
});

// Points deduction, gift sending & withdrawal routes
router.post('/deduct', authMiddleware, deductPoints);
router.post('/gift', authMiddleware, sendGift);
router.post('/withdraw', authMiddleware, requestWithdrawal);
router.post('/withdrawals', authMiddleware, requestWithdrawal);

module.exports = router;