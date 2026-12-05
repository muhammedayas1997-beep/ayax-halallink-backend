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

function cleanTextOrNull(val) {
  if (val === undefined || val === null) return null;
  const str = String(val).trim();
  return str.length > 0 ? str : null;
}

function extractBody(req) {
  if (req && req.body && typeof req.body.profile === 'object' && req.body.profile !== null) {
    return { ...req.body, ...req.body.profile };
  }
  return req && req.body && typeof req.body === 'object' ? req.body : {};
}

async function resolveTargetUser(req) {
  const authUser = req.user || {};
  const headerEmail = req.headers['x-user-email']
    ? String(req.headers['x-user-email']).trim().toLowerCase()
    : null;
  const targetEmail = authUser.email
    ? String(authUser.email).trim().toLowerCase()
    : headerEmail;

  if (authUser.id !== undefined && authUser.id !== null && String(authUser.id).trim() !== '') {
    try {
      const byId = await pool.query('SELECT * FROM users WHERE id = $1 LIMIT 1', [authUser.id]);
      if (byId.rows.length > 0) return byId.rows[0];
    } catch (idErr) {
      if (idErr.code !== '22P02') throw idErr;
    }
  }

  if (targetEmail) {
    const byEmail = await pool.query(
      'SELECT * FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1',
      [targetEmail]
    );
    if (byEmail.rows.length > 0) return byEmail.rows[0];
  }

  return null;
}

function buildCombinedUserPayload(userRow, profileRow = {}) {
  const photo =
    profileRow.photo_url ||
    profileRow.avatar ||
    userRow.avatar ||
    userRow.photo_url ||
    null;

  const idealDesc =
    profileRow.ideal_partner_description ||
    profileRow.spouse_description ||
    profileRow.idealPartnerDescription ||
    null;

  const pts = Number(userRow.points_balance ?? userRow.points ?? 100);

  return {
    id: userRow.id,
    email: userRow.email,
    name: userRow.full_name || userRow.name || '',
    fullName: userRow.full_name || userRow.name || '',
    full_name: userRow.full_name || userRow.name || '',
    username: userRow.username || '',
    gender: userRow.gender || profileRow.gender || '',
    role: userRow.role || 'user',
    points: Number.isFinite(pts) ? pts : 100,
    points_balance: Number.isFinite(pts) ? pts : 100,
    followers: Number(userRow.followers ?? 0) || 0,
    following: Number(userRow.following ?? 0) || 0,
    age: profileRow.age ?? userRow.age ?? '',
    country: profileRow.country ?? userRow.country ?? '',
    city: profileRow.city ?? userRow.city ?? '',
    profession: profileRow.profession ?? profileRow.occupation ?? userRow.profession ?? '',
    maritalStatus: profileRow.marital_status ?? profileRow.maritalStatus ?? 'Single (Never Married)',
    religiosity: profileRow.religiosity ?? profileRow.spouse_religiosity ?? '',
    wali: profileRow.wali ?? '',
    bio: profileRow.bio ?? userRow.bio ?? '',
    hobbies: Array.isArray(profileRow.hobbies) ? profileRow.hobbies : [],
    avatar: photo,
    photoUrl: photo,
    blurPhoto: Boolean(profileRow.blur_photo),
    partnerGender: profileRow.partner_gender ?? profileRow.spouse_gender ?? 'Opposite Gender (Halal Spouse)',
    minAge: profileRow.spouse_age_min ?? profileRow.min_age ?? 18,
    maxAge: profileRow.spouse_age_max ?? profileRow.max_age ?? 45,
    spouseAgeMin: profileRow.spouse_age_min ?? profileRow.min_age ?? 18,
    spouseAgeMax: profileRow.spouse_age_max ?? profileRow.max_age ?? 45,
    preferredCountry: profileRow.spouse_country ?? profileRow.preferred_country ?? '',
    spouseCountry: profileRow.spouse_country ?? profileRow.preferred_country ?? '',
    partnerTraits: profileRow.partner_traits ?? profileRow.spouse_madhab ?? '',
    spouseMadhab: profileRow.spouse_madhab ?? '',
    spouseReligiosity: profileRow.spouse_religiosity ?? '',
    idealPartnerDescription: idealDesc
  };
}

