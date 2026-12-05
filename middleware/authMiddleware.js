const jwt = require('jsonwebtoken');

const CANDIDATE_SECRETS = [
  process.env.JWT_SECRET,
  'halalmate_super_secret_key',
  'your_jwt_secret_key'
].filter(Boolean);

function verifyWithFallback(token) {
  let lastError = null;
  for (const secret of CANDIDATE_SECRETS) {
    try {
      return jwt.verify(token, secret);
    } catch (err) {
      lastError = err;
      if (err && err.name === 'TokenExpiredError') {
        break;
      }
    }
  }
  throw lastError || new Error('Invalid token');
}

const authMiddleware = (req, res, next) => {
  const authHeader = req.headers['authorization'];
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Access denied. No token provided.' });
  }

  const token = authHeader.split(' ')[1];
  try {
    const decoded = verifyWithFallback(token);
    req.user = decoded; // { id, email, ... }
    next();
  } catch (err) {
    return res.status(403).json({ error: 'Invalid or expired token.' });
  }
};

module.exports = authMiddleware;