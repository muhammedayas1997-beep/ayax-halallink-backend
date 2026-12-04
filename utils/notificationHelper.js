// Helper function don kirkirar notification mai goyon bayan yare da yawa (ha, en, ar, fr)
const NOTIFICATION_TEMPLATES = {
  welcome: {
    ha: {
      title: "Barka da zuwa Ayax HalalLink!",
      message: "An kirkiri account dinku cikin nasara. Fara bibiya, post, da tattaunawa."
    },
    en: {
      title: "Welcome to Ayax HalalLink!",
      message: "Your account has been created successfully. Start connecting, posting, and chatting."
    },
    ar: {
      title: "مرحبًا بك في Ayax HalalLink!",
      message: "تم إنشاء حسابك بنجاح. ابدأ بالنشر والتفاعل والمراسلة."
    },
    fr: {
      title: "Bienvenue sur Ayax HalalLink !",
      message: "Votre compte a été créé avec succès. Commencez à publier, aimer et discuter."
    }
  },
  like: {
    ha: {
      title: "Sabon Like",
      message: ({ actorName }) => `${actorName || "Wani"} ya yi like a post naka.`
    },
    en: {
      title: "New Like",
      message: ({ actorName }) => `${actorName || "Someone"} liked your post.`
    },
    ar: {
      title: "إعجاب جديد",
      message: ({ actorName }) => `أعجب ${actorName || "أحد المستخدمين"} بمنشورك.`
    },
    fr: {
      title: "Nouveau J'aime",
      message: ({ actorName }) => `${actorName || "Quelqu'un"} a aimé votre publication.`
    }
  },
  comment: {
    ha: {
      title: "Sabon Comment",
      message: ({ actorName, preview }) =>
        preview
          ? `${actorName || "Wani"} ya yi comment a post naka: "${preview}"`
          : `${actorName || "Wani"} ya yi comment a post naka.`
    },
    en: {
      title: "New Comment",
      message: ({ actorName, preview }) =>
        preview
          ? `${actorName || "Someone"} commented on your post: "${preview}"`
          : `${actorName || "Someone"} commented on your post.`
    },
    ar: {
      title: "تعليق جديد",
      message: ({ actorName, preview }) =>
        preview
          ? `علّق ${actorName || "أحد المستخدمين"} على منشورك: "${preview}"`
          : `علّق ${actorName || "أحد المستخدمين"} على منشورك.`
    },
    fr: {
      title: "Nouveau Commentaire",
      message: ({ actorName, preview }) =>
        preview
          ? `${actorName || "Quelqu'un"} a commenté votre publication : "${preview}"`
          : `${actorName || "Quelqu'un"} a commenté votre publication.`
    }
  },
  message: {
    ha: {
      title: ({ actorName }) => `Sabon sako daga ${actorName || "Wani"}`,
      message: ({ preview }) => preview || "Kun sami sabon sako."
    },
    en: {
      title: ({ actorName }) => `New message from ${actorName || "Someone"}`,
      message: ({ preview }) => preview || "You received a new message."
    },
    ar: {
      title: ({ actorName }) => `رسالة جديدة من ${actorName || "مستخدم"}`,
      message: ({ preview }) => preview || "لقد تلقيت رسالة جديدة."
    },
    fr: {
      title: ({ actorName }) => `Nouveau message de ${actorName || "Quelqu'un"}`,
      message: ({ preview }) => preview || "Vous avez reçu un nouveau message."
    }
  }
};

function resolveLang(lang) {
  const normalized = String(lang || "ha").toLowerCase().trim();
  if (normalized.startsWith("en")) return "en";
  if (normalized.startsWith("ar")) return "ar";
  if (normalized.startsWith("fr")) return "fr";
  return "ha";
}

function buildLocalizedContent({ type, lang = "ha", actorName = "", preview = "", customTitle = "", customMessage = "" }) {
  if (customTitle && customMessage) {
    return { title: customTitle, message: customMessage };
  }

  const locale = resolveLang(lang);
  const templateGroup = NOTIFICATION_TEMPLATES[type] || NOTIFICATION_TEMPLATES.welcome;
  const entry = templateGroup[locale] || templateGroup.ha || templateGroup.en;

  const title = typeof entry.title === "function"
    ? entry.title({ actorName, preview })
    : (customTitle || entry.title);

  const message = typeof entry.message === "function"
    ? entry.message({ actorName, preview })
    : (customMessage || entry.message);

  return { title, message };
}

// Helper function don kirkirar notification a duk inda ake bukata
async function createNotification(db, {
  userId,
  actorId = null,
  type,
  title = "",
  message = "",
  referenceId = null,
  lang = "ha",
  actorName = "",
  preview = ""
}) {
  if (!userId) return null;

  const localized = buildLocalizedContent({
    type,
    lang,
    actorName,
    preview,
    customTitle: title,
    customMessage: message
  });

  const result = await db.query(
    `INSERT INTO notifications (user_id, actor_id, type, title, message, reference_id)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING *`,
    [
      String(userId),
      actorId ? String(actorId) : null,
      type,
      localized.title,
      localized.message,
      referenceId ? String(referenceId) : null
    ]
  );

  return result.rows[0];
}

module.exports = {
  createNotification,
  buildLocalizedContent,
  resolveLang
};
