const express = require('express');
const Stripe = require('stripe');
const pool = require('../config/db');

const router = express.Router();
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);

const FRONTEND_URL = process.env.FRONTEND_URL || 'https://ayax-halallink-frontend.vercel.app';

const PACK_POINTS = {
  5000: 5000,
  25000: 25000,
  100000: 100000,
  250000: 250000,
};

const RATE_PER_100_PTS = {
  NGN: 1000,
  USD: 0.7,
  GBP: 0.55,
  SAR: 2.6,
  AED: 2.5,
  EGP: 35,
  TRY: 24,
  MYR: 3.1,
  CAD: 0.95,
};

const ZERO_DECIMAL = new Set(['JPY', 'KRW']);

function toUnitAmount(majorAmount, currency) {
  const code = String(currency || 'USD').toUpperCase();
  if (ZERO_DECIMAL.has(code)) return Math.round(Number(majorAmount));
  return Math.round(Number(majorAmount) * 100);
}

router.post('/create-checkout-session', async (req, res) => {
  try {
    const rawPts = Number(req.body?.points || 0);
    const points = PACK_POINTS[rawPts];
    const currCode = String(req.body?.currency || 'USD').toUpperCase();
    const ratePer100 = RATE_PER_100_PTS[currCode];
    const userEmail = String(req.body?.userEmail || '').trim();
    const userId = req.body?.userId ? String(req.body.userId) : '';

    if (!points || !ratePer100) {
      return res.status(400).json({ error: 'Invalid point pack or currency.' });
    }

    const majorAmount = (points / 100) * ratePer100;
    const unitAmount = toUnitAmount(majorAmount, currCode);

    const session = await stripe.checkout.sessions.create({
      ui_mode: 'hosted_page',
      mode: 'payment',
      billing_address_collection: 'auto',
      phone_number_collection: {
        enabled: true,
      },
      automatic_tax: {
        enabled: false,
      },
      allow_promotion_codes: true,
      payment_method_collection: 'always',
      submit_type: 'auto',
      saved_payment_method_options: {
        payment_method_save: 'enabled',
      },
      integration_identifier: 'hosted_web_0001',
      origin_context: 'web',
      customer_email: userEmail || undefined,
      line_items: [
        {
          price_data: {
            currency: currCode.toLowerCase(),
            product_data: {
              name: `HalalMate ${points.toLocaleString()} Live Points`,
              description: 'In-app points for HalalMate Live Studio gifts & stage support',
            },
            unit_amount: unitAmount,
          },
          quantity: 1,
        },
      ],
      metadata: {
        points: String(points),
        userId,
        userEmail,
      },
      success_url: `${FRONTEND_URL}/live.html?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${FRONTEND_URL}/live.html?checkout=cancel`,
    });

    return res.status(200).json({ url: session.url, id: session.id });
  } catch (err) {
    console.error('create-checkout-session error:', err);
    return res.status(500).json({ error: err.message || 'Checkout session failed.' });
  }
});

router.post('/create-invoice', async (req, res) => {
  try {
    const { email, name, description = 'HalalMate Live Points & Platform Billing', amount, currency = 'USD' } = req.body || {};
    const currCode = String(currency).toUpperCase();
    const numAmount = Number(amount || 0);

    if (!email || numAmount <= 0) {
      return res.status(400).json({ error: 'Valid email and positive amount are required.' });
    }

    const customers = await stripe.customers.list({ email: email.trim(), limit: 1 });
    const customer =
      customers.data[0] ||
      (await stripe.customers.create({
        email: email.trim(),
        name: name ? String(name).trim() : undefined,
      }));

    const invoice = await stripe.invoices.create({
      customer: customer.id,
      collection_method: 'send_invoice',
      days_until_due: 7,
      auto_advance: true,
    });

    await stripe.invoiceItems.create({
      customer: customer.id,
      invoice: invoice.id,
      amount: toUnitAmount(numAmount, currCode),
      currency: currCode.toLowerCase(),
      description,
    });

    const finalized = await stripe.invoices.finalizeInvoice(invoice.id);
    return res.status(200).json({
      invoiceId: finalized.id,
      invoiceNumber: finalized.number,
      hostedInvoiceUrl: finalized.hosted_invoice_url,
      status: finalized.status,
    });
  } catch (err) {
    console.error('create-invoice error:', err);
    return res.status(500).json({ error: err.message || 'Invoice creation failed.' });
  }
});

