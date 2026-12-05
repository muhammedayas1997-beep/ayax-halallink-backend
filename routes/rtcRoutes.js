const express = require('express');
const router = express.Router();
const authMiddleware = require('../middleware/authMiddleware');
const { generateZegoToken } = require('../services/rtcService');

async function handleCallToken(req, res) {
  try {
    const rawRoomId = (req.params && req.params.roomId) || (req.body && req.body.roomId) || '';
    const roomId = String(rawRoomId).trim();
    const userId = req.user && (req.user.id || req.user.userId);

    if (!userId) {
      return res.status(401).json({ error: 'Unauthorized user.' });
    }

    if (!roomId) {
      return res.status(400).json({ error: 'roomId is required to generate a call token.' });
    }

    const tokenData = await Promise.resolve(generateZegoToken(String(userId), roomId));

    if (!tokenData) {
      return res.status(500).json({ error: 'Failed to generate call token.' });
    }

    const payload = typeof tokenData === 'string'
      ? { success: true, token: tokenData, roomId, userId: String(userId) }
      : { success: true, roomId, userId: String(userId), ...tokenData };

    return res.status(200).json(payload);
  } catch (err) {
    console.error('RTC Call Token Error:', err.message);
    return res.status(500).json({ error: 'Failed to generate call token.' });
  }
}

router.get('/call-token/:roomId', authMiddleware, handleCallToken);
router.post('/call-token', authMiddleware, handleCallToken);

module.exports = router;