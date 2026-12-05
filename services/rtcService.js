const { generateToken04 } = require('zego-server-assistant');

// Replace with your credentials from ZEGOCLOUD Admin Console (https://console.zegocloud.com)
const rawAppId = process.env.ZEGO_APP_ID || '123456789';
const APP_ID = parseInt(rawAppId, 10);
const SERVER_SECRET = String(process.env.ZEGO_SERVER_SECRET || '').trim();

exports.generateZegoToken = (userId, roomId) => {
  const cleanUserId = String(userId ?? '').trim();
  const cleanRoomId = String(roomId ?? '').trim();

  if (!cleanUserId) {
    throw new Error('userId is required to generate Zego token.');
  }

  if (!cleanRoomId) {
    throw new Error('roomId is required to generate Zego token.');
  }

  if (!Number.isFinite(APP_ID) || APP_ID <= 0) {
    throw new Error('Invalid ZEGO_APP_ID configuration.');
  }

  if (!SERVER_SECRET || SERVER_SECRET.length < 32) {
    throw new Error('ZEGO_SERVER_SECRET must be configured with at least 32 characters.');
  }

  const effectiveTimeInSeconds = 3600; // Token valid for 1 hour
  const payload = '';

  const token = generateToken04(
    APP_ID,
    cleanUserId,
    SERVER_SECRET,
    effectiveTimeInSeconds,
    payload
  );

  if (!token) {
    throw new Error('ZEGOCLOUD returned an empty token.');
  }

  return {
    appId: APP_ID,
    roomId: cleanRoomId,
    userId: cleanUserId,
    expiresIn: effectiveTimeInSeconds,
    token
  };
};