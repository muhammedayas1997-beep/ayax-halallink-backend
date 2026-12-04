CREATE TABLE IF NOT EXISTS notifications (
  id SERIAL PRIMARY KEY,
  user_id VARCHAR(128) NOT NULL,
  actor_id VARCHAR(128),
  type VARCHAR(40) NOT NULL,
  title VARCHAR(160) NOT NULL,
  message TEXT NOT NULL,
  reference_id VARCHAR(128),
  is_read BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_read
ON notifications (user_id, is_read, created_at DESC);

SELECT id, user_id, type, title, message, is_read, created_at
FROM notifications
ORDER BY created_at DESC, id DESC
LIMIT 20;
