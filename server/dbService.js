import {
  collection,
  doc,
  getDoc,
  setDoc,
  getDocs,
  query,
  where,
  limit as fbLimit,
  writeBatch,
} from 'firebase/firestore';
import { db, isFirebaseConfigured } from './firebaseClient.js';

export { isFirebaseConfigured };

// Fast circuit-breaker & timeout guard so uninitialized/unreachable Firestore never stalls live endpoints
let firestoreBackoffUntil = 0;

async function withFirestoreGuard(fn, timeoutMs = 3500) {
  if (!isFirebaseConfigured() || !db) return null;
  if (Date.now() < firestoreBackoffUntil) return null;

  let timer;
  try {
    return await Promise.race([
      fn(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Firestore operation timed out')), timeoutMs);
      }),
    ]);
  } catch (err) {
    firestoreBackoffUntil = Date.now() + 60000;
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// Normalize any date/timestamp into IST YYYY-MM-DD key so historical date lookup works seamlessly
export function toDateKey(dateInput) {
  try {
    const d = dateInput ? new Date(dateInput) : new Date();
    if (isNaN(d.getTime())) {
      return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    }
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

/**
 * Batch upsert scraped PIB articles into Firebase Firestore with full text & dateKey
 */
export async function upsertArticles(articles = []) {
  if (!isFirebaseConfigured() || !db || !articles.length) return false;

  try {
    return await withFirestoreGuard(async () => {
      const nowIso = new Date().toISOString();
      const CHUNK = 400;

      for (let i = 0; i < articles.length; i += CHUNK) {
        const batch = writeBatch(db);
        const slice = articles.slice(i, i + CHUNK);

        slice.forEach((a) => {
          const safeLang = a.lang || 'hi';
          const safePrid = String(a.prid || a.id || '').split('_')[0];
          if (!safePrid) return;

          const rowId = `${safePrid}_${safeLang}`;
          const pubDateIso = a.pubDate && !isNaN(new Date(a.pubDate).getTime())
            ? new Date(a.pubDate).toISOString()
            : nowIso;
          const dateKey = a.dateKey || toDateKey(pubDateIso);
          const cleanFullText =
            a.fullText ||
            (Array.isArray(a.paragraphs) && a.paragraphs.length > 0 ? a.paragraphs.join('\n\n') : '') ||
            a.description ||
            '';

          const ref = doc(db, 'articles', rowId);
          batch.set(
            ref,
            {
              id: rowId,
              prid: safePrid,
              title: a.title || '',
              description: a.description || '',
              wholeSummary: a.wholeSummary || a.description || '',
              fullText: cleanFullText,
              category: a.category || 'governance',
              ministry: a.ministry || '',
              lang: safeLang,
              link: a.link || '',
              iframeLink: a.iframeLink || '',
              pubDate: pubDateIso,
              dateKey,
              paragraphs: Array.isArray(a.paragraphs) ? a.paragraphs : [],
              keyTakeaways: Array.isArray(a.keyTakeaways) ? a.keyTakeaways : [],
              images: Array.isArray(a.images) ? a.images : [],
              source: a.source || 'Press Information Bureau (PIB), GoI',
              updatedAt: nowIso,
            },
            { merge: true }
          );
        });

        await batch.commit();
      }

      return true;
    }) ?? false;
  } catch (err) {
    console.warn('⚠️ Firebase upsertArticles warning:', err.message);
    return false;
  }
}

/**
 * Query articles from Firestore with language, exact date (dateKey), dateFrom/dateTo, category, and search
 */
export async function getArticles({
  lang = 'hi',
  category = 'all',
  search = '',
  limit = 50,
  offset = 0,
  date = null,
  dateFrom = null,
  dateTo = null,
} = {}) {
  if (!isFirebaseConfigured() || !db) return null;

  try {
    return await withFirestoreGuard(async () => {
      const q = query(
        collection(db, 'articles'),
        where('lang', '==', lang),
        fbLimit(500)
      );
      const snapshot = await getDocs(q);
      let rows = [];
      snapshot.forEach((docSnap) => {
        rows.push(docSnap.data());
      });

      rows.sort((a, b) => new Date(b.pubDate || 0).getTime() - new Date(a.pubDate || 0).getTime());

      if (date) {
        const targetKey = String(date).slice(0, 10);
        rows = rows.filter((r) => (r.dateKey || toDateKey(r.pubDate)) === targetKey);
      }

      if (dateFrom) {
        const fromTs = new Date(dateFrom).getTime();
        rows = rows.filter((r) => new Date(r.pubDate || 0).getTime() >= fromTs);
      }

      if (dateTo) {
        const toTs = new Date(dateTo).getTime();
        rows = rows.filter((r) => new Date(r.pubDate || 0).getTime() <= toTs);
      }

      if (category && category !== 'all') {
        rows = rows.filter((r) => r.category === category);
      }

      if (search) {
        const qStr = search.toLowerCase();
        rows = rows.filter(
          (r) =>
            (r.title && r.title.toLowerCase().includes(qStr)) ||
            (r.description && r.description.toLowerCase().includes(qStr)) ||
            (r.ministry && r.ministry.toLowerCase().includes(qStr)) ||
            (r.fullText && r.fullText.toLowerCase().includes(qStr))
        );
      }

      const total = rows.length;
      const paged = limit ? rows.slice(offset, offset + limit) : rows;

      return {
        articles: paged,
        total,
      };
    });
  } catch (err) {
    console.warn('⚠️ Firebase getArticles error:', err.message);
    return null;
  }
}

/**
 * List distinct available archive dates stored in Firestore for a language
 */
export async function getAvailableArchiveDates(lang = 'hi') {
  if (!isFirebaseConfigured() || !db) return [];

  try {
    return (await withFirestoreGuard(async () => {
      const q = query(
        collection(db, 'articles'),
        where('lang', '==', lang),
        fbLimit(500)
      );
      const snapshot = await getDocs(q);
      const dateSet = new Set();
      snapshot.forEach((docSnap) => {
        const d = docSnap.data();
        const key = d.dateKey || toDateKey(d.pubDate);
        if (key) dateSet.add(key);
      });
      return Array.from(dateSet).sort((a, b) => b.localeCompare(a));
    })) || [];
  } catch (err) {
    console.warn('⚠️ Firebase getAvailableArchiveDates error:', err.message);
    return [];
  }
}

/**
 * Fetch a single past or current article by PRID & Language from Firestore
 */
export async function getArticleById(prid, lang = 'hi') {
  if (!isFirebaseConfigured() || !db || !prid) return null;

  try {
    return await withFirestoreGuard(async () => {
      const safePrid = String(prid).split('_')[0];
      const safeLang = lang || 'hi';
      const rowId = `${safePrid}_${safeLang}`;
      const snap = await getDoc(doc(db, 'articles', rowId));

      if (snap.exists()) {
        const data = snap.data();
        return {
          ...data,
          fullText: data.fullText || (Array.isArray(data.paragraphs) ? data.paragraphs.join('\n\n') : '') || data.description || '',
        };
      }
      return null;
    });
  } catch (err) {
    console.warn('Error fetching article by id from Firebase:', err.message);
    return null;
  }
}

/**
 * Save full scraped detail (paragraphs, takeaways, images, full text) into Firestore
 */
export async function saveArticleDetail(prid, lang, detail) {
  if (!isFirebaseConfigured() || !db || !prid || !detail) return false;

  try {
    return (await withFirestoreGuard(async () => {
      const safePrid = String(prid).split('_')[0];
      const safeLang = lang || 'hi';
      const rowId = `${safePrid}_${safeLang}`;
      const nowIso = new Date().toISOString();
      const cleanFullText =
        detail.fullText ||
        (Array.isArray(detail.paragraphs) && detail.paragraphs.length > 0 ? detail.paragraphs.join('\n\n') : '') ||
        '';

      await setDoc(
        doc(db, 'articles', rowId),
        {
          id: rowId,
          prid: safePrid,
          title: detail.title || '',
          description: detail.paragraphs?.[0] || detail.title || '',
          fullText: cleanFullText,
          category: detail.category || 'governance',
          ministry: detail.ministry || '',
          lang: safeLang,
          link: detail.originalUrl || `https://pib.gov.in/PressReleasePage.aspx?PRID=${safePrid}`,
          iframeLink: `https://pib.gov.in/PressReleaseIframePage.aspx?PRID=${safePrid}`,
          paragraphs: detail.paragraphs || [],
          keyTakeaways: detail.keyTakeaways || [],
          images: detail.images || [],
          dateKey: detail.dateKey || toDateKey(detail.pubDate || nowIso),
          source: 'Press Information Bureau (PIB), GoI',
          updatedAt: nowIso,
        },
        { merge: true }
      );
      return true;
    })) ?? false;
  } catch (err) {
    console.warn('⚠️ Firebase saveArticleDetail error:', err.message);
    return false;
  }
}

function normalizeDocId(articleId, lang = 'hi') {
  const str = String(articleId || '');
  return str.includes('_') ? str : `${str}_${lang || 'hi'}`;
}

/**
 * Get cached Fact-Checking report from Firestore
 */
export async function getFactReport(articleId, lang = 'hi') {
  if (!isFirebaseConfigured() || !db || !articleId) return null;

  try {
    return await withFirestoreGuard(async () => {
      const docId = normalizeDocId(articleId, lang);
      const snap = await getDoc(doc(db, 'fact_reports', docId));
      if (!snap.exists()) return null;
      return { ...snap.data(), fromDbCache: true };
    });
  } catch {
    return null;
  }
}

/**
 * Save Fact-Checking report to Firestore
 */
export async function saveFactReport(articleId, lang, report) {
  if (!isFirebaseConfigured() || !db || !articleId || !report) return false;

  try {
    return (await withFirestoreGuard(async () => {
      const docId = normalizeDocId(articleId, lang);
      await setDoc(
        doc(db, 'fact_reports', docId),
        {
          ...report,
          articleId: docId,
          lang: lang || 'hi',
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
      return true;
    })) ?? false;
  } catch (err) {
    console.warn('⚠️ Firebase saveFactReport error:', err.message);
    return false;
  }
}

/**
 * Get cached AI Storyboard from Firestore
 */
export async function getStoryboard(articleId, lang = 'hi') {
  if (!isFirebaseConfigured() || !db || !articleId) return null;

  try {
    return await withFirestoreGuard(async () => {
      const docId = normalizeDocId(articleId, lang);
      const snap = await getDoc(doc(db, 'storyboards', docId));
      if (!snap.exists()) return null;
      return { ...snap.data(), fromDbCache: true };
    });
  } catch {
    return null;
  }
}

/**
 * Save AI Storyboard to Firestore
 */
export async function saveStoryboard(articleId, lang, storyboard) {
  if (!isFirebaseConfigured() || !db || !articleId || !storyboard) return false;

  try {
    return (await withFirestoreGuard(async () => {
      const docId = normalizeDocId(articleId, lang);
      await setDoc(
        doc(db, 'storyboards', docId),
        {
          ...storyboard,
          articleId: docId,
          lang: lang || 'hi',
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
      return true;
    })) ?? false;
  } catch (err) {
    console.warn('⚠️ Firebase saveStoryboard error:', err.message);
    return false;
  }
}

/**
 * Get database statistics for health check
 */
export async function getDatabaseStats() {
  if (!isFirebaseConfigured() || !db) {
    return { status: 'unconfigured', provider: 'firebase', articlesCount: 0 };
  }

  try {
    const snap = await withFirestoreGuard(async () =>
      getDocs(query(collection(db, 'articles'), fbLimit(500)))
    );
    if (!snap) {
      return { status: 'backoff', provider: 'firebase_firestore', articlesCount: 0 };
    }
    return {
      status: 'connected',
      provider: 'firebase_firestore',
      articlesCount: snap.size,
    };
  } catch (err) {
    return {
      status: 'error',
      provider: 'firebase_firestore',
      message: err.message,
    };
  }
}
