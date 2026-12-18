import { fetchPibFeed } from '../server/scraper.js';
import { getFallbackNews } from '../src/data/fallbackNews.js';
import { getArticles as getDbArticles, upsertArticles } from '../server/dbService.js';
import { isSupabaseConfigured } from '../server/supabaseClient.js';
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

    // 1. If requesting historical archive and database is configured
    if (useArchive && isSupabaseConfigured()) {
      try {
        const dbResult = await getDbArticles({ lang, category, search, limit: 50 });
        if (dbResult && dbResult.articles && dbResult.articles.length > 0) {
          return res.status(200).json({
            success: true,
            count: dbResult.articles.length,
            total: dbResult.total,
            lang: lang,
            category: category,
            source: 'supabase_archive',
            data: dbResult.articles,
          });
        }
      } catch (dbErr) {
        console.warn('Archive query error:', dbErr.message);
      }
    }

    let articles = [];

    // 2. Fetch live PIB news feed (1:1 parity across all 11 languages)
    try {
      articles = await fetchPibFeed(lang, force);
    } catch (scrapeErr) {
      console.warn('Scraper error in Vercel serverless function:', scrapeErr.message);
    }

    // 3. Merge existing full-text & summary metadata from Supabase if available
    if (isSupabaseConfigured() && Array.isArray(articles) && articles.length > 0) {
      try {
        const dbResult = await getDbArticles({ lang, limit: 50 });
        if (dbResult?.articles?.length > 0) {
          const dbMap = new Map(dbResult.articles.map((d) => [String(d.prid), d]));
          articles = articles.map((a) => {
            const archived = dbMap.get(String(a.prid));
            if (archived && (archived.paragraphs?.length > 0 || archived.fullText?.length > 120)) {
              return {
                ...a,
                description: archived.description && archived.description.length > a.description?.length ? archived.description : a.description,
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
        // Background upsert new articles
        upsertArticles(articles).catch(() => {});
      } catch {}
    }

    // 4. Fallback to Supabase historical archive if scraper failed
    if ((!Array.isArray(articles) || articles.length === 0) && isSupabaseConfigured()) {
      try {
        const dbResult = await getDbArticles({ lang, category, search, limit: 30 });
        if (dbResult?.articles?.length > 0) {
          articles = dbResult.articles;
        }
      } catch {}
    }

    // 5. Fallback to bundled dataset
    if (!Array.isArray(articles) || articles.length === 0) {
      articles = getFallbackNews(lang);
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
      lang: lang,
      category: category,
      source: 'pib_live_engine',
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
      lang: lang,
      source: 'pib_fallback_engine',
      data: fallback,
    });
  }
}
