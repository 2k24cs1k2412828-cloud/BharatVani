import { summarizeFullArticle, summarizeArticlesBatch } from '../../server/geminiService.js';
import { fetchArticleDetail } from '../../server/scraper.js';
import { getSafeLang } from '../../server/languages.js';
import { isSupabaseConfigured } from '../../server/supabaseClient.js';
import { getArticleById, upsertArticles } from '../../server/dbService.js';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST,OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version'
  );

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Method not allowed' });
  }

  try {
    const { article, articles, apiKey, lang } = req.body || {};
    const safeLang = getSafeLang(lang || article?.lang);
    const keyToUse = process.env.GEMINI_API_KEY || apiKey;

    // Mode 1: Single article full-text summary
    if (article) {
      const prid = String(article.prid || article.id || '').split('_')[0];
      let target = { ...article, lang: safeLang };

      const hasFullBody =
        (Array.isArray(target.paragraphs) && target.paragraphs.length > 1) ||
        (target.fullText && target.fullText.length > 150);

      if (!hasFullBody && prid) {
        if (isSupabaseConfigured()) {
          const dbArt = await getArticleById(prid, safeLang);
          if (dbArt && (dbArt.paragraphs?.length > 0 || dbArt.fullText?.length > 120)) {
            target = { ...target, ...dbArt, lang: safeLang };
          }
        }
        if ((!target.paragraphs || target.paragraphs.length <= 1) && (!target.fullText || target.fullText.length <= 120)) {
          try {
            const detail = await fetchArticleDetail(prid, safeLang);
            if (detail) {
              target = { ...target, ...detail, lang: safeLang };
            }
          } catch {}
        }
      }

      const summaryResult = await summarizeFullArticle(target, keyToUse, safeLang);
      if (isSupabaseConfigured() && prid) {
        upsertArticles([{
          ...target,
          prid,
          id: `${prid}_${safeLang}`,
          lang: safeLang,
          description: summaryResult.wholeSummary,
          keyTakeaways: summaryResult.keyTakeaways,
        }]).catch(() => {});
      }

      return res.status(200).json({
        success: true,
        data: {
          ...summaryResult,
          paragraphs: target.paragraphs || [],
          fullText: target.fullText || '',
          ministry: target.ministry,
        },
      });
    }

    // Mode 2: Batch summarize ALL news cards in feed
    if (Array.isArray(articles) && articles.length > 0) {
      // Enrich up to 12 articles in parallel with full text if missing, then batch summarize all
      const enrichedInput = await Promise.all(
        articles.map(async (art) => {
          const prid = String(art.prid || art.id || '').split('_')[0];
          if (art.fullText && art.fullText.length > 120) return art;
          if (isSupabaseConfigured() && prid) {
            try {
              const dbArt = await getArticleById(prid, safeLang);
              if (dbArt && (dbArt.fullText?.length > 120 || dbArt.paragraphs?.length > 0)) {
                return { ...art, ...dbArt, lang: safeLang };
              }
            } catch {}
          }
          return art;
        })
      );

      // Scrape full PIB details in small batches for any articles still missing full text (so summary covers whole article!)
      const needDetail = enrichedInput.filter((a) => (!a.fullText || a.fullText.length <= 120) && (!a.paragraphs || a.paragraphs.length <= 1));
      const CONCURRENCY = 5;
      for (let i = 0; i < needDetail.length; i += CONCURRENCY) {
        const chunk = needDetail.slice(i, i + CONCURRENCY);
        await Promise.all(
          chunk.map(async (a) => {
            const prid = String(a.prid || a.id || '').split('_')[0];
            if (!prid || prid.startsWith('pib-')) return;
            try {
              const detail = await fetchArticleDetail(prid, safeLang);
              if (detail && detail.paragraphs?.length > 0) {
                a.paragraphs = detail.paragraphs;
                a.fullText = detail.paragraphs.join('\n\n');
                a.ministry = detail.ministry || a.ministry;
                a.images = detail.images || a.images;
              }
            } catch {}
          })
        );
      }

      const summaries = await summarizeArticlesBatch(enrichedInput, keyToUse, safeLang);

      // Persist enriched summaries back to Supabase
      if (isSupabaseConfigured()) {
        const toSave = enrichedInput.map((a) => {
          const s = summaries.find((x) => x.id === (a.id || a.prid) || x.prid === a.prid);
          const prid = String(a.prid || a.id || '').split('_')[0];
          return {
            ...a,
            id: `${prid}_${safeLang}`,
            prid,
            lang: safeLang,
            description: s?.wholeSummary || a.description,
            keyTakeaways: s?.keyTakeaways || a.keyTakeaways,
          };
        });
        upsertArticles(toSave).catch(() => {});
      }

      return res.status(200).json({
        success: true,
        count: summaries.length,
        data: summaries,
      });
    }

    return res.status(400).json({
      success: false,
      message: 'Either article or articles array is required',
    });
  } catch (error) {
    console.error('Error in /api/news/summarize:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to summarize news',
      error: error.message,
    });
  }
}
