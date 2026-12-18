import { generateGeminiStoryboard } from '../../server/geminiService.js';
import { fetchArticleDetail } from '../../server/scraper.js';
import { getSafeLang } from '../../server/languages.js';
import { isSupabaseConfigured } from '../../server/supabaseClient.js';
import {
  getArticleById,
  saveArticleDetail,
  getStoryboard,
  saveStoryboard,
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
    const { article, apiKey, lang, force } = req.body || {};

    if (!article) {
      return res.status(400).json({
        success: false,
        message: 'Article object is required in request body',
      });
    }

    const safeLang = getSafeLang(lang || article.lang);
    const prid = String(article.prid || article.id || '').split('_')[0];
    const articleId = article.id || prid;

    // 1. Check Supabase Storyboard Cache first (unless force regeneration)
    if (!force && isSupabaseConfigured() && prid) {
      try {
        const cachedStoryboard = await getStoryboard(prid, safeLang);
        if (cachedStoryboard && Array.isArray(cachedStoryboard.scenes) && cachedStoryboard.scenes.length > 0) {
          const dbArticle = await getArticleById(prid, safeLang);
          if (dbArticle?.description && !cachedStoryboard.wholeSummary) {
            cachedStoryboard.wholeSummary = dbArticle.description;
          }
          if (dbArticle?.keyTakeaways?.length > 0 && !cachedStoryboard.keyTakeaways) {
            cachedStoryboard.keyTakeaways = dbArticle.keyTakeaways;
          }
          return res.status(200).json({
            success: true,
            cached: true,
            data: cachedStoryboard,
          });
        }
      } catch (cacheErr) {
        console.warn('[Storyboard API] Cache check notice:', cacheErr.message);
      }
    }

    // 2. Ensure full article text is available before summarizing & building storyboard
    let targetArticle = { ...article, lang: safeLang };
    const hasFullBody =
      (Array.isArray(targetArticle.paragraphs) && targetArticle.paragraphs.length > 1) ||
      (targetArticle.fullText && targetArticle.fullText.length > 150);

    if (!hasFullBody && prid) {
      if (isSupabaseConfigured()) {
        try {
          const dbArticle = await getArticleById(prid, safeLang);
          if (dbArticle && ((dbArticle.paragraphs && dbArticle.paragraphs.length > 0) || (dbArticle.fullText && dbArticle.fullText.length > 120))) {
            targetArticle = { ...targetArticle, ...dbArticle, lang: safeLang };
          }
        } catch {}
      }

      const stillMissing =
        (!targetArticle.paragraphs || targetArticle.paragraphs.length <= 1) &&
        (!targetArticle.fullText || targetArticle.fullText.length <= 120);

      if (stillMissing) {
        try {
          const detail = await fetchArticleDetail(prid, safeLang);
          if (detail) {
            targetArticle = {
              ...targetArticle,
              title: targetArticle.title || detail.title,
              ministry: detail.ministry || targetArticle.ministry,
              paragraphs: detail.paragraphs || targetArticle.paragraphs,
              fullText: detail.fullText || (detail.paragraphs || []).join('\n\n'),
              keyTakeaways: detail.keyTakeaways?.length ? detail.keyTakeaways : targetArticle.keyTakeaways,
              images: detail.images?.length ? detail.images : targetArticle.images,
              category: detail.category || targetArticle.category,
            };
            if (isSupabaseConfigured()) {
              saveArticleDetail(prid, safeLang, detail).catch(() => {});
            }
          }
        } catch (detailErr) {
          console.warn(`[Storyboard API] Detail scrape fallback for ${prid}:`, detailErr.message);
        }
      }
    }

    // 3. Run Two-Stage Pipeline: Whole-Article Summary -> Storyboard from Summary
    const keyToUse = process.env.GEMINI_API_KEY || apiKey;
    const storyboard = await generateGeminiStoryboard(targetArticle, keyToUse, safeLang);

    // 4. Persist article summary & storyboard to Supabase in background
    if (isSupabaseConfigured() && prid && storyboard) {
      const updatedArticle = {
        ...targetArticle,
        prid,
        id: `${prid}_${safeLang}`,
        lang: safeLang,
        description: storyboard.wholeSummary || targetArticle.description,
        keyTakeaways: storyboard.keyTakeaways || targetArticle.keyTakeaways,
      };
      upsertArticles([updatedArticle])
        .then(() => saveStoryboard(prid, safeLang, storyboard))
        .catch((err) => console.warn('[Storyboard API] Background Supabase save warning:', err.message));
    }

    return res.status(200).json({
      success: true,
      cached: false,
      data: storyboard,
    });
  } catch (error) {
    console.error('Error in /api/ai/storyboard:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to generate AI storyboard',
      error: error.message,
    });
  }
}
