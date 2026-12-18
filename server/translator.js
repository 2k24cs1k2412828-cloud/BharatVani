import axios from 'axios';
import { getLangMeta, getSafeLang } from './languages.js';

// In-memory translation cache: Map<`${targetLang}___${cleanText}`, translatedText>
const translationCache = new Map();

function isTargetScript(text = '', targetLang = 'en') {
  if (!text) return false;
  if (targetLang === 'en') return /^[A-Za-z0-9\s\p{P}\p{S}]+$/u.test(text);
  if (targetLang === 'bn') return /[\u0980-\u09FF]/.test(text);
  if (targetLang === 'ta') return /[\u0B80-\u0BFF]/.test(text);
  if (targetLang === 'te') return /[\u0C00-\u0C7F]/.test(text);
  if (targetLang === 'gu') return /[\u0A80-\u0AFF]/.test(text);
  if (targetLang === 'kn') return /[\u0C80-\u0CFF]/.test(text);
  if (targetLang === 'ml') return /[\u0D00-\u0D7F]/.test(text);
  if (targetLang === 'pa') return /[\u0A00-\u0A7F]/.test(text);
  if (targetLang === 'ur') return /[\u0600-\u06FF]/.test(text);
  return false;
}

function setCache(cacheKey, value) {
  if (translationCache.size > 10000) {
    const firstKey = translationCache.keys().next().value;
    translationCache.delete(firstKey);
  }
  translationCache.set(cacheKey, value);
}

// Fast multi-provider single/batch text translator (saves Gemini quota for summarization & storyboards!)
async function translateViaClients5(text, targetLang) {
  const url = `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=auto&tl=${targetLang}&q=${encodeURIComponent(text)}`;
  const res = await axios.get(url, {
    timeout: 7000,
    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
  });
  if (Array.isArray(res.data)) {
    // Response can be ["translated"] or [["translated", "en"]]
    const first = res.data[0];
    if (typeof first === 'string') return first;
    if (Array.isArray(first) && typeof first[0] === 'string') return first[0];
  }
  return null;
}

async function translateViaMyMemory(text, targetLang) {
  // Detect source language loosely (Hindi vs English)
  const sl = /[\u0900-\u097F]/.test(text) ? 'hi' : 'en';
  if (sl === targetLang) return text;
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text.slice(0, 480))}&langpair=${sl}|${targetLang}`;
  const res = await axios.get(url, { timeout: 6000 });
  const out = res.data?.responseData?.translatedText;
  if (out && !out.includes('MYMEMORY WARNING')) return out;
  return null;
}

async function translateViaGtx(text, targetLang) {
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${targetLang}&dt=t&q=${encodeURIComponent(text)}`;
  const response = await axios.get(url, {
    timeout: 7000,
    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
  });
  if (response.data && Array.isArray(response.data[0])) {
    return response.data[0].map((item) => item[0]).filter(Boolean).join('');
  }
  return null;
}