async function upsertProfileFlexible(clientOrPool, userId, fields) {
  const existing = await clientOrPool.query(
    'SELECT id FROM profiles WHERE user_id = $1 LIMIT 1',
    [userId]
  );
  const exists = existing.rows.length > 0;

  // Attempt 1: Full extended columns + updated_at
  try {
    if (exists) {
      await clientOrPool.query(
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
          profession = COALESCE($13, profession),
          marital_status = COALESCE($14, marital_status),
          religiosity = COALESCE($15, religiosity),
          wali = COALESCE($16, wali),
          partner_gender = COALESCE($17, partner_gender),
          partner_traits = COALESCE($18, partner_traits),
          ideal_partner_description = COALESCE($19, ideal_partner_description),
          updated_at = CURRENT_TIMESTAMP
         WHERE user_id = $20`,
        [
          fields.parsedAge,
          fields.country,
          fields.city,
          fields.bio,
          fields.hobbiesArr,
          fields.resolvedPhoto,
          fields.cleanBlur,
          fields.parsedMinAge,
          fields.parsedMaxAge,
          fields.spouseReligiosity,
          fields.spouseMadhab,
          fields.resolvedSpouseCountry,
          fields.cleanProfession,
          fields.cleanMarital,
          fields.resolvedReligiosity,
          fields.cleanWali,
          fields.cleanPartnerGender,
          fields.resolvedTraits,
          fields.resolvedIdeal,
          userId
        ]
      );
    } else {
      await clientOrPool.query(
        `INSERT INTO profiles (
          user_id, age, country, city, bio, hobbies, photo_url, blur_photo,
          spouse_age_min, spouse_age_max, spouse_religiosity, spouse_madhab, spouse_country,
          profession, marital_status, religiosity, wali, partner_gender, partner_traits, ideal_partner_description
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)`,
        [
          userId,
          fields.parsedAge,
          fields.country,
          fields.city,
          fields.bio,
          fields.hobbiesArr || [],
          fields.resolvedPhoto,
          fields.cleanBlur ?? false,
          fields.parsedMinAge,
          fields.parsedMaxAge,
          fields.spouseReligiosity,
          fields.spouseMadhab,
          fields.resolvedSpouseCountry,
          fields.cleanProfession,
          fields.cleanMarital,
          fields.resolvedReligiosity,
          fields.cleanWali,
          fields.cleanPartnerGender,
          fields.resolvedTraits,
          fields.resolvedIdeal
        ]
      );
    }
    return;
  } catch (err1) {
    if (err1.code !== '42703') throw err1;
  }

  // Attempt 2: Core profile columns without extended columns or updated_at
  try {
    if (exists) {
      await clientOrPool.query(
        `UPDATE profiles SET
          age = COALESCE($1, age),
          country = COALESCE($2, country),
          city = COALESCE($3, city),
          bio = COALESCE($4, bio),
          photo_url = COALESCE($5, photo_url),
          blur_photo = COALESCE($6, blur_photo),
          spouse_age_min = COALESCE($7, spouse_age_min),
          spouse_age_max = COALESCE($8, spouse_age_max),
          spouse_religiosity = COALESCE($9, spouse_religiosity),
          spouse_madhab = COALESCE($10, spouse_madhab),
          spouse_country = COALESCE($11, spouse_country)
         WHERE user_id = $12`,
        [
          fields.parsedAge,
          fields.country,
          fields.city,
          fields.bio,
          fields.resolvedPhoto,
          fields.cleanBlur,
          fields.parsedMinAge,
          fields.parsedMaxAge,
          fields.spouseReligiosity,
          fields.spouseMadhab,
          fields.resolvedSpouseCountry,
          userId
        ]
      );
    } else {
      await clientOrPool.query(
        `INSERT INTO profiles (
          user_id, age, country, city, bio, photo_url, blur_photo,
          spouse_age_min, spouse_age_max, spouse_religiosity, spouse_madhab, spouse_country
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [
          userId,
          fields.parsedAge,
          fields.country,
          fields.city,
          fields.bio,
          fields.resolvedPhoto,
          fields.cleanBlur ?? false,
          fields.parsedMinAge,
          fields.parsedMaxAge,
          fields.spouseReligiosity,
          fields.spouseMadhab,
          fields.resolvedSpouseCountry
        ]
      );
    }
    return;
  } catch (err2) {
    if (err2.code !== '42703') throw err2;
  }

  // Attempt 3: Minimal base profile columns
  if (exists) {
    await clientOrPool.query(
      `UPDATE profiles SET
        age = COALESCE($1, age),
        country = COALESCE($2, country),
        city = COALESCE($3, city),
        bio = COALESCE($4, bio),
        photo_url = COALESCE($5, photo_url),
        blur_photo = COALESCE($6, blur_photo)
       WHERE user_id = $7`,
      [
        fields.parsedAge,
        fields.country,
        fields.city,
        fields.bio,
        fields.resolvedPhoto,
        fields.cleanBlur,
        userId
      ]
    );
  } else {
    await clientOrPool.query(
      `INSERT INTO profiles (user_id, age, country, city, bio, photo_url, blur_photo)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        userId,
        fields.parsedAge,
        fields.country,
        fields.city,
        fields.bio,
        fields.resolvedPhoto,
        fields.cleanBlur ?? false
      ]
    );
  }
}

function buildFieldValues(body, defaultBlur = false) {
  const {
    age,
    country,
    city,
    bio,
    hobbies,
    photoUrl,
    avatar,
    blurPhoto,
    spouseAgeMin,
    spouseAgeMax,
    minAge,
    maxAge,
    spouseReligiosity,
    spouseMadhab,
    spouseCountry,
    preferredCountry,
    partnerTraits,
    partnerGender,
    idealPartnerDescription,
    profession,
    maritalStatus,
    religiosity,
    wali
  } = body;

  const hasHobbies = hobbies !== undefined;
  const hobbiesArr = hasHobbies ? normalizeHobbies(hobbies) : null;
  const cleanBlur = typeof blurPhoto === 'boolean' ? blurPhoto : defaultBlur;

  return {
    parsedAge: parseOptionalInt(age),
    country: cleanTextOrNull(country),
    city: cleanTextOrNull(city),
    bio: cleanTextOrNull(bio),
    hobbiesArr,
    resolvedPhoto: cleanTextOrNull(photoUrl ?? avatar),
    cleanBlur,
    parsedMinAge: parseOptionalInt(spouseAgeMin ?? minAge),
    parsedMaxAge: parseOptionalInt(spouseAgeMax ?? maxAge),
    spouseReligiosity: cleanTextOrNull(spouseReligiosity),
    spouseMadhab: cleanTextOrNull(spouseMadhab),
    resolvedSpouseCountry: cleanTextOrNull(spouseCountry ?? preferredCountry),
    cleanProfession: cleanTextOrNull(profession),
    cleanMarital: cleanTextOrNull(maritalStatus),
    resolvedReligiosity: cleanTextOrNull(religiosity ?? spouseReligiosity),
    cleanWali: cleanTextOrNull(wali),
    cleanPartnerGender: cleanTextOrNull(partnerGender),
    resolvedTraits: cleanTextOrNull(partnerTraits ?? spouseMadhab),
    resolvedIdeal: cleanTextOrNull(idealPartnerDescription)
  };
}

// 0. Fetch Logged-In User + Profile Data
exports.getProfile = async (req, res) => {
  try {
    const userRow = await resolveTargetUser(req);
    if (!userRow) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const profRes = await pool.query(
      'SELECT * FROM profiles WHERE user_id = $1 LIMIT 1',
      [userRow.id]
    );
    const profileRow = profRes.rows[0] || {};
    const combinedUser = buildCombinedUserPayload(userRow, profileRow);

    return res.status(200).json({
      success: true,
      user: combinedUser,
      profile: combinedUser
    });
  } catch (err) {
    console.error('Get Profile Error:', err.code, err.message, err.detail || '');
    return res.status(500).json({ error: 'Server error loading profile.' });
  }
};

exports.completeOnboarding = async (req, res) => {
  const client = await pool.connect();

  try {
    const userRow = await resolveTargetUser(req);
    if (!userRow) {
      client.release();
      return res.status(404).json({ error: 'User not found.' });
    }

    const userId = userRow.id;
    const body = extractBody(req);
    const cleanGender = normalizeGender(body.gender);
    const cleanFullName = cleanTextOrNull(body.fullName || body.name);
    const cleanUsername = cleanTextOrNull(body.username);
    const fields = buildFieldValues(body, false);

    await client.query('BEGIN');

    if (cleanGender || cleanFullName || cleanUsername) {
      try {
        await client.query(
          `UPDATE users SET
            gender = COALESCE($1, gender),
            full_name = COALESCE($2, full_name),
            username = COALESCE($3, username)
           WHERE id = $4`,
          [cleanGender, cleanFullName, cleanUsername, userId]
        );
      } catch (userColErr) {
        if (userColErr.code !== '42703') throw userColErr;
        if (cleanGender) {
          await client.query('UPDATE users SET gender = $1 WHERE id = $2', [cleanGender, userId]);
        }
      }
    }

    await upsertProfileFlexible(client, userId, fields);

    const updatedUserRes = await client.query('SELECT * FROM users WHERE id = $1 LIMIT 1', [userId]);
    const updatedProfRes = await client.query('SELECT * FROM profiles WHERE user_id = $1 LIMIT 1', [userId]);

    await client.query('COMMIT');
    client.release();

    const combinedUser = buildCombinedUserPayload(
      updatedUserRes.rows[0] || userRow,
      updatedProfRes.rows[0] || {}
    );

    return res.status(200).json({
      success: true,
      message: 'Onboarding completed successfully!',
      user: combinedUser,
      profile: combinedUser
    });
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (_) {}
    client.release();

    console.error('Onboarding Error:', err.code, err.message, err.detail || '');
    return res.status(500).json({ error: 'Server error saving profile setup.' });
  }
};

// 1. Update Existing Profile Information
exports.updateProfile = async (req, res) => {
  try {
    const userRow = await resolveTargetUser(req);
    if (!userRow) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const userId = userRow.id;
    const body = extractBody(req);
    const cleanGender = normalizeGender(body.gender);
    const cleanFullName = cleanTextOrNull(body.fullName || body.name);
    const cleanUsername = cleanTextOrNull(body.username);
    const fields = buildFieldValues(body, null);

    if (cleanGender || cleanFullName || cleanUsername) {
      try {
        await pool.query(
          `UPDATE users SET
            gender = COALESCE($1, gender),
            full_name = COALESCE($2, full_name),
            username = COALESCE($3, username)
           WHERE id = $4`,
          [cleanGender, cleanFullName, cleanUsername, userId]
        );
      } catch (userColErr) {
        if (userColErr.code !== '42703') throw userColErr;
        if (cleanGender) {
          await pool.query('UPDATE users SET gender = $1 WHERE id = $2', [cleanGender, userId]);
        }
      }
    }

    await upsertProfileFlexible(pool, userId, fields);

    const updatedUserRes = await pool.query('SELECT * FROM users WHERE id = $1 LIMIT 1', [userId]);
    const updatedProfRes = await pool.query('SELECT * FROM profiles WHERE user_id = $1 LIMIT 1', [userId]);
    const combinedUser = buildCombinedUserPayload(
      updatedUserRes.rows[0] || userRow,
      updatedProfRes.rows[0] || {}
    );

    return res.status(200).json({
      success: true,
      message: 'Profile updated successfully!',
      user: combinedUser,
      profile: combinedUser
    });
  } catch (err) {
    console.error('Update Profile Error:', err.code, err.message, err.detail || '');
    return res.status(500).json({ error: 'Server error updating profile.' });
  }
};

// 2. Delete Account Permanently (GDPR / User Choice)
exports.deleteMyAccount = async (req, res) => {
  try {
    const userRow = await resolveTargetUser(req);
    if (!userRow) {
      return res.status(404).json({ error: 'Account not found.' });
    }

    const deleted = await pool.query(
      'DELETE FROM users WHERE id = $1 RETURNING id',
      [userRow.id]
    );

    if (deleted.rows.length === 0) {
      return res.status(404).json({ error: 'Account not found.' });
    }

    return res.status(200).json({
      success: true,
      message: 'Account and all associated data deleted permanently.'
    });
  } catch (err) {
    console.error('Delete Account Error:', err.code, err.message, err.detail || '');
    return res.status(500).json({ error: 'Server error deleting account.' });
  }
};