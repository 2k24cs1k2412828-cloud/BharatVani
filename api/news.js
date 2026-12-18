import { fetchPibFeed } from '../server/scraper.js';
import { getFallbackNews } from '../src/data/fallbackNews.js';
import {
  getArticles as getDbArticles,
  getAvailableArchiveDates,
  upsertArticles,
  toDateKey,
} from '../server/dbService.js';
import { isFirebaseConfigured } from '../server/firebaseClient.js';
import { getSafeLang } from '../server/languages.js';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version'
  );

  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return;
  }

  try {
    const lang = getSafeLang(req.query.lang);
    const category = req.query.category || 'all';
    const search = (req.query.search || '').trim().toLowerCase();
    const force = req.query.force === 'true';
    const useArchive = req.query.archive === 'true';
    const date = (req.query.date || '').trim(); // YYYY-MM-DD
    const todayKey = toDateKey(new Date());

    // 1. If user chose a specific historical date (or full archive mode)
    if ((date && date !== todayKey) || useArchive) {
      if (isFirebaseConfigured()) {
        try {
          const dbResult = await getDbArticles({
            lang,
            category,
            search,
            date: date || null,
            dateFrom: req.query.dateFrom || null,
            dateTo: req.query.dateTo || null,
            limit: 100,
          });
          const availableDates = await getAvailableArchiveDates(lang);
          return res.status(200).json({
            success: true,
            count: dbResult?.articles?.length || 0,
            total: dbResult?.total || 0,
            lang,
            category,
            date: date || 'all',
            availableDates,
            source: 'firebase_archive',
            data: dbResult?.articles || [],
          });
        } catch (dbErr) {
          console.warn('Firebase archive query error:', dbErr.message);
        }
      }
      // If Firebase isn't configured yet and a historical date was requested, return empty with helpful flag
      if (date && date !== todayKey) {
        return res.status(200).json({
          success: true,
          count: 0,
          total: 0,
          lang,
          category,
          date,
          availableDates: [],
          source: 'firebase_unconfigured',
          data: [],
        });
      }
    }

    let articles = [];

    // 2. Fetch live PIB news feed in the single selected language
    try {
      articles = await fetchPibFeed(lang, force);
    } catch (scrapeErr) {
      console.warn('Scraper error in Vercel serverless function:', scrapeErr.message);
    }

    // Tag today's dateKey on live articles and merge/persist with Firebase Firestore
    articles = (articles || []).map((a) => ({
      ...a,
      dateKey: a.dateKey || toDateKey(a.pubDate || new Date()),
    }));

    let availableDates = [todayKey];

    if (isFirebaseConfigured() && Array.isArray(articles) && articles.length > 0) {
      try {
        const dbResult = await getDbArticles({ lang, limit: 100 });
        if (dbResult?.articles?.length > 0) {
          const dbMap = new Map(dbResult.articles.map((d) => [String(d.prid), d]));
          articles = articles.map((a) => {
            const archived = dbMap.get(String(a.prid));
            if (archived && (archived.paragraphs?.length > 0 || archived.fullText?.length > 120)) {
              return {
                ...a,
                description:
                  archived.description && archived.description.length > (a.description?.length || 0)
                    ? archived.description
                    : a.description,
                wholeSummary: archived.wholeSummary || archived.description || a.description,
                fullText: archived.fullText || a.fullText,
                paragraphs: archived.paragraphs?.length ? archived.paragraphs : a.paragraphs,
                keyTakeaways: archived.keyTakeaways?.length ? archived.keyTakeaways : a.keyTakeaways,
                ministry: archived.ministry || a.ministry,
                images: archived.images?.length ? archived.images : a.images,
              };
            }
            return a;
          });
        }
        // Persist today's news into Firebase Firestore in background
        upsertArticles(articles).catch(() => {});
        availableDates = await getAvailableArchiveDates(lang);
        if (!availableDates.includes(todayKey)) availableDates.unshift(todayKey);
      } catch {}
    }

    // 3. Fallback to Firebase Firestore archive if live scraper failed
    if ((!Array.isArray(articles) || articles.length === 0) && isFirebaseConfigured()) {
      try {
        const dbResult = await getDbArticles({ lang, category, search, limit: 50 });
        if (dbResult?.articles?.length > 0) {
          articles = dbResult.articles;
        }
      } catch {}
    }

    // 4. Fallback to bundled dataset
    if (!Array.isArray(articles) || articles.length === 0) {
      articles = getFallbackNews(lang).map((a) => ({ ...a, dateKey: todayKey }));
    }

    let filtered = articles;

    if (category && category !== 'all') {
      filtered = filtered.filter((a) => a.category === category);
    }

    if (search) {
      filtered = filtered.filter(
        (a) =>
          (a.title && a.title.toLowerCase().includes(search)) ||
          (a.description && a.description.toLowerCase().includes(search)) ||
          (a.category && a.category.toLowerCase().includes(search))
      );
    }

    res.setHeader('Cache-Control', 's-maxage=120, stale-while-revalidate=300');
    return res.status(200).json({
      success: true,
      count: filtered.length,
      total: articles.length,
      lang,
      category,
      date: date || todayKey,
      availableDates,
      source: 'pib_live_engine',
      firebaseConnected: isFirebaseConfigured(),
      lastUpdated: new Date().toISOString(),
      data: filtered,
    });
  } catch (error) {
    console.error('Error in /api/news handler:', error);
    const lang = getSafeLang(req.query?.lang);
    const fallback = getFallbackNews(lang);
    return res.status(200).json({
      success: true,
      count: fallback.length,
      total: fallback.length,
      lang,
      source: 'pib_fallback_engine',
      data: fallback,
    });
  }
}