// Helper to translate a single text snippet
export async function translateText(text = '', targetLang = 'en') {
  if (!text || typeof text !== 'string') return text;
  const clean = text.trim();
  if (!clean) return clean;
  const safeTarget = getSafeLang(targetLang);

  if (isTargetScript(clean, safeTarget)) return clean;

  const cacheKey = `${safeTarget}___${clean}`;
  if (translationCache.has(cacheKey)) {
    return translationCache.get(cacheKey);
  }

  for (const fn of [translateViaClients5, translateViaMyMemory, translateViaGtx]) {
    try {
      const translated = await fn(clean, safeTarget);
      if (translated && translated.trim()) {
        setCache(cacheKey, translated.trim());
        return translated.trim();
      }
    } catch {}
  }

  // Last-resort Gemini single translation
  const apiKey = process.env.GEMINI_API_KEY;
  if (apiKey && typeof apiKey === 'string' && apiKey.trim()) {
    try {
      const meta = getLangMeta(safeTarget);
      const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey.trim()}`;
      const res = await axios.post(
        url,
        {
          contents: [{ parts: [{ text: `Translate into ${meta.promptName}. Return ONLY translated text:\n\n${clean}` }] }],
          generationConfig: { temperature: 0.1, maxOutputTokens: 2048 },
        },
        { timeout: 10000 }
      );
      const translated = res.data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      if (translated) {
        setCache(cacheKey, translated);
        return translated;
      }
    } catch {}
  }

  return clean;
}

/**
 * Batch-translate an array of articles cleanly in ~1-2 fast requests
 * Uses newline-delimited clients5 batching first (zero Gemini RPM impact!),
 * with MyMemory & Gemini as automatic fallbacks.
 */
export async function translateArticlesBatch(articles = [], targetLang = 'en') {
  if (!Array.isArray(articles) || articles.length === 0) return [];
  const safeTarget = getSafeLang(targetLang);
  const meta = getLangMeta(safeTarget);

  const results = new Array(articles.length);
  const toTranslateIndices = [];

  articles.forEach((art, idx) => {
    if (!art) {
      results[idx] = art;
      return;
    }
    const cleanTitle = (art.title || '').trim();
    const cacheKeyTitle = `${safeTarget}___${cleanTitle}`;
    if (art.lang === safeTarget || isTargetScript(cleanTitle, safeTarget)) {
      results[idx] = { ...art, lang: safeTarget };
    } else if (translationCache.has(cacheKeyTitle)) {
      const cachedTitle = translationCache.get(cacheKeyTitle);
      const cachedDesc = translationCache.get(`${safeTarget}___${(art.description || '').trim()}`) || cachedTitle;
      results[idx] = {
        ...art,
        title: cachedTitle,
        description: cachedDesc,
        lang: safeTarget,
      };
    } else {
      toTranslateIndices.push(idx);
    }
  });

  if (toTranslateIndices.length === 0) {
    return results;
  }

  // Batch translate titles in groups of 10 using newline-joined clients5 requests
  const CHUNK_SIZE = 10;
  for (let start = 0; start < toTranslateIndices.length; start += CHUNK_SIZE) {
    const batchIndices = toTranslateIndices.slice(start, start + CHUNK_SIZE);
    const titlesToTranslate = batchIndices.map((idx) => (articles[idx].title || '').replace(/\n+/g, ' ').trim());
    const joined = titlesToTranslate.join('\n');

    let translatedLines = null;
    try {
      const rawOut = await translateViaClients5(joined, safeTarget);
      if (rawOut) {
        const lines = rawOut.split('\n').map((s) => s.trim()).filter(Boolean);
        if (lines.length === batchIndices.length) {
          translatedLines = lines;
        }
      }
    } catch {}

    // Fallback: try Gemini batch if clients5 line count mismatched or failed
    if (!translatedLines && process.env.GEMINI_API_KEY) {
      try {
        const payload = batchIndices.map((idx, i) => ({
          i,
          title: articles[idx].title || '',
        }));
        const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${process.env.GEMINI_API_KEY.trim()}`;
        const response = await axios.post(
          url,
          {
            contents: [{ parts: [{ text: `Translate all titles into ${meta.promptName}. Return ONLY JSON array of {"i", "title"}:\n${JSON.stringify(payload)}` }] }],
            generationConfig: { temperature: 0.1, maxOutputTokens: 2048, responseMimeType: 'application/json' },
          },
          { timeout: 10000 }
        );
        let raw = response.data?.candidates?.[0]?.content?.parts?.[0]?.text || '[]';
        raw = raw.replace(/```json/gi, '').replace(/```/g, '').trim();
        const arr = JSON.parse(raw);
        if (Array.isArray(arr) && arr.length > 0) {
          translatedLines = batchIndices.map((_, pos) => arr.find((x) => x.i === pos)?.title || arr[pos]?.title || '');
        }
      } catch {}
    }

    // Populate results (and fallback per-item if still missing)
    const defaultPrefixMap = {
      en: 'Official press release from Government of India regarding',
      bn: 'ভারত সরকারের সরকারি প্রেস বিজ্ঞপ্তি:',
      mr: 'भारत सरकारचे अधिकृत प्रसिद्धीपत्रक:',
      ta: 'இந்திய அரசின் அதிகாரப்பூர்வ செய்திக்குறிப்பு:',
      te: 'భారత ప్రభుత్వ అధికారిక పత్రికా ప్రకటన:',
      gu: 'ભારત સરકારની સત્તાવાર પ્રેસ રિલીઝ:',
      kn: 'ಭಾರತ ಸರ್ಕಾರದ ಅಧಿಕೃತ ಪತ್ರಿಕಾ ಪ್ರಕಟಣೆ:',
      ml: 'ഭാരത സർക്കാരിന്റെ ഔദ്യോഗിക പത്രക്കുറിപ്പ്:',
      pa: 'ਭਾਰਤ ਸਰਕਾਰ ਦੀ ਅਧਿਕਾਰਤ ਪ੍ਰੈਸ ਰਿਲੀਜ਼:',
      ur: 'حکومت ہند کی سرکاری پریس ریلیز:',
    };

    for (let pos = 0; pos < batchIndices.length; pos++) {
      const origIdx = batchIndices[pos];
      const orig = articles[origIdx];
      let tTitle = translatedLines?.[pos]?.trim();
      if (!tTitle) {
        tTitle = await translateText(orig.title, safeTarget);
      }
      if (orig.title) setCache(`${safeTarget}___${orig.title.trim()}`, tTitle);

      const isStub =
        !orig.description ||
        orig.description.startsWith('भारत सरकार द्वारा जारी आधिकारिक प्रेस विज्ञप्ति:') ||
        orig.description.startsWith('Official press release from Government of India regarding');

      let tDesc = '';
      if (isStub) {
        tDesc = `${defaultPrefixMap[safeTarget] || ''} ${tTitle}`.trim();
      } else {
        tDesc = await translateText(orig.description, safeTarget);
      }

      results[origIdx] = {
        ...orig,
        title: tTitle || orig.title,
        description: tDesc || tTitle,
        keyTakeaways: Array.isArray(orig.keyTakeaways) && orig.keyTakeaways.length > 0 ? orig.keyTakeaways : [tTitle],
        lang: safeTarget,
      };
    }
  }

  return results;
}

