const express = require("express");
const router = express.Router();
const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

// Idan kuna da auth middleware na JWT, ku haɗa shi a nan
function optionalAuth(req, res, next) {
  const authHeader = req.headers.authorization || "";
  if (authHeader.startsWith("Bearer ")) {
    try {
      const jwt = require("jsonwebtoken");
      const token = authHeader.split(" ")[1];
      const decoded = jwt.verify(token, process.env.JWT_SECRET || "halalmate_secret");
      req.userId = decoded.id || decoded.userId || decoded.sub;
    } catch (_) {}
  }
  next();
}

router.put("/api/profile", optionalAuth, async (req, res) => {
  try {
    const body = req.body || {};
    const email = (body.email || "").trim().toLowerCase();
    const userId = req.userId || body.userId;

    if (!userId && !email) {
      return res.status(400).json({ success: false, message: "Email or userId is required" });
    }

    const dataToUpdate = {};
    if (body.gender !== undefined) dataToUpdate.gender = body.gender;
    if (body.age !== undefined && body.age !== "") dataToUpdate.age = Number(body.age);
    if (body.country !== undefined) dataToUpdate.country = body.country;
    if (body.city !== undefined) dataToUpdate.city = body.city;
    if (body.profession !== undefined) dataToUpdate.profession = body.profession;
    if (body.maritalStatus !== undefined) dataToUpdate.maritalStatus = body.maritalStatus;
    if (body.religiousFocus !== undefined) dataToUpdate.religiousFocus = body.religiousFocus;
    if (body.waliContact !== undefined) dataToUpdate.waliContact = body.waliContact;
    if (body.bio !== undefined) dataToUpdate.bio = body.bio;
    if (body.avatarUrl !== undefined) dataToUpdate.avatarUrl = body.avatarUrl;
    if (body.preferredGender !== undefined) dataToUpdate.preferredGender = body.preferredGender;
    if (body.preferredCountry !== undefined) dataToUpdate.preferredCountry = body.preferredCountry;
    if (body.minAge !== undefined && body.minAge !== "") dataToUpdate.minAge = Number(body.minAge);
    if (body.maxAge !== undefined && body.maxAge !== "") dataToUpdate.maxAge = Number(body.maxAge);
    if (body.preferredCharacter !== undefined) dataToUpdate.preferredCharacter = body.preferredCharacter;
    if (body.idealSpouseDetails !== undefined) dataToUpdate.idealSpouseDetails = body.idealSpouseDetails;

    const updatedUser = await prisma.user.update({
      where: userId ? { id: userId } : { email },
      data: dataToUpdate,
    });

    return res.json({ success: true, user: updatedUser });
  } catch (err) {
    console.error("Error updating profile in DB:", err);
    return res.status(500).json({ success: false, message: "Failed to save profile to database" });
  }
});

module.exports = router;
