import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import axios from 'axios';
import https from 'https';
import { fetchPibFeed, fetchArticleDetail } from './scraper.js';
import { generateGeminiStoryboard, summarizeFullArticle, summarizeArticlesBatch } from './geminiService.js';
import { extractAndVerifyFacts } from './factEngine.js';
import { isFirebaseConfigured } from './firebaseClient.js';
import { getLangMeta, getSafeLang, SUPPORTED_LANG_CODES } from './languages.js';
import {
  upsertArticles,
  getArticles as getDbArticles,
  getAvailableArchiveDates,
  getArticleById,
  saveArticleDetail,
  getFactReport,
  saveFactReport,
  getStoryboard,
  saveStoryboard,
  getDatabaseStats,
  toDateKey,
} from './dbService.js';

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json({ limit: '5mb' }));

// API Health Check with Database Status
app.get('/api/health', async (req, res) => {
  const dbStats = await getDatabaseStats();
  res.json({
    status: 'online',
    timestamp: new Date().toISOString(),
    service: 'BharatVani PIB Live & Archive News Engine',
    database: dbStats,
    languages: SUPPORTED_LANG_CODES,
  });
});

// API: Get PIB Feed with filters + Firebase Firestore persistence & date archive
app.get('/api/news', async (req, res) => {
  try {
    const lang = getSafeLang(req.query.lang);
    const category = req.query.category || 'all';
    const search = (req.query.search || '').trim().toLowerCase();
    const force = req.query.force === 'true';
    const useArchive = req.query.archive === 'true';
    const date = (req.query.date || '').trim();
    const todayKey = toDateKey(new Date());
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 50));
    const offset = (page - 1) * limit;

    // If historical date or archive mode requested and Firebase is configured
    if (((date && date !== todayKey) || useArchive) && isFirebaseConfigured()) {
      const dbResult = await getDbArticles({
        lang,
        category,
        search,
        limit,
        offset,
        date: date || null,
        dateFrom: req.query.dateFrom,
        dateTo: req.query.dateTo,
      });
      const availableDates = await getAvailableArchiveDates(lang);

      return res.json({
        success: true,
        count: dbResult?.articles?.length || 0,
        total: dbResult?.total || 0,
        page,
        limit,
        lang,
        category,
        date: date || 'all',
        availableDates,
        source: 'firebase_archive',
        data: dbResult?.articles || [],
      });
    }

    // Default live scrape feed
    let articles = await fetchPibFeed(lang, force);
    articles = (articles || []).map((a) => ({
      ...a,
      dateKey: a.dateKey || toDateKey(a.pubDate || new Date()),
    }));

    let availableDates = [todayKey];

    // Persist scraped articles to Firebase Firestore in the background
    if (isFirebaseConfigured() && articles && articles.length > 0) {
      upsertArticles(articles).catch((err) =>
        console.warn('Background Firebase article sync error:', err.message)
      );
      availableDates = await getAvailableArchiveDates(lang);
      if (!availableDates.includes(todayKey)) availableDates.unshift(todayKey);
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

    res.json({
      success: true,
      count: filtered.length,
      total: articles.length,
      lang,
      category,
      date: date || todayKey,
      availableDates,
      dbSynced: isFirebaseConfigured(),
      lastUpdated: new Date().toISOString(),
      data: filtered,
    });
  } catch (error) {
    console.error('Error in /api/news:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch news feed',
      error: error.message,
    });
  }
});

