const express = require('express');
const https = require('https');
const router = express.Router();

const PACK_POINTS = {
  100: 100,
  250: 250,
  500: 500,
  1000: 1000,
  2500: 2500,
  5000: 5000,
};

function paystackRequest(method, path, payload = null) {
  return new Promise((resolve, reject) => {
    const secretKey = process.env.PAYSTACK_SECRET_KEY;
    if (!secretKey) {
      return reject(new Error('PAYSTACK_SECRET_KEY is missing in environment variables.'));
    }

    const bodyStr = payload ? JSON.stringify(payload) : null;
    const options = {
      hostname: 'api.paystack.co',
      port: 443,
      path,
      method,
      headers: {
        Authorization: `Bearer ${secretKey}`,
        'Content-Type': 'application/json',
        ...(bodyStr ? { 'Content-Length': Buffer.byteLength(bodyStr) } : {}),
      },
    };

    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        try {
          const parsed = JSON.parse(data);
          if (res.statusCode >= 200 && res.statusCode < 300 && parsed.status) {
            resolve(parsed.data);
          } else {
            reject(new Error(parsed.message || `Paystack API error (${res.statusCode})`));
          }
        } catch (err) {
          reject(err);
        }
      });
    });

    req.on('error', reject);
    if (bodyStr) req.write(bodyStr);
    req.end();
  });
}

// POST /api/paystack/initialize
router.post('/initialize', async (req, res) => {
  try {
    const { email, points: rawPts, amountNgn, creatorId } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      return res.status(400).json({ error: 'Valid email is required.' });
    }

    const pts = PACK_POINTS[Number(rawPts)] || Number(rawPts) || 0;
    const grossNgn = Number(amountNgn || (pts > 0 ? pts * 10 : 0)); // Misali NGN 10 per point idan ba a saka amountNgn ba

    if (!grossNgn || grossNgn <= 0) {
      return res.status(400).json({ error: 'Valid amount or points package is required.' });
    }

    const amountKobo = Math.round(grossNgn * 100);
    const creatorShare60Ngn = Number((grossNgn * 0.6).toFixed(2));
    const frontendUrl = process.env.FRONTEND_URL || 'https://ayax-halallink-frontend.vercel.app';

    const data = await paystackRequest('POST', '/transaction/initialize', {
      email: cleanEmail,
      amount: amountKobo,
      currency: 'NGN',
      callback_url: `${frontendUrl}/live.html?checkout=success`,
      metadata: {
        brand: 'HalalMate',
        email: cleanEmail,
        points: pts,
        creatorId: creatorId || null,
        creator_share_60_ngn: creatorShare60Ngn,
      },
    });

    return res.status(200).json({
      authorization_url: data.authorization_url,
      access_code: data.access_code,
      reference: data.reference,
      brand: 'HalalMate',
      points: pts,
      gross_amount_ngn: grossNgn,
      creator_share_60_ngn: creatorShare60Ngn,
    });
  } catch (err) {
    console.error('Paystack initialize error:', err.message);
    return res.status(500).json({ error: err.message || 'Failed to initialize Paystack payment.' });
  }
});

// GET /api/paystack/verify/:reference
router.get('/verify/:reference', async (req, res) => {
  try {
    const ref = encodeURIComponent(String(req.params.reference || '').trim());
    if (!ref) {
      return res.status(400).json({ error: 'Transaction reference is required.' });
    }
    const data = await paystackRequest('GET', `/transaction/verify/${ref}`);
    return res.status(200).json({ data });
  } catch (err) {
    console.error('Paystack verify error:', err.message);
    return res.status(500).json({ error: err.message || 'Failed to verify Paystack transaction.' });
  }
});

module.exports = router;
