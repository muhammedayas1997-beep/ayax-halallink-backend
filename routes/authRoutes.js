const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { handleAppleSignIn } = require("../controllers/appleAuthController");
const nodemailer = require('nodemailer');

const router = express.Router();
const authController = require('../controllers/authController');

const { registerUser, loginUser, forgotPassword, resetPassword } = authController || {};

let authMiddleware = null;
try {
  authMiddleware = require('../middleware/authMiddleware');
} catch (_) {
  // Optional if authMiddleware is mounted separately
}

const resetTokensStore = new Map();

async function sendPasswordResetEmail({ toEmail, resetToken, resetUrl }) {
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS) {
    console.log(`[DEV RESET TOKEN] Email: ${toEmail} | Token: ${resetToken} | Link: ${resetUrl}`);
    return;
  }

  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: String(process.env.SMTP_SECURE || 'false') === 'true',
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });

  const fromAddress = process.env.MAIL_FROM || process.env.SMTP_USER;

  await transporter.sendMail({
    from: `"HalalMate" <${fromAddress}>`,
    to: toEmail,
    subject: 'HalalMate — Password Reset Instructions',
    text:
      `Assalamu Alaikum,\n\n` +
      `We received a request to reset your HalalMate password.\n` +
      `Reset Token: ${resetToken}\n` +
      `Reset Link: ${resetUrl}\n\n` +
      `This token expires in 30 minutes. If you did not request this, please ignore this email.`,
    html: `
      <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #0f172a;">
        <h2 style="color: #0E6B50;">HalalMate Password Reset</h2>
        <p>We received a request to reset your password.</p>
        <p><strong>Reset Token:</strong> <code>${resetToken}</code></p>
        <p>Or open this link: <a href="${resetUrl}">${resetUrl}</a></p>
        <p style="font-size: 12px; color: #64748b;">Expires in 30 minutes. If you did not request this, ignore this email.</p>
      </div>
    `,
  });
}

async function defaultForgotPasswordHandler(req, res) {
  try {
    const rawEmail =
      req.body && req.body.email ? String(req.body.email).trim().toLowerCase() : '';
    if (!rawEmail || !rawEmail.includes('@') || !rawEmail.includes('.')) {
      return res.status(400).json({ error: 'Please provide a valid email address.' });
    }

    const user = global.__HALALMATE_USERS__
      ? global.__HALALMATE_USERS__.find((u) => String(u.email || '').toLowerCase() === rawEmail)
      : null;

    if (user) {
      const resetToken = crypto.randomBytes(20).toString('hex');
      const expiresAt = Date.now() + 30 * 60 * 1000;

      resetTokensStore.set(rawEmail, {
        token: resetToken,
        expiresAt,
        used: false,
      });

      const frontendBase = (
        process.env.FRONTEND_URL || 'https://halalmate-nikah.example.com'
      ).replace(/\/+$/, '');
      const resetUrl = `${frontendBase}/reset-password?email=${encodeURIComponent(
        rawEmail
      )}&token=${encodeURIComponent(resetToken)}`;

      await sendPasswordResetEmail({
        toEmail: rawEmail,
        resetToken,
        resetUrl,
      });
    }

    return res.status(200).json({
      message: `If an account exists for ${rawEmail}, password reset instructions have been sent.`,
    });
  } catch (err) {
    console.error('Forgot password error:', err);
    return res.status(500).json({ error: 'Unable to process password reset request.' });
  }
}

async function defaultResetPasswordHandler(req, res) {
  try {
    const email =
      req.body && req.body.email ? String(req.body.email).trim().toLowerCase() : '';
    const token =
      req.body && req.body.token ? String(req.body.token).trim() : '';
    const newPassword =
      req.body && req.body.newPassword ? String(req.body.newPassword) : '';

    if (!email || !token || newPassword.length < 6) {
      return res.status(400).json({
        error: 'Email, reset token, and a new password (at least 6 characters) are required.',
      });
    }

    const record = resetTokensStore.get(email);
    if (!record || record.used || record.token !== token || Date.now() > record.expiresAt) {
      return res.status(400).json({ error: 'Invalid or expired reset token.' });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);

    if (global.__HALALMATE_USERS__) {
      const user = global.__HALALMATE_USERS__.find(
        (u) => String(u.email || '').toLowerCase() === email
      );
      if (user) {
        user.passwordHash = hashedPassword;
      }
    }

    record.used = true;
    resetTokensStore.set(email, record);

    return res.status(200).json({
      message: 'Password has been reset successfully. You can now sign in.',
    });
  } catch (err) {
    console.error('Reset password error:', err);
    return res.status(500).json({ error: 'Unable to reset password.' });
  }
}

router.post('/register', registerUser);
router.post('/login', loginUser);
router.post(
  '/forgot-password',
  typeof forgotPassword === 'function' ? forgotPassword : defaultForgotPasswordHandler
);
router.post(
  '/reset-password',
  typeof resetPassword === 'function' ? resetPassword : defaultResetPasswordHandler
);
router.post("/oauth", handleAppleSignIn);
router.post("/apple", handleAppleSignIn);

// Optional helper endpoint don duba mai shiga yanzu idan akwai Bearer token
if (typeof authMiddleware === 'function') {
  router.get('/me', authMiddleware, (req, res) => {
    const user = req.user || {};
    return res.status(200).json({
      success: true,
      user,
    });
  });
}

module.exports = router;