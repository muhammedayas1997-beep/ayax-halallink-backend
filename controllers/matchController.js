const pool = require('../config/db');

function normalizeSpokenLanguages(input) {
  if (Array.isArray(input) && input.length > 0) {
    return input.map((item) => String(item).trim()).filter(Boolean);
  }
  if (typeof input === 'string' && input.trim()) {
    return input.split(',').map((item) => item.trim()).filter(Boolean);
  }
  return ['English'];
}

// 1. Create or Update User Matchmaking Profile
exports.upsertProfile = async (req, res) => {
  try {
    const userId = req.user.id;
    const {
      age,
      country,
      city,
      sectOrMadhab,
      religiosityLevel,
      maritalStatus,
      marriageTimeline,
      educationLevel,
      profession,
      bio,
      waliEmail,
      photoUrl,
      blurPhoto,
      spokenLanguages
    } = req.body;

    const parsedAge = age !== undefined && age !== null && age !== '' ? parseInt(age, 10) : null;
    const langs = normalizeSpokenLanguages(spokenLanguages);
    const shouldBlur = typeof blurPhoto === 'boolean' ? blurPhoto : false;

    const existing = await pool.query('SELECT id FROM profiles WHERE user_id = $1', [userId]);

    if (existing.rows.length > 0) {
      const updated = await pool.query(
        `UPDATE profiles SET
          age = $1,
          country = $2,
          city = $3,
          sect_or_madhab = $4,
          religiosity_level = $5,
          marital_status = $6,
          marriage_timeline = $7,
          education_level = $8,
          profession = $9,
          bio = $10,
          wali_email = $11,
          photo_url = $12,
          blur_photo = $13,
          spoken_languages = $14,
          updated_at = CURRENT_TIMESTAMP
         WHERE user_id = $15
         RETURNING *`,
        [
          parsedAge,
          country || null,
          city || null,
          sectOrMadhab || null,
          religiosityLevel || null,
          maritalStatus || null,
          marriageTimeline || null,
          educationLevel || null,
          profession || null,
          bio || null,
          waliEmail || null,
          photoUrl || null,
          shouldBlur,
          langs,
          userId
        ]
      );

      return res.status(200).json({
        success: true,
        message: req.t ? req.t('profile_updated') : 'Profile updated successfully.',
        profile: updated.rows[0]
      });
    }

    const created = await pool.query(
      `INSERT INTO profiles (
        user_id, age, country, city, sect_or_madhab, religiosity_level,
        marital_status, marriage_timeline, education_level, profession,
        bio, wali_email, photo_url, blur_photo, spoken_languages
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
      RETURNING *`,
      [
        userId,
        parsedAge,
        country || null,
        city || null,
        sectOrMadhab || null,
        religiosityLevel || null,
        maritalStatus || null,
        marriageTimeline || null,
        educationLevel || null,
        profession || null,
        bio || null,
        waliEmail || null,
        photoUrl || null,
        shouldBlur,
        langs
      ]
    );

    return res.status(201).json({
      success: true,
      message: req.t ? req.t('profile_updated') : 'Profile created successfully.',
      profile: created.rows[0]
    });
  } catch (err) {
    console.error('Profile Upsert Error:', err.message);
    return res.status(500).json({
      error: req.t ? req.t('server_error') : 'Server error saving profile.'
    });
  }
};

// 2. Discover & Filter Potential Spouses
exports.discoverMatches = async (req, res) => {
  try {
    const currentUserId = req.user.id;

    const userRes = await pool.query('SELECT gender FROM users WHERE id = $1', [currentUserId]);
    if (userRes.rows.length === 0) {
      return res.status(404).json({ error: req.t ? req.t('unauthorized') : 'User not found.' });
    }

    const currentGender = String(userRes.rows[0].gender || '').toLowerCase();
    const targetGender = currentGender === 'male' ? 'female' : 'male';

    const {
      minAge = 18,
      maxAge = 70,
      country,
      sectOrMadhab,
      religiosityLevel,
      maritalStatus,
      language
    } = req.query;

    const safeMinAge = Number.isFinite(parseInt(minAge, 10)) ? parseInt(minAge, 10) : 18;
    const safeMaxAge = Number.isFinite(parseInt(maxAge, 10)) ? parseInt(maxAge, 10) : 70;

    const buildQuery = (includeOptionalCols = true) => {
      const params = [currentUserId, targetGender, safeMinAge, safeMaxAge];
      let idx = 5;

      const usernameSelect = includeOptionalCols ? 'u.username,' : 'NULL::text AS username,';
      const suspendedFilter = includeOptionalCols ? 'AND COALESCE(u.is_suspended, false) = false' : '';

      let sql = `
        SELECT
          u.id AS user_id,
          u.full_name,
          ${usernameSelect}
          u.gender,
          u.is_verified,
          u.preferred_language,
          p.age,
          p.country,
          p.city,
          p.sect_or_madhab,
          p.religiosity_level,
          p.marital_status,
          p.marriage_timeline,
          p.education_level,
          p.profession,
          p.bio,
          p.photo_url,
          p.blur_photo,
          p.spoken_languages,
          CASE WHEN p.wali_email IS NOT NULL AND p.wali_email <> '' THEN TRUE ELSE FALSE END AS has_wali
        FROM users u
        INNER JOIN profiles p ON u.id = p.user_id
        WHERE u.id <> $1
          ${suspendedFilter}
          AND LOWER(u.gender) = LOWER($2)
          AND COALESCE(p.age, 25) BETWEEN $3 AND $4
          AND u.id NOT IN (
            SELECT liked_id FROM likes WHERE liker_id = $1
          )
      `;

      if (country) {
        sql += ` AND LOWER(p.country) = LOWER($${idx++})`;
        params.push(String(country).trim());
      }

      if (sectOrMadhab) {
        sql += ` AND LOWER(p.sect_or_madhab) = LOWER($${idx++})`;
        params.push(String(sectOrMadhab).trim());
      }

      if (religiosityLevel) {
        sql += ` AND LOWER(p.religiosity_level) = LOWER($${idx++})`;
        params.push(String(religiosityLevel).trim());
      }

      if (maritalStatus) {
        sql += ` AND LOWER(p.marital_status) = LOWER($${idx++})`;
        params.push(String(maritalStatus).trim());
      }

      if (language) {
        sql += ` AND $${idx++} = ANY(p.spoken_languages)`;
        params.push(String(language).trim());
      }

      sql += ` ORDER BY u.is_verified DESC, p.updated_at DESC NULLS LAST LIMIT 30`;
      return { sql, params };
    };

    let results;
    try {
      const q = buildQuery(true);
      results = await pool.query(q.sql, q.params);
    } catch (colErr) {
      if (colErr.code !== '42703') throw colErr;
      const fallbackQ = buildQuery(false);
      results = await pool.query(fallbackQ.sql, fallbackQ.params);
    }

    return res.status(200).json({
      success: true,
      count: results.rows.length,
      profiles: results.rows
    });
  } catch (err) {
    console.error('Discover Matches Error:', err.message);
    return res.status(500).json({
      error: req.t ? req.t('server_error') : 'Server error discovering matches.'
    });
  }
};

