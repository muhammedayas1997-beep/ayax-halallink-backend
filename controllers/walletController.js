const pool = require('../config/db');

// HalalMate Charge Configuration
const CHARGES = {
  chat_message: 2,        // 2 points per chat message
  photo_send: 5,          // 5 points per photo sent
  voice_call_per_min: 10, // 10 points per voice call minute
  video_call_per_min: 20  // 20 points per video call minute
};

function parsePositiveInt(val) {
  const num = Number(val);
  return Number.isFinite(num) ? Math.floor(num) : NaN;
}

// 1. Deduct Points (Chat, Photo, or Voice/Video Calls)
exports.deductPoints = async (req, res) => {
  const client = await pool.connect();

  try {
    const userId = req.user.id;
    const { actionType, amount } = req.body;

    const customAmount = amount !== undefined && amount !== null && amount !== ''
      ? Number(amount)
      : null;
    const cost = customAmount && customAmount > 0
      ? Math.ceil(customAmount)
      : (CHARGES[actionType] || 1);

    await client.query('BEGIN');

    const userRes = await client.query(
      'SELECT id, points_balance FROM users WHERE id = $1 FOR UPDATE',
      [userId]
    );

    if (userRes.rows.length === 0) {
      await client.query('ROLLBACK');
      client.release();
      return res.status(404).json({ error: 'User not found.' });
    }

    const currentBalance = Number(userRes.rows[0].points_balance ?? 0) || 0;

    if (currentBalance < cost) {
      await client.query('ROLLBACK');
      client.release();
      return res.status(402).json({
        error: 'Your points have run out. Please recharge starting from $1 / ₦1,000 (100 points).',
        balance: currentBalance,
        required: cost
      });
    }

    const newBalance = currentBalance - cost;

    await client.query(
      'UPDATE users SET points_balance = $1 WHERE id = $2',
      [newBalance, userId]
    );

    try {
      await client.query(
        `INSERT INTO point_transactions (user_id, amount, transaction_type, description)
         VALUES ($1, $2, $3, $4)`,
        [userId, -cost, actionType || 'usage_charge', `Charge for ${actionType || 'usage_charge'}`]
      );
    } catch (txErr) {
      console.warn('Point ledger insert skipped:', txErr.message);
    }

    await client.query('COMMIT');
    client.release();

    return res.status(200).json({
      success: true,
      deducted: cost,
      remainingPoints: newBalance,
      points_balance: newBalance
    });
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (_) {}
    client.release();

    console.error('Deduct Points Error:', err.message);
    return res.status(500).json({ error: 'Server error during points deduction.' });
  }
};

// 2. Send Gift (TikTok Style in Chat or Live Streams)
exports.sendGift = async (req, res) => {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    const senderId = req.user.id;
    const { recipientId, giftId } = req.body;

    if (!recipientId || !giftId) {
      await client.query('ROLLBACK');
      client.release();
      return res.status(400).json({ error: 'recipientId and giftId are required.' });
    }

    if (String(senderId) === String(recipientId)) {
      await client.query('ROLLBACK');
      client.release();
      return res.status(400).json({ error: 'You cannot send a gift to yourself.' });
    }

    const giftRes = await client.query('SELECT * FROM gifts WHERE gift_id = $1', [giftId]);
    if (giftRes.rows.length === 0) {
      await client.query('ROLLBACK');
      client.release();
      return res.status(404).json({ error: 'Gift not found.' });
    }
    const gift = giftRes.rows[0];
    const giftCost = Number(gift.cost_in_points || 0);

    if (!Number.isFinite(giftCost) || giftCost <= 0) {
      await client.query('ROLLBACK');
      client.release();
      return res.status(400).json({ error: 'Invalid gift point cost.' });
    }

    const [senderRes, recipientRes] = await Promise.all([
      client.query('SELECT id, points_balance FROM users WHERE id = $1 FOR UPDATE', [senderId]),
      client.query('SELECT id, points_balance FROM users WHERE id = $1 FOR UPDATE', [recipientId])
    ]);

    if (senderRes.rows.length === 0) {
      await client.query('ROLLBACK');
      client.release();
      return res.status(404).json({ error: 'Sender not found.' });
    }

    if (recipientRes.rows.length === 0) {
      await client.query('ROLLBACK');
      client.release();
      return res.status(404).json({ error: 'Recipient not found.' });
    }

    const senderBalance = Number(senderRes.rows[0].points_balance ?? 0) || 0;
    if (senderBalance < giftCost) {
      await client.query('ROLLBACK');
      client.release();
      return res.status(402).json({
        error: 'Insufficient points to send this gift. Please recharge!',
        balance: senderBalance,
        required: giftCost
      });
    }

    const updatedSender = await client.query(
      'UPDATE users SET points_balance = points_balance - $1 WHERE id = $2 RETURNING points_balance',
      [giftCost, senderId]
    );

    await client.query(
      'UPDATE users SET points_balance = COALESCE(points_balance, 0) + $1 WHERE id = $2',
      [giftCost, recipientId]
    );

    try {
      await client.query(
        `INSERT INTO point_transactions (user_id, amount, transaction_type, description)
         VALUES ($1, $2, 'gift_sent', $3)`,
        [senderId, -giftCost, `Sent gift: ${gift.gift_name}`]
      );
      await client.query(
        `INSERT INTO point_transactions (user_id, amount, transaction_type, description)
         VALUES ($1, $2, 'gift_received', $3)`,
        [recipientId, giftCost, `Received gift: ${gift.gift_name}`]
      );
    } catch (txErr) {
      console.warn('Gift ledger insert skipped:', txErr.message);
    }

    await client.query('COMMIT');
    client.release();

    const remainingPoints = Number(updatedSender.rows[0]?.points_balance ?? 0);

    return res.status(200).json({
      success: true,
      message: `Successfully sent ${gift.gift_name}!`,
      remainingPoints,
      points_balance: remainingPoints
    });
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (_) {}
    client.release();

    console.error('Send Gift Error:', err.message);
    return res.status(500).json({ error: 'Server error sending gift.' });
  }
};

