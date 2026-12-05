const { translate } = require('@vitalets/google-translate-api');

function normalizeTargetLang(rawLang) {
  if (!rawLang || typeof rawLang !== 'string') return '';
  const clean = rawLang.split(',')[0].trim().toLowerCase();
  if (!clean) return '';
  if (clean.startsWith('en')) return 'en';
  if (clean.startsWith('ha')) return 'ha';
  if (clean.startsWith('ar')) return 'ar';
  if (clean.startsWith('fr')) return 'fr';
  return clean.split('-')[0].slice(0, 5);
}

async function attemptTranslate(text, to, retries = 1) {
  try {
    const res = await translate(text, { to });
    return res && typeof res.text === 'string' && res.text.trim() ? res.text : text;
  } catch (err) {
    if (retries > 0) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      return attemptTranslate(text, to, retries - 1);
    }
    throw err;
  }
}

exports.translateMessage = async (text, targetLang) => {
  try {
    if (typeof text !== 'string') return text;
    const trimmed = text.trim();
    if (!trimmed) return text;

    const to = normalizeTargetLang(targetLang);
    if (!to) return text;

    return await attemptTranslate(trimmed, to, 1);
  } catch (error) {
    console.error('Translation Error:', error.message);
    return text; // Fallback to original text if translation fails
  }
};