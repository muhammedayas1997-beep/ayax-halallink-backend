const pool = require('../config/db');
const https = require('https');

const EXCHANGE_RATES = {
  NGN: 10,      // 1 point = 10 NGN
  USD: 0.0065,  // 1 point = $0.0065 USD
  EUR: 0.0060,
  GBP: 0.0052,
  KES: 0.85
};

const AFRICAN_CURRENCIES = ['NGN', 'GHS', 'KES', 'ZAR'];

exports.requestGlobalWithdrawal = async (req, res) => {
  const client = await pool.connect();

  try {
    const userId = req.user.id;
    const {
      pointsToRedeem,
      payoutCurrency = 'USD',
      bankCountry,
      bankName,
      accountNumber,
      routingNumber,
      swiftBic,
      accountName
    } = req.body;

    const numericPoints = Number(pointsToRedeem);
    if (!Number.isFinite(numericPoints) || numericPoints < 1000) {
      client.release();
      return res.status(400).json({ error: 'Minimum points for withdrawal is 1,000 points.' });
    }

    if (!bankName || !accountNumber || !accountName) {
      client.release();
      return res.status(400).json({
        error: 'Bank name, account number, and account name are required.'
      });
    }

    await client.query('BEGIN');

    // Lock user row to prevent double-spend race condition
    const userRes = await client.query(
      `SELECT id, full_name, email, points_balance
       FROM users
       WHERE id = $1
       FOR UPDATE`,
      [userId]
    );

    if (userRes.rows.length === 0) {
      await client.query('ROLLBACK');
      client.release();
      return res.status(404).json({ error: 'User not found.' });
    }

    const userRow = userRes.rows[0];
    const currentBalance = Number(userRow.points_balance ?? 0) || 0;
    const userEmail = userRow.email;
    const userName = userRow.full_name || userEmail || 'HalalMate Member';
    const userHandle = `@${String(userEmail || 'member').split('@')[0].replace(/[^a-zA-Z0-9_]/g, '_')}`;

    if (currentBalance < numericPoints) {
      await client.query('ROLLBACK');
      client.release();
      return res.status(400).json({ error: 'Insufficient points balance.' });
    }

    const currency = String(payoutCurrency || 'USD').toUpperCase();
    const rate = EXCHANGE_RATES[currency] ?? EXCHANGE_RATES.USD;
    const totalLocalValue = numericPoints * rate;
    const userNetAmount = Number((totalLocalValue * 0.60).toFixed(2));
    const platformCommission = Number((totalLocalValue * 0.40).toFixed(2));
    const gatewayUsed = AFRICAN_CURRENCIES.includes(currency) ? 'paystack' : 'stripe_global';

    // Deduct points from user balance
    const updatedUserRes = await client.query(
      `UPDATE users
       SET points_balance = points_balance - $1
       WHERE id = $2
       RETURNING points_balance`,
      [numericPoints, userId]
    );

    const remainingBalance = Number(updatedUserRes.rows[0]?.points_balance ?? 0);

    // Record withdrawal request in global_withdrawals
    const withdrawalRes = await client.query(
      `INSERT INTO global_withdrawals
       (user_id, points_redeemed, payout_currency, local_amount, user_net_amount, platform_commission, gateway_used, bank_country, bank_name, account_number, routing_number, swift_bic, account_name, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'Pending')
       RETURNING *`,
      [
        userId,
        numericPoints,
        currency,
        Number(totalLocalValue.toFixed(2)),
        userNetAmount,
        platformCommission,
        gatewayUsed,
        bankCountry || null,
        String(bankName).trim(),
        String(accountNumber).trim(),
        routingNumber || null,
        swiftBic || null,
        String(accountName).trim()
      ]
    );

    // Record transaction in point_transactions ledger
    try {
      await client.query(
        `INSERT INTO point_transactions (user_id, amount, transaction_type, description)
         VALUES ($1, $2, 'withdrawal_request', $3)`,
        [
          userId,
          -numericPoints,
          `Withdrawal of ${userNetAmount.toFixed(2)} ${currency} (${bankName} • ${accountNumber})`
        ]
      );
    } catch (ledgerErr) {
      console.warn('Point ledger log skipped:', ledgerErr.message);
    }

    // Create notification record for user
    try {
      await client.query(
        `INSERT INTO notifications (user_id, title, message, type, is_read)
         VALUES ($1, $2, $3, 'payment', false)`,
        [
          userId,
          'Withdrawal Request Submitted',
          `Your withdrawal request of ${userNetAmount.toFixed(2)} ${currency} to ${bankName} (${accountNumber}) is pending review.`
        ]
      );
    } catch (notifErr) {
      console.warn('Notification insert skipped:', notifErr.message);
    }

    await client.query('COMMIT');
    client.release();

    const createdWithdrawal = withdrawalRes.rows[0];
    const withdrawalId = createdWithdrawal.withdrawal_id || createdWithdrawal.id;

    if (gatewayUsed === 'paystack') {
      console.log(`Processing Paystack Transfer for ${userEmail}: ${userNetAmount} ${currency}`);
    } else {
      console.log(`Processing Global Stripe Payout for ${userEmail}: ${userNetAmount} ${currency}`);
    }

    return res.status(201).json({
      success: true,
      message: `Withdrawal request of ${userNetAmount.toFixed(2)} ${currency} submitted successfully via ${gatewayUsed.toUpperCase()}.`,
      withdrawalId,
      id: withdrawalId,
      netAmount: userNetAmount,
      currency,
      newBalance: remainingBalance,
      withdrawal: {
        id: withdrawalId,
        withdrawal_id: withdrawalId,
        userId,
        userName,
        userHandle,
        amountUsd: currency === 'USD' ? userNetAmount : Number(totalLocalValue.toFixed(2)),
        user_net_amount: userNetAmount,
        payout_currency: currency,
        pointsRedeemed: numericPoints,
        bankName: String(bankName).trim(),
        accountNumber: String(accountNumber).trim(),
        accountHolder: String(accountName).trim(),
        status: 'Pending',
        requestedAt: new Date().toLocaleString()
      }
    });
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (_) {}
    client.release();

    console.error('Global Withdrawal Error:', err.message);
    return res.status(500).json({ error: 'Internal server error processing global payout.' });
  }
};