const express = require('express');
const router = express.Router();
const { registerUser, loginUser } = require('../controllers/authController');

let authMiddleware = null;
try {
  authMiddleware = require('../middleware/authMiddleware');
} catch (_) {
  // Optional if authMiddleware is mounted separately
}

router.post('/register', registerUser);
router.post('/login', loginUser);

// Optional helper endpoint don duba mai shiga yanzu idan akwai Bearer token
if (typeof authMiddleware === 'function') {
  router.get('/me', authMiddleware, (req, res) => {
    const user = req.user || {};
    return res.status(200).json({
      success: true,
      user
    });
  });
}

module.exports = router;