// API: Dedicated Historical Archive Endpoint
app.get('/api/news/archive', async (req, res) => {
  try {
    const lang = getSafeLang(req.query.lang);
    const category = req.query.category || 'all';
    const search = (req.query.search || '').trim().toLowerCase();
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const offset = (page - 1) * limit;

    const dbResult = await getDbArticles({
      lang,
      category,
      search,
      limit,
      offset,
      dateFrom: req.query.dateFrom,
      dateTo: req.query.dateTo,
    });

    if (dbResult) {
      return res.json({
        success: true,
        count: dbResult.articles.length,
        total: dbResult.total,
        page,
        limit,
        lang,
        category,
        data: dbResult.articles,
      });
    }

    // Fallback if DB not configured: return current live feed
    const articles = await fetchPibFeed(lang, false);
    res.json({
      success: true,
      count: articles.length,
      total: articles.length,
      page: 1,
      limit: articles.length,
      lang,
      category,
      fallback: true,
      data: articles,
    });
  } catch (error) {
    console.error('Error in /api/news/archive:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to query news archive',
      error: error.message,
    });
  }
});

// API: Get Full Article Detail (Checks Firebase Full-Text Archive First)
app.get('/api/news/detail', async (req, res) => {
  try {
    const prid = req.query.prid || req.query.id;
    const lang = getSafeLang(req.query.lang);

    if (!prid) {
      return res.status(400).json({
        success: false,
        message: 'PRID parameter is required',
      });
    }

    // 1. If stored in Firebase Firestore with full paragraphs/text, serve immediately from archive
    if (isFirebaseConfigured()) {
      const dbArticle = await getArticleById(prid, lang);
      if (dbArticle && dbArticle.paragraphs && dbArticle.paragraphs.length > 0) {
        return res.json({
          success: true,
          source: 'firebase_archive',
          data: dbArticle,
        });
      }
    }

    // 2. Otherwise scrape from live PIB
    const detail = await fetchArticleDetail(prid, lang);

    // Save detailed paragraphs & takeaways to Firebase if configured
    if (isFirebaseConfigured() && detail) {
      saveArticleDetail(prid, lang, detail).catch((err) =>
        console.warn('Background Firebase saveArticleDetail error:', err.message)
      );
    }

    res.json({
      success: true,
      data: detail,
    });
  } catch (error) {
    console.error('Error in /api/news/detail:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch article detail',
      error: error.message,
    });
  }
});

