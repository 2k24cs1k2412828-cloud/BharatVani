import { extractAndVerifyFacts } from '../../server/factEngine.js';
import { fetchArticleDetail } from '../../server/scraper.js';
import { getSafeLang } from '../../server/languages.js';
import { isSupabaseConfigured } from '../../server/supabaseClient.js';
import {
  getArticleById,
  saveArticleDetail,
  getFactReport,
  saveFactReport,
  upsertArticles,
} from '../../server/dbService.js';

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
    const { article, rawText, lang, apiKey } = req.body || {};

    if (!article) {
      return res.status(400).json({
        success: false,
        message: 'Article object is required in request body',
      });
    }

    const safeLang = getSafeLang(lang || article.lang);
    const prid = String(article.prid || article.id || '').split('_')[0];

    // 1. Check Supabase cache first
    if (isSupabaseConfigured() && prid) {
      try {
        const cached = await getFactReport(prid, safeLang);
        if (cached) {
          return res.status(200).json({
            success: true,
            cached: true,
            data: cached,
          });
        }
      } catch {}
    }

    // 2. Ensure full text is available
    let targetArticle = { ...article, lang: safeLang };
    if ((!targetArticle.paragraphs || targetArticle.paragraphs.length <= 1) && (!targetArticle.fullText || targetArticle.fullText.length <= 120) && prid) {
      if (isSupabaseConfigured()) {
        const dbArt = await getArticleById(prid, safeLang);
        if (dbArt && (dbArt.paragraphs?.length > 0 || dbArt.fullText?.length > 120)) {
          targetArticle = { ...targetArticle, ...dbArt };
        }
      }
      if ((!targetArticle.paragraphs || targetArticle.paragraphs.length <= 1) && (!targetArticle.fullText || targetArticle.fullText.length <= 120)) {
        try {
          const detail = await fetchArticleDetail(prid, safeLang);
          if (detail) {
            targetArticle = { ...targetArticle, ...detail, lang: safeLang };
            if (isSupabaseConfigured()) {
              saveArticleDetail(prid, safeLang, detail).catch(() => {});
            }
          }
        } catch {}
      }
    }

    const factReport = await extractAndVerifyFacts({
      article: targetArticle,
      rawText: rawText || targetArticle.fullText || '',
      lang: safeLang,
      apiKey: process.env.GEMINI_API_KEY || apiKey,
    });

    if (isSupabaseConfigured() && prid && factReport) {
      upsertArticles([{ ...targetArticle, prid, id: `${prid}_${safeLang}`, lang: safeLang }])
        .then(() => saveFactReport(prid, safeLang, factReport))
        .catch(() => {});
    }

    return res.status(200).json({
      success: true,
      cached: false,
      data: factReport,
    });
  } catch (error) {
    console.error('Error in /api/news/factcheck:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to verify facts',
      error: error.message,
    });
  }
}
