const express = require('express');
const https = require('https');
const pool = require('../config/db');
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

async function ensureLedgerTable(client) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS paystack_events (
      reference TEXT PRIMARY KEY,
      event_type TEXT NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
}

async function creditUserPoints(client, ptsToCredit, buyerEmail, fallbackUserId) {
  if (!ptsToCredit || ptsToCredit <= 0) {
    return { creditedNow: 0, newBalance: null };
  }

  let updatedUser = { rows: [] };

  if (buyerEmail) {
    updatedUser = await client.query(
      `UPDATE users
       SET points_balance = COALESCE(points_balance, 0) + $1
       WHERE LOWER(TRIM(email)) = $2
       RETURNING points_balance`,
      [ptsToCredit, buyerEmail]
    );
  }

  if (updatedUser.rows.length === 0 && fallbackUserId) {
    updatedUser = await client.query(
      `UPDATE users
       SET points_balance = COALESCE(points_balance, 0) + $1
       WHERE id::text = $2
       RETURNING points_balance`,
      [ptsToCredit, String(fallbackUserId).trim()]
    );
  }

  if (updatedUser.rows.length > 0) {
    return {
      creditedNow: ptsToCredit,
      newBalance: Number(updatedUser.rows[0].points_balance ?? 0),
    };
  }

  return { creditedNow: 0, newBalance: null };
}

async function readCurrentBalance(client, buyerEmail, fallbackUserId) {
  if (buyerEmail) {
    const existingByEmail = await client.query(
      `SELECT points_balance FROM users WHERE LOWER(TRIM(email)) = $1 LIMIT 1`,
      [buyerEmail]
    );
    if (existingByEmail.rows.length > 0) {
      return Number(existingByEmail.rows[0].points_balance ?? 0);
    }
  }

  if (fallbackUserId) {
    const existingById = await client.query(
      `SELECT points_balance FROM users WHERE id::text = $1 LIMIT 1`,
      [String(fallbackUserId).trim()]
    );
    if (existingById.rows.length > 0) {
      return Number(existingById.rows[0].points_balance ?? 0);
    }
  }

  return null;
}

// POST /api/paystack/initialize
router.post('/initialize', async (req, res) => {
  try {
    const { email, points: rawPts, amountNgn, creatorId, userId } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      return res.status(400).json({ error: 'Valid email is required.' });
    }

    const parsedPts = PACK_POINTS[Number(rawPts)] || Number(rawPts) || 0;
    const grossNgn = Number(amountNgn || (parsedPts > 0 ? parsedPts * 10 : 0));

    if (!grossNgn || grossNgn <= 0) {
      return res.status(400).json({ error: 'Valid amount or points package is required.' });
    }

    const pts = parsedPts > 0 ? parsedPts : Math.floor(grossNgn / 10);
    const amountKobo = Math.round(grossNgn * 100);
    const creatorShare60Ngn = Number((grossNgn * 0.6).toFixed(2));
    const frontendUrl = process.env.FRONTEND_URL || 'https://ayax-halallink-frontend.vercel.app';
    const resolvedUserId = userId || creatorId || null;

    const data = await paystackRequest('POST', '/transaction/initialize', {
      email: cleanEmail,
      amount: amountKobo,
      currency: 'NGN',
      callback_url: `${frontendUrl}/live.html?checkout=success`,
      metadata: {
        brand: 'HalalMate',
        email: cleanEmail,
        userId: resolvedUserId,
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
  const client = await pool.connect();
  try {
    const rawRef = String(req.params.reference || '').trim();
    if (!rawRef) {
      client.release();
      return res.status(400).json({ error: 'Transaction reference is required.' });
    }

    const txData = await paystackRequest('GET', `/transaction/verify/${encodeURIComponent(rawRef)}`);
    const isPaid = txData && txData.status === 'success';

    if (!isPaid) {
      client.release();
      return res.status(200).json({
        verified: false,
        status: txData?.status || 'failed',
        pointsCredited: 0,
        data: txData,
      });
    }

    const reference = String(txData.reference || rawRef).trim();
    const metadata = txData.metadata || {};
    const buyerEmail = String(txData.customer?.email || metadata.email || '').trim().toLowerCase();
    const fallbackUserId = metadata.userId || metadata.creatorId || null;
    const amountMajor = Number(txData.amount || 0) / 100;
    const ptsToCredit =
      Number(metadata.points) > 0
        ? Math.floor(Number(metadata.points))
        : Math.floor(amountMajor / 10);

    await client.query('BEGIN');
    await ensureLedgerTable(client);

    const inserted = await client.query(
      `INSERT INTO paystack_events (reference, event_type)
       VALUES ($1, 'verify.success')
       ON CONFLICT (reference) DO NOTHING
       RETURNING reference`,
      [reference]
    );

    let creditedNow = 0;
    let newBalance = null;

    if (inserted.rows.length > 0 && ptsToCredit > 0) {
      const result = await creditUserPoints(client, ptsToCredit, buyerEmail, fallbackUserId);
      creditedNow = result.creditedNow;
      newBalance = result.newBalance;
      if (newBalance === null) {
        newBalance = await readCurrentBalance(client, buyerEmail, fallbackUserId);
      }
    } else {
      newBalance = await readCurrentBalance(client, buyerEmail, fallbackUserId);
    }

    await client.query('COMMIT');
    client.release();

    return res.status(200).json({
      verified: true,
      status: txData.status,
      reference,
      pointsCredited: creditedNow,
      points: creditedNow,
      newBalance,
      points_balance: newBalance,
      data: txData,
    });
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (_) {}
    client.release();

    console.error('Paystack verify error:', err.message);
    return res.status(500).json({ error: err.message || 'Failed to verify Paystack transaction.' });
  }
});

module.exports = router;

