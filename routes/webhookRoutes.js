const express = require('express');
const router = express.Router();
const { handlePaystackWebhook } = require('../controllers/webhookController');

// Webhook routes rely on req.rawBody captured in server.js for HMAC SHA-512 verification
router.post('/paystack', handlePaystackWebhook);

module.exports = router;
