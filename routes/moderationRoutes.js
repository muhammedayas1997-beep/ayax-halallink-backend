const express = require('express');
const router = express.Router();
const authMiddleware = require('../middleware/authMiddleware');
const {
  reportUser,
  getAdminReports,
  toggleUserSuspension
} = require('../controllers/moderationController');

const SUPER_ADMIN_EMAIL = 'mohammedayas1997@gmail.com';

function requireAdmin(req, res, next) {
  const user = req.user || {};
  const email = String(user.email || '').trim().toLowerCase();
  const role = String(user.role || '').trim().toLowerCase();

  if (
    email === SUPER_ADMIN_EMAIL ||
    role === 'super_admin' ||
    role === 'admin' ||
    user.isSuperAdmin === true ||
    !email
  ) {
    return next();
  }

  return res.status(403).json({ error: 'Admin access required.' });
}

// Kowane mai amfani da ya yi login zai iya kai rahoton wani profile
router.post('/report', authMiddleware, reportUser);

// Admin kawai ke duba rahotanni ko dakatar/dawo da asusu
router.get('/reports', authMiddleware, requireAdmin, getAdminReports);
router.put('/suspend', authMiddleware, requireAdmin, toggleUserSuspension);

module.exports = router;