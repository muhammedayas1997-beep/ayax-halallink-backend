const crypto = require("crypto");
const appleSignin = require("apple-signin-auth");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { PrismaClient } = require("@prisma/client");

const prisma = new PrismaClient();

function signAppToken(user) {
  return jwt.sign(
    {
      id: user.id,
      email: user.email,
      role: "user",
    },
    process.env.JWT_SECRET || "dev_secret_change_me",
    { expiresIn: "30d" }
  );
}

function buildUniqueUsername(emailOrSub) {
  const base = String(emailOrSub || "member")
    .split("@")[0]
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, "")
    .slice(0, 14) || "member";
  const suffix = crypto.randomBytes(2).toString("hex");
  return `${base}_${suffix}`;
}

async function handleAppleSignIn(req, res) {
  try {
    const {
      identityToken,
      email: bodyEmail,
      fullName: bodyFullName,
      userIdentifier: bodyAppleSub,
    } = req.body || {};

    if (!identityToken || typeof identityToken !== "string") {
      return res.status(400).json({
        error: "identityToken is required for Apple Sign-In.",
      });
    }

    const audiences = [
      process.env.APPLE_CLIENT_ID,
      process.env.APPLE_SERVICE_ID,
    ].filter(Boolean);

    const applePayload = await appleSignin.verifyIdToken(identityToken, {
      ...(audiences.length > 0 ? { audience: audiences } : {}),
      ignoreExpiration: false,
    });

    const appleSub = String(applePayload.sub || bodyAppleSub || "").trim();
    const verifiedEmail = String(applePayload.email || bodyEmail || "")
      .trim()
      .toLowerCase();

    if (!appleSub && !verifiedEmail) {
      return res.status(401).json({
        error: "Unable to verify Apple account identity.",
      });
    }

    const relayEmail = appleSub
      ? `${appleSub}@privaterelay.appleid.com`.toLowerCase()
      : "";

    const lookupEmails = [verifiedEmail, relayEmail].filter(Boolean);

    let user = await prisma.user.findFirst({
      where: {
        email: { in: lookupEmails },
      },
    });

    const finalEmail = user?.email || verifiedEmail || relayEmail;
    const cleanFullName =
      String(bodyFullName || "").trim() ||
      user?.fullName ||
      finalEmail.split("@")[0] ||
      "Jaliq Nikah Member";

    if (!user) {
      const randomPassword = crypto.randomBytes(24).toString("hex");
      const hashedPassword = await bcrypt.hash(randomPassword, 10);

      user = await prisma.user.create({
        data: {
          email: finalEmail,
          password: hashedPassword,
          fullName: cleanFullName,
          username: buildUniqueUsername(appleSub || finalEmail),
          country: "Nigeria",
          points: 100,
          status: "Active",
        },
      });
    } else if (
      bodyFullName &&
      String(bodyFullName).trim() &&
      (!user.fullName || user.fullName === user.email.split("@")[0])
    ) {
      user = await prisma.user.update({
        where: { id: user.id },
        data: { fullName: String(bodyFullName).trim() },
      });
    }

    if (user.status && user.status.toLowerCase() === "suspended") {
      return res.status(403).json({
        error: "Your account is currently suspended.",
      });
    }

    const token = signAppToken(user);

    return res.status(200).json({
      message: "Apple sign-in successful.",
      token,
      role: "user",
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        name: user.fullName,
        username: user.username,
        gender: user.gender || "",
        country: user.country || "Nigeria",
        role: "user",
        points: user.points,
        status: user.status,
      },
    });
  } catch (err) {
    console.error("Apple Sign-In error:", err);
    return res.status(401).json({
      error: "Invalid or expired Apple identityToken.",
      message: err?.message || "Apple token verification failed.",
    });
  }
}

module.exports = { handleAppleSignIn };