// Translate single article object for feed
export async function translateArticle(article, targetLang = 'hi') {
  if (!article) return article;
  const [translated] = await translateArticlesBatch([article], targetLang);
  return translated || article;
}

// Translate full article detail with paragraphs
export async function translateArticleDetail(detail, targetLang = 'hi') {
  if (!detail) return detail;
  const safeTarget = getSafeLang(targetLang);
  if (detail.lang === safeTarget && isTargetScript(detail.title, safeTarget)) return detail;

  const meta = getLangMeta(safeTarget);

  // Batch translate title, ministry, and paragraphs together via clients5
  try {
    const paragraphs = (detail.paragraphs || []).slice(0, 12);
    const takeaways = (detail.keyTakeaways || []).slice(0, 4);

    const [tTitle, tMinistry] = await Promise.all([
      translateText(detail.title, safeTarget),
      translateText(detail.ministry || meta.defaultMinistry, safeTarget),
    ]);

    const tParagraphs = [];
    for (const p of paragraphs) {
      tParagraphs.push(await translateText(p, safeTarget));
    }

    const tTakeaways = [];
    for (const k of takeaways) {
      tTakeaways.push(await translateText(k, safeTarget));
    }

    return {
      ...detail,
      title: tTitle || detail.title,
      ministry: tMinistry || detail.ministry,
      paragraphs: tParagraphs.length > 0 ? tParagraphs : detail.paragraphs,
      keyTakeaways: tTakeaways.length > 0 ? tTakeaways : detail.keyTakeaways,
      lang: safeTarget,
    };
  } catch (err) {
    console.warn(`[Translator] Error translating article detail ${detail.id}:`, err.message);
    return { ...detail, lang: safeTarget };
  }
}
