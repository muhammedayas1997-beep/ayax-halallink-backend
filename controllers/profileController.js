const pool = require('../config/db');

function normalizeHobbies(input) {
  if (Array.isArray(input)) {
    return input.map((item) => String(item).trim()).filter(Boolean);
  }
  if (typeof input === 'string' && input.trim()) {
    return input.split(',').map((item) => item.trim()).filter(Boolean);
  }
  return [];
}

function parseOptionalInt(val) {
  if (val === undefined || val === null || val === '') return null;
  const num = parseInt(val, 10);
  return Number.isFinite(num) ? num : null;
}

function normalizeGender(raw) {
  if (!raw) return null;
  const val = String(raw).trim().toLowerCase();
  if (val === 'male' || val === 'm' || val === 'namiji') return 'male';
  if (val === 'female' || val === 'f' || val === 'mace') return 'female';
  return val;
}

exports.completeOnboarding = async (req, res) => {
  const client = await pool.connect();

  try {
    const userId = req.user.id;
    const {
      gender,
      age,
      country,
      city,
      bio,
      hobbies,
      photoUrl,
      blurPhoto,
      spouseAgeMin,
      spouseAgeMax,
      spouseReligiosity,
      spouseMadhab,
      spouseCountry
    } = req.body;

    const cleanGender = normalizeGender(gender);
    const parsedAge = parseOptionalInt(age);
    const parsedMinAge = parseOptionalInt(spouseAgeMin);
    const parsedMaxAge = parseOptionalInt(spouseAgeMax);
    const hobbiesArr = normalizeHobbies(hobbies);
    const shouldBlur = typeof blurPhoto === 'boolean' ? blurPhoto : false;

    await client.query('BEGIN');

    if (cleanGender) {
      await client.query('UPDATE users SET gender = $1 WHERE id = $2', [cleanGender, userId]);
    }

    const existing = await client.query('SELECT id FROM profiles WHERE user_id = $1', [userId]);

    try {
      if (existing.rows.length > 0) {
        await client.query(
          `UPDATE profiles SET
            age = $1,
            country = $2,
            city = $3,
            bio = $4,
            hobbies = $5,
            photo_url = $6,
            blur_photo = $7,
            spouse_age_min = $8,
            spouse_age_max = $9,
            spouse_religiosity = $10,
            spouse_madhab = $11,
            spouse_country = $12,
            updated_at = CURRENT_TIMESTAMP
           WHERE user_id = $13`,
          [
            parsedAge,
            country || null,
            city || null,
            bio || null,
            hobbiesArr,
            photoUrl || null,
            shouldBlur,
            parsedMinAge,
            parsedMaxAge,
            spouseReligiosity || null,
            spouseMadhab || null,
            spouseCountry || null,
            userId
          ]
        );
      } else {
        await client.query(
          `INSERT INTO profiles (
            user_id, age, country, city, bio, hobbies, photo_url, blur_photo,
            spouse_age_min, spouse_age_max, spouse_religiosity, spouse_madhab, spouse_country
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
          [
            userId,
            parsedAge,
            country || null,
            city || null,
            bio || null,
            hobbiesArr,
            photoUrl || null,
            shouldBlur,
            parsedMinAge,
            parsedMaxAge,
            spouseReligiosity || null,
            spouseMadhab || null,
            spouseCountry || null
          ]
        );
      }
    } catch (colErr) {
      if (colErr.code !== '42703') throw colErr;

      if (existing.rows.length > 0) {
        await client.query(
          `UPDATE profiles SET
            age = $1,
            country = $2,
            city = $3,
            bio = $4,
            photo_url = $5,
            blur_photo = $6,
            updated_at = CURRENT_TIMESTAMP
           WHERE user_id = $7`,
          [parsedAge, country || null, city || null, bio || null, photoUrl || null, shouldBlur, userId]
        );
      } else {
        await client.query(
          `INSERT INTO profiles (
            user_id, age, country, city, bio, photo_url, blur_photo
          ) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [userId, parsedAge, country || null, city || null, bio || null, photoUrl || null, shouldBlur]
        );
      }
    }

    await client.query('COMMIT');
    client.release();

    return res.status(200).json({
      success: true,
      message: 'Onboarding completed successfully!'
    });
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (_) {}
    client.release();

    console.error('Onboarding Error:', err.message);
    return res.status(500).json({ error: 'Server error saving profile setup.' });
  }
};

