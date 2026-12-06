const pool = require('../config/db');
const crypto = require('crypto');

async function ensurePaystackTables(client) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS paystack_events (
      reference TEXT PRIMARY KEY,
      event_type TEXT NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);

  await client.query(`
    CREATE TABLE IF NOT EXISTS creator_payouts (
      id SERIAL PRIMARY KEY,
      reference TEXT UNIQUE NOT NULL,
      buyer_email TEXT,
      creator_id TEXT,
      gross_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
      creator_share_60 NUMERIC(12, 2) NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'NGN',
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
}

// Paystack Webhook Handler (charge.success + transfer events)
exports.handlePaystackWebhook = async (req, res) => {
  try {
    const paystackSecretKey = process.env.PAYSTACK_SECRET_KEY;
    if (!paystackSecretKey) {
      return res.status(500).json({ error: 'PAYSTACK_SECRET_KEY is not configured.' });
    }

    const signature = req.headers['x-paystack-signature'];
    const rawPayload = req.rawBody
      ? (Buffer.isBuffer(req.rawBody) ? req.rawBody : Buffer.from(String(req.rawBody)))
      : Buffer.from(JSON.stringify(req.body || {}));

    const expectedHash = crypto
      .createHmac('sha512', paystackSecretKey)
      .update(rawPayload)
      .digest('hex');

    if (!signature || expectedHash !== signature) {
      return res.status(400).json({ error: 'Invalid Paystack signature.' });
    }

    const event = req.body || {};
    const eventType = event.event;
    const data = event.data || {};

    if (eventType === 'charge.success') {
      const reference = String(data.reference || '').trim();
      const buyerEmail = String(data.customer?.email || data.metadata?.email || '').trim().toLowerCase();
      const metadata = data.metadata || {};
      const ptsToAdd = Math.max(0, parseInt(metadata.points || '0', 10) || 0);
      const creatorId = metadata.creatorId ? String(metadata.creatorId).trim() : null;

      // Paystack sends amount in minor units (kobo/pesewas/cents)
      const grossAmount = Number(((Number(data.amount || 0)) / 100).toFixed(2));
      const creatorShare60 = Number((grossAmount * 0.6).toFixed(2));
      const currency = String(data.currency || 'NGN').toUpperCase();

      if (reference) {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          await ensurePaystackTables(client);

          const inserted = await client.query(
            `INSERT INTO paystack_events (reference, event_type)
             VALUES ($1, $2)
             ON CONFLICT (reference) DO NOTHING
             RETURNING reference`,
            [reference, eventType]
          );

          if (inserted.rows.length > 0) {
            if (ptsToAdd > 0 && buyerEmail) {
              await client.query(
                `UPDATE users
                 SET points_balance = COALESCE(points_balance, 0) + $1
                 WHERE LOWER(email) = $2`,
                [ptsToAdd, buyerEmail]
              );
            }

            if (grossAmount > 0) {
              await client.query(
                `INSERT INTO creator_payouts
                   (reference, buyer_email, creator_id, gross_amount, creator_share_60, currency, status)
                 VALUES ($1, $2, $3, $4, $5, $6, 'pending')
                 ON CONFLICT (reference) DO NOTHING`,
                [reference, buyerEmail || null, creatorId, grossAmount, creatorShare60, currency]
              );
            }
          }

          await client.query('COMMIT');
        } catch (dbErr) {
          await client.query('ROLLBACK');
          throw dbErr;
        } finally {
          client.release();
        }
      }
    } else if (eventType === 'transfer.success') {
      const accountNumber = data.recipient?.details?.account_number;
      if (accountNumber) {
        await pool.query(
          `UPDATE global_withdrawals SET status = 'paid' WHERE account_number = $1 AND status = 'pending'`,
          [accountNumber]
        );
      }
    } else if (eventType === 'transfer.failed' || eventType === 'transfer.reversed') {
      const accountNumber = data.recipient?.details?.account_number;
      if (accountNumber) {
        await pool.query(
          `UPDATE global_withdrawals SET status = 'failed' WHERE account_number = $1 AND status = 'pending'`,
          [accountNumber]
        );
      }
    }

    return res.status(200).json({ received: true });
  } catch (err) {
    console.error('Paystack Webhook Error:', err.message);
    return res.status(500).json({ error: 'Webhook processing error.' });
  }
};