router.post('/connect/onboard', async (req, res) => {
  try {
    const { email, country = 'US', accountId } = req.body || {};
    let acctId = accountId;

    if (!acctId) {
      const account = await stripe.accounts.create({
        type: 'express',
        country: String(country).toUpperCase(),
        email: email ? String(email).trim() : undefined,
        capabilities: {
          transfers: { requested: true },
        },
      });
      acctId = account.id;
    }

    const accountLink = await stripe.accountLinks.create({
      account: acctId,
      refresh_url: `${FRONTEND_URL}/live.html?connect=refresh`,
      return_url: `${FRONTEND_URL}/live.html?connect=return&account_id=${acctId}`,
      type: 'account_onboarding',
    });

    return res.status(200).json({ accountId: acctId, url: accountLink.url });
  } catch (err) {
    console.error('connect/onboard error:', err);
    return res.status(500).json({ error: err.message || 'Stripe Connect onboarding failed.' });
  }
});

router.post('/connect/payout', async (req, res) => {
  try {
    const { destinationAccountId, grossAmount, currency = 'USD' } = req.body || {};
    const gross = Number(grossAmount || 0);
    const currCode = String(currency).toUpperCase();

    if (!destinationAccountId || gross <= 0) {
      return res.status(400).json({ error: 'destinationAccountId and positive grossAmount are required.' });
    }

    const hostPayoutMajor = Number((gross * 0.6).toFixed(2));
    const transfer = await stripe.transfers.create({
      amount: toUnitAmount(hostPayoutMajor, currCode),
      currency: currCode.toLowerCase(),
      destination: destinationAccountId,
      description: 'HalalMate Live host payout (60% share)',
    });

    return res.status(200).json({
      transferId: transfer.id,
      grossAmount: gross,
      hostPayoutAmount: hostPayoutMajor,
      currency: currCode,
    });
  } catch (err) {
    console.error('connect/payout error:', err);
    return res.status(500).json({ error: err.message || 'Connect transfer failed.' });
  }
});

router.post('/webhook', async (req, res) => {
  const sig = req.headers['stripe-signature'];
  let event;

  try {
    event = stripe.webhooks.constructEvent(req.body, sig, process.env.STRIPE_WEBHOOK_SECRET);
  } catch (err) {
    console.error('Webhook signature error:', err.message);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  if (event.type === 'checkout.session.completed') {
    const session = event.data.object;
    const ptsToAdd = parseInt(session.metadata?.points || '0', 10);
    const email = String(session.metadata?.userEmail || session.customer_details?.email || '')
      .trim()
      .toLowerCase();

    if (ptsToAdd > 0 && email) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(
          `CREATE TABLE IF NOT EXISTS stripe_events (
            event_id TEXT PRIMARY KEY,
            created_at TIMESTAMPTZ DEFAULT NOW()
          )`
        );
        const inserted = await client.query(
          `INSERT INTO stripe_events (event_id) VALUES ($1) ON CONFLICT DO NOTHING RETURNING event_id`,
          [event.id]
        );
        if (inserted.rows.length > 0) {
          await client.query(
            `UPDATE users SET points_balance = COALESCE(points_balance, 0) + $1 WHERE LOWER(email) = $2`,
            [ptsToAdd, email]
          );
        }
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        console.error('Webhook DB error:', err);
        return res.status(500).json({ error: 'DB update failed' });
      } finally {
        client.release();
      }
    }
  }

  return res.status(200).json({ received: true });
});

module.exports = router;