// API: Summarize single article or batch of articles
app.post('/api/news/summarize', async (req, res) => {
  try {
    const { article, articles, apiKey, lang } = req.body || {};
    const safeLang = getSafeLang(lang || article?.lang);
    const keyToUse = process.env.GEMINI_API_KEY || apiKey;

    if (article) {
      const prid = String(article.prid || article.id || '').split('_')[0];
      let target = { ...article, lang: safeLang };
      if ((!target.paragraphs || target.paragraphs.length <= 1) && prid) {
        try {
          const detail = await fetchArticleDetail(prid, safeLang);
          if (detail) target = { ...target, ...detail, lang: safeLang };
        } catch {}
      }
      const summary = await summarizeFullArticle(target, keyToUse, safeLang);
      return res.json({ success: true, data: { ...summary, paragraphs: target.paragraphs || [] } });
    }

    if (Array.isArray(articles) && articles.length > 0) {
      const needDetail = articles.filter((a) => (!a.fullText || a.fullText.length <= 120) && (!a.paragraphs || a.paragraphs.length <= 1));
      const CONCURRENCY = 5;
      for (let i = 0; i < needDetail.length; i += CONCURRENCY) {
        await Promise.all(
          needDetail.slice(i, i + CONCURRENCY).map(async (a) => {
            const prid = String(a.prid || a.id || '').split('_')[0];
            if (!prid || prid.startsWith('pib-')) return;
            try {
              const detail = await fetchArticleDetail(prid, safeLang);
              if (detail && detail.paragraphs?.length > 0) {
                a.paragraphs = detail.paragraphs;
                a.fullText = detail.paragraphs.join('\n\n');
                a.ministry = detail.ministry || a.ministry;
              }
            } catch {}
          })
        );
      }

      const summaries = await summarizeArticlesBatch(articles, keyToUse, safeLang);
      if (isFirebaseConfigured()) {
        const toSave = articles.map((a) => {
          const s = summaries.find((x) => x.id === (a.id || a.prid) || x.prid === a.prid);
          const prid = String(a.prid || a.id || '').split('_')[0];
          return {
            ...a,
            id: `${prid}_${safeLang}`,
            prid,
            lang: safeLang,
            description: s?.wholeSummary || a.description,
            wholeSummary: s?.wholeSummary || a.wholeSummary,
            keyTakeaways: s?.keyTakeaways || a.keyTakeaways,
          };
        });
        upsertArticles(toSave).catch(() => {});
      }

      return res.json({ success: true, count: summaries.length, data: summaries });
    }

    res.status(400).json({ success: false, message: 'article or articles is required' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// API: Generate AI Visual Video Storyboard (Two-Stage: Whole Summary -> Storyboard)
app.post('/api/ai/storyboard', async (req, res) => {
  try {
    const { article, apiKey, lang, force } = req.body;

    if (!article) {
      return res.status(400).json({
        success: false,
        message: 'Article object is required in request body',
      });
    }

    const language = getSafeLang(lang || article.lang);
    const prid = String(article.prid || article.id || '').split('_')[0];

    // Check Firebase Cache first to save Gemini quotas & time
    if (!force && isFirebaseConfigured() && prid) {
      const cachedStoryboard = await getStoryboard(prid, language);
      if (cachedStoryboard && Array.isArray(cachedStoryboard.scenes) && cachedStoryboard.scenes.length > 0) {
        const dbArt = await getArticleById(prid, language);
        if (dbArt?.description) cachedStoryboard.wholeSummary = dbArt.description;
        if (dbArt?.keyTakeaways?.length) cachedStoryboard.keyTakeaways = dbArt.keyTakeaways;
        return res.json({
          success: true,
          cached: true,
          data: cachedStoryboard,
        });
      }
    }

    // Ensure full text from Firebase archive or live PIB is available
    let targetArticle = { ...article, lang: language };
    const hasFull = (Array.isArray(targetArticle.paragraphs) && targetArticle.paragraphs.length > 1) || (targetArticle.fullText && targetArticle.fullText.length > 150);
    if (!hasFull && prid) {
      if (isFirebaseConfigured()) {
        const dbArticle = await getArticleById(prid, language);
        if (dbArticle && (dbArticle.paragraphs?.length > 0 || dbArticle.fullText?.length > 120)) {
          targetArticle = { ...targetArticle, ...dbArticle, lang: language };
        }
      }
      if ((!targetArticle.paragraphs || targetArticle.paragraphs.length <= 1) && (!targetArticle.fullText || targetArticle.fullText.length <= 120)) {
        try {
          const detail = await fetchArticleDetail(prid, language);
          if (detail) {
            targetArticle = {
              ...targetArticle,
              title: targetArticle.title || detail.title,
              ministry: detail.ministry || targetArticle.ministry,
              paragraphs: detail.paragraphs || targetArticle.paragraphs,
              fullText: detail.fullText || (detail.paragraphs || []).join('\n\n'),
              keyTakeaways: detail.keyTakeaways?.length ? detail.keyTakeaways : targetArticle.keyTakeaways,
            };
            if (isFirebaseConfigured()) saveArticleDetail(prid, language, detail).catch(() => {});
          }
        } catch {}
      }
    }

    const keyToUse = process.env.GEMINI_API_KEY || apiKey;
    const storyboard = await generateGeminiStoryboard(targetArticle, keyToUse, language);

    // Persist to Firebase in background
    if (isFirebaseConfigured() && prid && storyboard) {
      upsertArticles([{
        ...targetArticle,
        prid,
        id: `${prid}_${language}`,
        lang: language,
        description: storyboard.wholeSummary || targetArticle.description,
        wholeSummary: storyboard.wholeSummary || targetArticle.wholeSummary,
        keyTakeaways: storyboard.keyTakeaways || targetArticle.keyTakeaways,
      }])
        .then(() => saveStoryboard(prid, language, storyboard))
        .catch((err) => console.warn('Firebase saveStoryboard cache error:', err.message));
    }

    res.json({
      success: true,
      cached: false,
      data: storyboard,
    });
  } catch (error) {
    console.error('Error in /api/ai/storyboard:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to generate AI storyboard',
      error: error.message,
    });
  }
});

// API: Fact Verification & Grounded Entity-Claim Extraction (with DB Cache)
app.post('/api/news/factcheck', async (req, res) => {
  try {
    const { article, rawText, lang } = req.body;

    if (!article) {
      return res.status(400).json({
        success: false,
        message: 'Article object is required in request body',
      });
    }

    const language = getSafeLang(lang || article.lang);
    const articleId = article.id || article.prid;

    // Check Firebase Cache first
    if (isFirebaseConfigured() && articleId) {
      const cachedReport = await getFactReport(articleId, language);
      if (cachedReport) {
        return res.json({
          success: true,
          cached: true,
          data: cachedReport,
        });
      }
    }

    const factReport = await extractAndVerifyFacts({
      article,
      rawText,
      lang: language,
    });

    // Save verified report to Firebase
    if (isFirebaseConfigured() && articleId && factReport) {
      saveFactReport(articleId, language, factReport).catch((err) =>
        console.warn('Firebase saveFactReport error:', err.message)
      );
    }

    res.json({
      success: true,
      cached: false,
      data: factReport,
    });
  } catch (error) {
    console.error('Error in /api/news/factcheck:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to verify facts',
      error: error.message,
    });
  }
});

// In-memory TTS audio cache for instant playback
const ttsCache = new Map();

// API: Natural Indian Female Voice Audio Stream (Google TTS Engine)
app.get('/api/tts', async (req, res) => {
  try {
    const text = (req.query.text || '').trim();
    const lang = getSafeLang(req.query.lang);

    if (!text) {
      return res.status(400).send('Text is required');
    }

    // Clean and normalize text
    const cleanText = text
      .replace(/[*#_~`]/g, '')
      .replace(/\s+/g, ' ')
      .slice(0, 200)
      .trim();

    const cacheKey = `${lang}_${cleanText}`;

    // Serve from cache if available
    if (ttsCache.has(cacheKey)) {
      const cachedBuffer = ttsCache.get(cacheKey);
      res.set({
        'Content-Type': 'audio/mpeg',
        'Content-Length': cachedBuffer.length,
        'Accept-Ranges': 'bytes',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'public, max-age=86400',
      });
      return res.send(cachedBuffer);
    }

    const googleLang = getLangMeta(lang).ttsCode || (lang === 'en' ? 'en-IN' : lang);
    const ttsUrl = `https://translate.google.com/translate_tts?ie=UTF-8&tl=${googleLang}&client=tw-ob&q=${encodeURIComponent(
      cleanText
    )}`;

    const response = await axios.get(ttsUrl, {
      responseType: 'arraybuffer',
      httpsAgent: new https.Agent({ family: 4 }),
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        Referer: 'https://translate.google.com/',
        Accept: '*/*',
      },
      timeout: 10000,
    });

    const buffer = Buffer.from(response.data);

    // Save to cache (limit cache size to 200 items)
    if (ttsCache.size > 200) {
      const firstKey = ttsCache.keys().next().value;
      ttsCache.delete(firstKey);
    }
    ttsCache.set(cacheKey, buffer);

    res.set({
      'Content-Type': 'audio/mpeg',
      'Content-Length': buffer.length,
      'Accept-Ranges': 'bytes',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'public, max-age=86400',
    });

    return res.send(buffer);
  } catch (error) {
    console.error('Error in /api/tts:', error.message);
    res.status(500).json({ error: 'Failed to generate speech audio' });
  }
});

app.listen(PORT, () => {
  console.log(`📡 PIB News API Server running on port ${PORT}`);
  console.log(`🌐 Ready to serve news at http://localhost:${PORT}/api/news`);
});