// 3. Like or Pass a Profile (Creates Mutual Match on Reciprocal Like)
exports.swipeProfile = async (req, res) => {
  try {
    const likerId = req.user.id;
    const { targetUserId, action } = req.body; // action: 'liked' or 'passed'

    if (!targetUserId) {
      return res.status(400).json({ error: 'targetUserId is required.' });
    }

    if (String(targetUserId) === String(likerId)) {
      return res.status(400).json({ error: 'Cannot swipe on your own profile.' });
    }

    if (!['liked', 'passed'].includes(action)) {
      return res.status(400).json({ error: 'Invalid swipe action.' });
    }

    await pool.query(
      `INSERT INTO likes (liker_id, liked_id, status)
       VALUES ($1, $2, $3)
       ON CONFLICT (liker_id, liked_id) DO UPDATE SET status = $3`,
      [likerId, targetUserId, action]
    );

    if (action === 'passed') {
      return res.status(200).json({
        matched: false,
        message: req.t ? req.t('pass_recorded') : 'Passed profile.'
      });
    }

    const mutualCheck = await pool.query(
      `SELECT id FROM likes WHERE liker_id = $1 AND liked_id = $2 AND status = 'liked'`,
      [targetUserId, likerId]
    );

    if (mutualCheck.rows.length > 0) {
      const [user1, user2] = [String(likerId), String(targetUserId)].sort();

      const matchRes = await pool.query(
        `INSERT INTO matches (user1_id, user2_id)
         VALUES ($1, $2)
         ON CONFLICT (user1_id, user2_id) DO UPDATE SET user1_id = EXCLUDED.user1_id
         RETURNING match_id`,
        [user1, user2]
      );

      const matchId = matchRes.rows[0].match_id;
      return res.status(201).json({
        matched: true,
        matchId,
        roomId: `match_${matchId}`,
        message: req.t ? req.t('its_a_match') : "It's a mutual match!"
      });
    }

    return res.status(200).json({
      matched: false,
      message: req.t ? req.t('like_recorded') : 'Like recorded.'
    });
  } catch (err) {
    console.error('Swipe Profile Error:', err.message);
    return res.status(500).json({
      error: req.t ? req.t('server_error') : 'Server error recording swipe.'
    });
  }
};

// 4. Fetch User's Active Matches
exports.getMyMatches = async (req, res) => {
  try {
    const userId = req.user.id;

    let matches;
    try {
      matches = await pool.query(
        `SELECT
          m.match_id,
          CONCAT('match_', m.match_id) AS room_id,
          m.created_at AS matched_at,
          u.id AS partner_id,
          u.full_name,
          u.username,
          u.is_verified,
          u.preferred_language,
          p.age,
          p.country,
          p.city,
          p.photo_url,
          p.blur_photo,
          p.wali_email
         FROM matches m
         JOIN users u ON (u.id = CASE WHEN m.user1_id = $1 THEN m.user2_id ELSE m.user1_id END)
         LEFT JOIN profiles p ON p.user_id = u.id
         WHERE (m.user1_id = $1 OR m.user2_id = $1)
           AND COALESCE(u.is_suspended, false) = false
         ORDER BY m.created_at DESC`,
        [userId]
      );
    } catch (colErr) {
      if (colErr.code !== '42703') throw colErr;
      matches = await pool.query(
        `SELECT
          m.match_id,
          CONCAT('match_', m.match_id) AS room_id,
          m.created_at AS matched_at,
          u.id AS partner_id,
          u.full_name,
          NULL::text AS username,
          u.is_verified,
          u.preferred_language,
          p.age,
          p.country,
          p.city,
          p.photo_url,
          p.blur_photo,
          p.wali_email
         FROM matches m
         JOIN users u ON (u.id = CASE WHEN m.user1_id = $1 THEN m.user2_id ELSE m.user1_id END)
         LEFT JOIN profiles p ON p.user_id = u.id
         WHERE m.user1_id = $1 OR m.user2_id = $1
         ORDER BY m.created_at DESC`,
        [userId]
      );
    }

    return res.status(200).json({
      success: true,
      matches: matches.rows
    });
  } catch (err) {
    console.error('Get Matches Error:', err.message);
    return res.status(500).json({
      error: req.t ? req.t('server_error') : 'Server error loading matches.'
    });
  }
};