// 3. Request Cash Out (60% to User, 40% to HalalMate Platform)
exports.requestWithdrawal = async (req, res) => {
  const client = await pool.connect();

  try {
    const userId = req.user.id;
    const { pointsToRedeem, bankName, accountNumber, accountName } = req.body;

    const numericPoints = parsePositiveInt(pointsToRedeem);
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

    const userRes = await client.query(
      'SELECT id, full_name, email, points_balance FROM users WHERE id = $1 FOR UPDATE',
      [userId]
    );

    if (userRes.rows.length === 0) {
      await client.query('ROLLBACK');
      client.release();
      return res.status(404).json({ error: 'User not found.' });
    }

    const userRow = userRes.rows[0];
    const currentBalance = Number(userRow.points_balance ?? 0) || 0;

    if (currentBalance < numericPoints) {
      await client.query('ROLLBACK');
      client.release();
      return res.status(400).json({ error: 'You do not have enough points in your account.' });
    }

    // Calculation (100 points = $1 USD / ₦1,000 -> 1 point = 10 NGN)
    const totalValue = Number((numericPoints * 10).toFixed(2));
    const userNetAmount = Number((totalValue * 0.60).toFixed(2));
    const platformCommission = Number((totalValue * 0.40).toFixed(2));

    const updatedUserRes = await client.query(
      'UPDATE users SET points_balance = points_balance - $1 WHERE id = $2 RETURNING points_balance',
      [numericPoints, userId]
    );

    const withdrawalRes = await client.query(
      `INSERT INTO withdrawals
       (user_id, points_redeemed, naira_amount, user_net_amount, platform_commission, bank_name, account_number, account_name, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'Pending')
       RETURNING *`,
      [
        userId,
        numericPoints,
        totalValue,
        userNetAmount,
        platformCommission,
        String(bankName).trim(),
        String(accountNumber).trim(),
        String(accountName).trim()
      ]
    );

    try {
      await client.query(
        `INSERT INTO point_transactions (user_id, amount, transaction_type, description)
         VALUES ($1, $2, 'withdrawal_request', $3)`,
        [
          userId,
          -numericPoints,
          `Withdrawal request of ₦${userNetAmount.toLocaleString()} (${bankName} • ${accountNumber})`
        ]
      );
    } catch (txErr) {
      console.warn('Withdrawal ledger insert skipped:', txErr.message);
    }

    await client.query('COMMIT');
    client.release();

    const created = withdrawalRes.rows[0];
    const withdrawalId = created.withdrawal_id || created.id;
    const remainingPoints = Number(updatedUserRes.rows[0]?.points_balance ?? 0);

    return res.status(201).json({
      success: true,
      message: 'Withdrawal request submitted successfully. Payout will be processed within 24 hours.',
      withdrawalId,
      id: withdrawalId,
      netAmount: userNetAmount,
      remainingPoints,
      points_balance: remainingPoints
    });
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (_) {}
    client.release();

    console.error('Withdrawal Error:', err.message);
    return res.status(500).json({ error: 'Server error processing withdrawal.' });
  }
};