// 1. Update Existing Profile Information
exports.updateProfile = async (req, res) => {
  try {
    const userId = req.user.id;
    const {
      age,
      country,
      city,
      bio,
      hobbies,
      photoUrl,
      blurPhoto,
      spouseAgeMin,
      spouseAgeMax,
      spouseReligiosity,
      spouseMadhab,
      spouseCountry,
      gender
    } = req.body;

    const cleanGender = normalizeGender(gender);
    if (cleanGender) {
      await pool.query('UPDATE users SET gender = $1 WHERE id = $2', [cleanGender, userId]);
    }

    const parsedAge = parseOptionalInt(age);
    const parsedMinAge = parseOptionalInt(spouseAgeMin);
    const parsedMaxAge = parseOptionalInt(spouseAgeMax);
    const hasHobbies = hobbies !== undefined;
    const hobbiesArr = hasHobbies ? normalizeHobbies(hobbies) : null;
    const cleanBlur = typeof blurPhoto === 'boolean' ? blurPhoto : null;

    const existing = await pool.query('SELECT id FROM profiles WHERE user_id = $1', [userId]);

    if (existing.rows.length === 0) {
      await pool.query(
        `INSERT INTO profiles (user_id, age, country, city, bio, photo_url, blur_photo)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          userId,
          parsedAge,
          country || null,
          city || null,
          bio || null,
          photoUrl || null,
          cleanBlur ?? false
        ]
      );
    }

    try {
      await pool.query(
        `UPDATE profiles SET
          age = COALESCE($1, age),
          country = COALESCE($2, country),
          city = COALESCE($3, city),
          bio = COALESCE($4, bio),
          hobbies = COALESCE($5, hobbies),
          photo_url = COALESCE($6, photo_url),
          blur_photo = COALESCE($7, blur_photo),
          spouse_age_min = COALESCE($8, spouse_age_min),
          spouse_age_max = COALESCE($9, spouse_age_max),
          spouse_religiosity = COALESCE($10, spouse_religiosity),
          spouse_madhab = COALESCE($11, spouse_madhab),
          spouse_country = COALESCE($12, spouse_country),
          updated_at = CURRENT_TIMESTAMP
         WHERE user_id = $13`,
        [
          parsedAge,
          country ?? null,
          city ?? null,
          bio ?? null,
          hobbiesArr,
          photoUrl ?? null,
          cleanBlur,
          parsedMinAge,
          parsedMaxAge,
          spouseReligiosity ?? null,
          spouseMadhab ?? null,
          spouseCountry ?? null,
          userId
        ]
      );
    } catch (colErr) {
      if (colErr.code !== '42703') throw colErr;
      await pool.query(
        `UPDATE profiles SET
          age = COALESCE($1, age),
          country = COALESCE($2, country),
          city = COALESCE($3, city),
          bio = COALESCE($4, bio),
          photo_url = COALESCE($5, photo_url),
          blur_photo = COALESCE($6, blur_photo),
          updated_at = CURRENT_TIMESTAMP
         WHERE user_id = $7`,
        [parsedAge, country ?? null, city ?? null, bio ?? null, photoUrl ?? null, cleanBlur, userId]
      );
    }

    return res.status(200).json({
      success: true,
      message: 'Profile updated successfully!'
    });
  } catch (err) {
    console.error('Update Profile Error:', err.message);
    return res.status(500).json({ error: 'Server error updating profile.' });
  }
};

// 2. Delete Account Permanently (GDPR / User Choice)
exports.deleteMyAccount = async (req, res) => {
  try {
    const userId = req.user.id;

    const deleted = await pool.query(
      'DELETE FROM users WHERE id = $1 RETURNING id',
      [userId]
    );

    if (deleted.rows.length === 0) {
      return res.status(404).json({ error: 'Account not found.' });
    }

    return res.status(200).json({
      success: true,
      message: 'Account and all associated data deleted permanently.'
    });
  } catch (err) {
    console.error('Delete Account Error:', err.message);
    return res.status(500).json({ error: 'Server error deleting account.' });
  }
};