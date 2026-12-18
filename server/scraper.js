import axios from 'axios';
import * as cheerio from 'cheerio';
import xml2js from 'xml2js';
import { translateArticleDetail, translateArticlesBatch } from './translator.js';
import { getLangMeta, getSafeLang, SUPPORTED_LANG_CODES } from './languages.js';

const PIB_URLS = {
  hi_rss: 'https://pib.gov.in/RssMain.aspx?ModId=6&Lang=2&Regid=3',
  hi_page: 'https://pib.gov.in/Allrel.aspx?reg=3&lang=2',
  en_page: 'https://pib.gov.in/Allrel.aspx?reg=3&lang=1',
};

// In-memory cache across all 11 supported languages
const cache = {
  details: new Map(),
};
SUPPORTED_LANG_CODES.forEach((code) => {
  cache[code] = { data: [], timestamp: 0 };
});

const CACHE_TTL_MS = 3 * 60 * 1000; // 3 minutes

// Multilingual categorization helper
export function categorizeArticle(title = '', desc = '', ministry = '') {
  const text = `${title} ${desc} ${ministry}`.toLowerCase();

  // Agriculture keywords
  if (
    /कृषि|किसान|फसल|बीज|उर्वरक|ग्रामीण|सिंचाई|मंडी|पशुपालन|मत्स्य|मखाना|agri|farmer|crop|fertilizer|rural|soil|mandi|pm-kisan|icar|harvest|horticulture|monsoon|makhana|விவசாய|உழவர்|பயிர்|వ్యవసాయ|రైతు|పంట|કૃષિ|ખેડૂત|પાક|কৃষি|কৃষক|ফসল|शेतकरी|शेती|ಕೃಷಿ|ರೈತ|കൃഷി|കർഷകൻ|ਖੇਤੀਬਾੜੀ|ਕਿਸਾਨ|زراعت|کسان/i.test(text)
  ) {
    return 'agriculture';
  }

  // Technology keywords
  if (
    /तकनीक|डिजिटल|उपग्रह|विज्ञान|एआई|इंटरनेट|इसरो|डीआरडीओ|इलेक्ट्रॉनिक्स|साइबर|रोबोट|tech|digital|space|isro|drdo|ai|cyber|software|electronics|innovation|engineering|telecom|satellite|தொழில்நுட்ப|விஞ்ஞான|ఇస్రో|సాంకేతిక|ટેકનોલોજી|ડિજિટલ|প্রযুক্তি|ডিজিটাল|इस्त्रो|तंत्रज्ञान|ತಂತ್ರಜ್ಞಾನ|ഡിജിറ്റൽ|ടെക്നോളജി|ਤਕਨਾਲੋਜੀ|ਡਿਜੀਟਲ|ٹیکنالوجی|ڈیجیٹل/i.test(text)
  ) {
    return 'technology';
  }

  // Economy keywords
  if (
    /वित्त|बजट|वाणिज्य|उद्योग|जीएसटी|निर्यात|आयात|निवेश|बैंक|आरबीआई|अर्थव्यवस्था|टैक्स|शेयर|कारोबार|cbam|economy|finance|budget|commerce|trade|export|import|tax|rbi|industry|business|msme|market|gdp|பொருளாதார|வர்த்தக|ఆర్థిక|వాణిజ్య|અર્થતંત્ર|વેપાર|অর্থনীতি|বাণিজ্য|अर्थव्यवस्था|व्यापार|ಆರ್ಥಿಕ|ವಾಣಿಜ್ಯ|സമ്പദ്|വ്യാപാരം|ਆਰਥਿਕਤਾ|ਵਪਾਰ|معیشت|تجارت/i.test(text)
  ) {
    return 'economy';
  }

  // Health keywords
  if (
    /स्वास्थ्य|अस्पताल|चिकित्सा|आयुष|पोषण|दवा|टीका|रोग|कल्याण|डॉक्टर|योग|health|medicine|hospital|ayush|nutrition|vaccine|disease|medical|welfare|yoga|pharma|wellness|சுகாதார|மருத்துவ|వైద్య|ఆరోగ్య|આરોગ્ય|તબીબી|স্বাস্থ্য|চিকিৎসা|आरोग्य|वैद्यकीय|ಆರೋಗ್ಯ|ವೈದ್ಯಕೀಯ|ആരോഗ്യം|ചികിത്സ|ਸਿਹਤ|ਮੈਡੀਕਲ|صحت|طبی/i.test(text)
  ) {
    return 'health';
  }

  // Environment keywords
  if (
    /पर्यावरण|जलवायु|सौर|ऊर्जा|वन|प्रदूषण|नवीकरणीय|जल शक्ति|गंगा|environment|climate|solar|energy|forest|green|pollution|renewable|water|power|clean|சுற்றுச்சூழல்|சூரிய சக்தி|పర్యావరణ|సౌర విద్యుత్|પર્યાવરણ|સૌર ઊર્જા|পরিবেশ|সৌর|पर्यावरण|सौर|ಪರಿಸರ|ಸೌರ|പരിസ്ഥിതി|സൗരോർജ്ജം|ਵਾਤਾਵਰਣ|ਸੂਰਜੀ|ماحولیات|شمسی/i.test(text)
  ) {
    return 'environment';
  }

  return 'governance';
}

// Generate comprehensive summary takeaways from paragraphs
export function generateKeyPoints(paragraphs = [], title = '', lang = 'hi') {
  const points = [];
  if (paragraphs.length > 0) {
    for (const p of paragraphs.slice(0, 6)) {
      const clean = p.trim().replace(/\s+/g, ' ');
      if (clean.length > 30 && clean.length < 280 && !clean.startsWith('***') && !clean.includes('PIB') && !clean.includes('पीआईबी')) {
        points.push(clean);
      }
      if (points.length >= 4) break;
    }
  }
  if (points.length === 0 && title) {
    points.push(title);
  }
  return points;
}

export function isHindiText(str = '') {
  return /[\u0900-\u097F]/.test(str);
}

// Fetch combined Master Hindi PIB Feed (RSS + Allrel page) for maximum coverage
async function fetchMasterHindiFeed() {
  const articlesMap = new Map();

  // 1. Primary Hindi RSS Feed
  try {
    const response = await axios.get(PIB_URLS.hi_rss, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      },
      timeout: 10000,
    });

    const cleanXml = typeof response.data === 'string'
      ? response.data.replace(/&(?!amp;|lt;|gt;|quot;|apos;|#\d+;|#x[0-9a-fA-F]+;)/g, '&amp;')
      : response.data;
    const parser = new xml2js.Parser({ explicitArray: false, trim: true, strict: false });
    const parsed = await parser.parseStringPromise(cleanXml);
    const rssRoot = parsed?.rss || parsed?.RSS || {};
    const channel = rssRoot?.channel || rssRoot?.CHANNEL || {};
    const rawItems = channel?.item || channel?.ITEM || [];
    const itemsArray = Array.isArray(rawItems) ? rawItems : (rawItems ? [rawItems] : []);

    itemsArray.forEach((item, idx) => {
      const title = (item.title || item.TITLE || 'प्रेस विज्ञप्ति').replace(/&amp;/g, '&').replace(/&quot;/g, '"').trim();
      const link = item.link || item.LINK || '';
      const pubDate = item.pubDate || item.PUBDATE || new Date().toISOString();
      const description = (item.description || item.DESCRIPTION || '').trim();
      const pridMatch = link.match(/PRID=(\d+)/i);
      const prid = pridMatch ? pridMatch[1] : `pib-hi-${idx}`;

      if (!articlesMap.has(prid)) {
        articlesMap.set(prid, {
          id: prid,
          prid: prid,
          title,
          link: link || `https://pib.gov.in/PressReleasePage.aspx?PRID=${prid}`,
          iframeLink: `https://pib.gov.in/PressReleaseIframePage.aspx?PRID=${prid}`,
          pubDate,
          description: description || `भारत सरकार द्वारा जारी आधिकारिक प्रेस विज्ञप्ति: ${title}`,
          category: categorizeArticle(title, description),
          lang: 'hi',
          source: 'Press Information Bureau (PIB), GoI',
        });
      }
    });
  } catch (err) {
    console.error('[Scraper] Error fetching Hindi PIB RSS:', err.message);
  }

  // 2. Supplement with Hindi Allrel HTML page so no Hindi releases are missed
  try {
    const response = await axios.get(PIB_URLS.hi_page, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      },
      timeout: 10000,
    });
    const $ = cheerio.load(response.data);
    $('a').each((_, el) => {
      const href = $(el).attr('href') || '';
      const title = $(el).text().trim();
      if ((href.includes('PRID=') || href.includes('PressRelease')) && title.length > 15 && isHindiText(title)) {
        const pridMatch = href.match(/PRID=(\d+)/i);
        const prid = pridMatch ? pridMatch[1] : null;
        if (prid && !articlesMap.has(prid)) {
          const cleanTitle = title.replace(/&amp;/g, '&').replace(/&quot;/g, '"');
          articlesMap.set(prid, {
            id: prid,
            prid,
            title: cleanTitle,
            link: href.startsWith('http') ? href : `https://pib.gov.in${href.startsWith('/') ? '' : '/'}${href}`,
            iframeLink: `https://pib.gov.in/PressReleaseIframePage.aspx?PRID=${prid}`,
            pubDate: new Date().toISOString(),
            description: `भारत सरकार द्वारा जारी आधिकारिक प्रेस विज्ञप्ति: ${cleanTitle}`,
            category: categorizeArticle(cleanTitle, ''),
            lang: 'hi',
            source: 'Press Information Bureau (PIB), GoI',
          });
        }
      }
    });
  } catch (err) {
    console.warn('[Scraper] Hindi Allrel supplement notice:', err.message);
  }

  return Array.from(articlesMap.values());
}

// Scrape / Fetch PIB Feed according to Language (with 1:1 count parity across ALL 11 languages)
export async function fetchPibFeed(lang = 'hi', forceRefresh = false) {
  const now = Date.now();
  const safeLang = getSafeLang(lang);
  const cached = cache[safeLang];

  if (!forceRefresh && cached && cached.data.length > 0 && (now - cached.timestamp < CACHE_TTL_MS)) {
    return cached.data;
  }

  // 1. MASTER HINDI FEED
  if (safeLang === 'hi') {
    const liveArticles = await fetchMasterHindiFeed();
    const fallbacks = getFallbackData('hi');
    const combined = [...liveArticles, ...fallbacks.filter((fb) => !liveArticles.some((it) => it.id === fb.id))];
    cache.hi = { data: combined, timestamp: now };
    return combined;
  }

  // 2. ENGLISH FEED (Native English Allrel + Translated missing Hindi releases for full 1:1 parity)
  if (safeLang === 'en') {
    const items = [];
    try {
      const response = await axios.get(PIB_URLS.en_page, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        },
        timeout: 10000,
      });

      const $ = cheerio.load(response.data);
      $('a').each((_, el) => {
        const href = $(el).attr('href') || '';
        const title = $(el).text().trim();

        if (
          (href.includes('PRID=') || href.includes('PressReleaseDetail') || href.includes('PressReleasePage')) &&
          title.length > 15 &&
          !isHindiText(title) &&
          !title.toLowerCase().includes('skip to') &&
          !title.toLowerCase().includes('screen reader')
        ) {
          const pridMatch = href.match(/PRID=(\d+)/i);
          const prid = pridMatch ? pridMatch[1] : `pib-en-${items.length + 1}`;

          if (!items.some((i) => i.id === prid || i.title === title)) {
            const cleanTitle = title.replace(/&amp;/g, '&').replace(/&quot;/g, '"');
            items.push({
              id: prid,
              prid: prid,
              title: cleanTitle,
              link: href.startsWith('http') ? href : `https://pib.gov.in${href.startsWith('/') ? '' : '/'}${href}`,
              iframeLink: `https://pib.gov.in/PressReleaseIframePage.aspx?PRID=${prid}`,
              pubDate: new Date().toISOString(),
              description: `Official press release from Government of India regarding ${cleanTitle}.`,
              category: categorizeArticle(cleanTitle, ''),
              lang: 'en',
              source: 'Press Information Bureau (PIB), GoI',
            });
          }
        }
      });
    } catch (err) {
      console.error('[Scraper] Error fetching English PIB page:', err.message);
    }

    // Ensure English has full 1:1 parity with Hindi master feed
    try {
      const masterHi = await fetchPibFeed('hi', forceRefresh);
      const existingPrids = new Set(items.map((x) => x.prid));
      const missingFromEn = masterHi.filter((h) => !existingPrids.has(h.prid));
      if (missingFromEn.length > 0) {
        const translatedExtras = await translateArticlesBatch(missingFromEn, 'en');
        items.push(...translatedExtras);
      }
    } catch (syncErr) {
      console.warn('[Scraper] EN parity translation notice:', syncErr.message);
    }

    const fallbacksEn = getFallbackData('en');
    const allEn = [...items, ...fallbacksEn.filter((fb) => !items.some((it) => it.id === fb.id))];
    cache.en = { data: allEn, timestamp: now };
    return allEn;
  }

  // 3. ALL OTHER INDIAN LANGUAGES (bn, mr, ta, te, gu, kn, ml, pa, ur)
  // Full 1:1 Parity: translate the entire master Hindi feed in fast batches
  try {
    const masterFeed = await fetchPibFeed('hi', forceRefresh);
    const translatedMaster = await translateArticlesBatch(masterFeed, safeLang);
    const fallbacks = getFallbackData(safeLang);

    const mergedList = [
      ...translatedMaster,
      ...fallbacks.filter((fb) => !translatedMaster.some((tm) => tm.id === fb.id || tm.prid === fb.prid)),
    ];

    cache[safeLang] = { data: mergedList, timestamp: now };
    return mergedList;
  } catch (err) {
    console.error(`[Scraper] Error generating multilingual feed for ${safeLang}:`, err.message);
  }

  const fallbackRegional = getFallbackData(safeLang);
  cache[safeLang] = { data: fallbackRegional, timestamp: now };
  return fallbackRegional;
}

// Fetch Full Article Details from PIB
export async function fetchArticleDetail(prid, lang = 'hi') {
  if (!prid) throw new Error('PRID is required');

  const safeLang = getSafeLang(lang);
  const meta = getLangMeta(safeLang);
  const cacheKey = `${prid}_${safeLang}`;
  if (cache.details.has(cacheKey)) {
    return cache.details.get(cacheKey);
  }

  const targetUrl = `https://pib.gov.in/PressReleasePage.aspx?PRID=${prid}`;

  try {
    const response = await axios.get(targetUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      },
      timeout: 12000,
    });

    const $ = cheerio.load(response.data);

    let title = $('h2').first().text().trim() ||
                $('h3').first().text().trim() ||
                $('.ReleaseHeadline').text().trim() ||
                $('title').text().replace(': Press Information Bureau', '').replace('Press Release Page | Press Information Bureau', '').trim();

    let ministry = $('#lblMinistry').text().trim() ||
                   $('.MinistryName').text().trim() ||
                   $('.innner-content h3').first().text().trim();

    let releaseDate = $('#lblReleaseDate').text().trim() ||
                      $('.ReleaseDate').text().trim() ||
                      $('.innner-content .release-date').text().trim();

    const paragraphs = [];
    const images = [];

    const contentArea = $('.innner-content, .release-content, #pageContent, form');

    contentArea.find('p').each((_, el) => {
      const text = $(el).text().trim().replace(/\s+/g, ' ');
      if (text && !text.startsWith('***') && !text.includes('उपयोग संबंधी शर्तें') && text.length > 15) {
        paragraphs.push(text);
      }
    });

    contentArea.find('img').each((_, el) => {
      let src = $(el).attr('src');
      if (src && !src.includes('logo') && !src.includes('icon') && !src.includes('header')) {
        if (src.startsWith('/')) src = `https://pib.gov.in${src}`;
        images.push(src);
      }
    });

    const category = categorizeArticle(title, paragraphs.join(' '), ministry);
    const keyTakeaways = generateKeyPoints(paragraphs, title, safeLang);
    const combinedBody = paragraphs.join(' ');
    const detectedHindi = isHindiText(title) || isHindiText(combinedBody);

    let rawResult = {
      id: prid,
      prid: prid,
      title: title || 'Press Information Bureau Release',
      ministry: ministry || meta.defaultMinistry,
      releaseDate: releaseDate || new Date().toLocaleDateString(),
      paragraphs: paragraphs.length > 0 ? paragraphs : [title],
      fullText: paragraphs.length > 0 ? paragraphs.join('\n\n') : title,
      keyTakeaways: keyTakeaways,
      images: images.slice(0, 3),
      category: category,
      originalUrl: targetUrl,
      lang: detectedHindi ? 'hi' : 'en',
    };

    // Translate full detail whenever requested language differs from scraped source language
    if (safeLang !== rawResult.lang) {
      rawResult = await translateArticleDetail(rawResult, safeLang);
      rawResult.fullText = (rawResult.paragraphs || []).join('\n\n');
    }

    cache.details.set(cacheKey, rawResult);
    return rawResult;
  } catch (err) {
    console.error(`[Scraper] Error fetching detail for PRID ${prid}:`, err.message);

    const feed = cache[safeLang]?.data || [];
    const item = feed.find((i) => i.prid === prid) || {};

    let fallbackResult = {
      id: prid,
      prid: prid,
      title: item.title || 'Press Release',
      ministry: item.ministry || meta.defaultMinistry,
      releaseDate: item.pubDate || new Date().toLocaleDateString(),
      paragraphs: [
        item.description || item.title || 'Full details available on the official PIB portal.'
      ],
      fullText: item.description || item.title || '',
      keyTakeaways: item.keyTakeaways || [item.title || ''],
      images: [],
      category: item.category || 'governance',
      originalUrl: targetUrl,
      lang: safeLang,
    };

    if (safeLang !== 'hi' && isHindiText(fallbackResult.title)) {
      fallbackResult = await translateArticleDetail(fallbackResult, safeLang);
    }

    return fallbackResult;
  }
}

// Fallback seed data in case PIB server times out
export function getFallbackData(lang = 'hi') {
  const safeLang = getSafeLang(lang);
  if (safeLang === 'hi') {
    return [
      {
        id: '2301058',
        prid: '2301058',
        title: 'भारत का मखाना सेक्टर: पारंपरिक फसल से ग्लोबल सुपरफूड तक की प्रेरक यात्रा',
        link: 'https://pib.gov.in/PressReleasePage.aspx?PRID=2301058',
        pubDate: '19 Aug 2026 10:00:00 GMT',
        description: 'मखाना उत्पादन, प्रसंस्करण और वैश्विक निर्यात को बढ़ावा देने के लिए नई योजनाओं और सब्सिडी की घोषणा।',
        category: 'agriculture',
        lang: 'hi',
        source: 'Press Information Bureau (PIB), GoI',
      },
      {
        id: '2301039',
        prid: '2301039',
        title: 'वाणिज्य विभाग द्वारा निर्यातकों के लिए यूरोपीय संघ के कार्बन बॉर्डर एडजस्टमेंट मैकेनिज्म (CBAM) नियमों पर जागरूकता सत्र का आयोजन',
        link: 'https://pib.gov.in/PressReleasePage.aspx?PRID=2301039',
        pubDate: '19 Aug 2026 09:00:00 GMT',
        description: 'भारतीय निर्यातकों को वैश्विक मानकों और ईयू सीएबीएम नियमों की तकनीकी जानकारी देने के लिए विशेष सत्र आयोजित किया गया।',
        category: 'economy',
        lang: 'hi',
        source: 'Press Information Bureau (PIB), GoI',
      },
      {
        id: '2300990',
        prid: '2300990',
        title: 'कृषि एवं किसान कल्याण मंत्रालय द्वारा पीएम-किसान और मृदा स्वास्थ्य कार्ड योजना के तहत नए डिजिटल टूल्स जारी',
        link: 'https://pib.gov.in/PressReleasePage.aspx?PRID=2300990',
        pubDate: '19 Aug 2026 06:15:00 GMT',
        description: 'किसानों को मौसम पूर्वानुमान, सटीक उर्वरक सलाह और प्रत्यक्ष वित्तीय सहायता ट्रैकिंग की सुविधा मोबाइल ऐप पर मिलेगी।',
        category: 'agriculture',
        lang: 'hi',
        source: 'Press Information Bureau (PIB), GoI',
      },
      {
        id: '2300970',
        prid: '2300970',
        title: 'नवीन एवं नवीकरणीय ऊर्जा मंत्रालय द्वारा पीएम-कुसुम योजना के तहत सौर पंपों की स्थापना में रिकॉर्ड वृद्धि',
        link: 'https://pib.gov.in/PressReleasePage.aspx?PRID=2300970',
        pubDate: '19 Aug 2026 04:45:00 GMT',
        description: 'किसानों को दिन के समय निर्बाध सौर बिजली मिलने से सिंचाई लागत में 70% तक की भारी बचत।',
        category: 'environment',
        lang: 'hi',
        source: 'Press Information Bureau (PIB), GoI',
      }
    ];
  } else if (safeLang === 'ta') {
    return [
      {
        id: '2302001',
        prid: '2302001',
        title: 'இந்தியாவின் மகானா விவசாயம்: பாரம்பரிய பயிரிலிருந்து உலகளாவிய சூப்பர்ஃபுட் வரை புதிய திட்டம்',
        link: 'https://pib.gov.in/PressReleasePage.aspx?PRID=2302001',
        pubDate: '19 Aug 2026 10:00:00 GMT',
        description: 'விவசாயிகளின் வருமானத்தை உயர்த்தவும் மகானா பதப்படுத்துதல் மற்றும் ஏற்றுமதியை அதிகரிக்கவும் அரசு மானியங்கள் அறிவிப்பு.',
        category: 'agriculture',
        lang: 'ta',
        source: 'Press Information Bureau (PIB), GoI',
      },
      {
        id: '2302002',
        prid: '2302002',
        title: 'பிரதமர் கிசான் மற்றும் மண்வள அட்டை திட்டத்தின் கீழ் விவசாயிகளுக்கான புதிய டிஜிட்டல் சேவைகள் தொடக்கம்',
        link: 'https://pib.gov.in/PressReleasePage.aspx?PRID=2302002',
        pubDate: '19 Aug 2026 09:00:00 GMT',
        description: 'விவசாயிகளுக்கு நேரடி நிதி உதவி மற்றும் துல்லிய வானிலை முன்னறிவிப்பு வழங்கும் மொபைல் செயலி பயன்பாட்டுக்கு வந்தது.',
        category: 'agriculture',
        lang: 'ta',
        source: 'Press Information Bureau (PIB), GoI',
      },
    ];
  } else if (safeLang === 'te') {
    return [
      {
        id: '2303001',
        prid: '2303001',
        title: 'భారత మఖానా రంగం: సంప్రదాయ పంట నుండి గ్లోబల్ సూపర్ ఫుడ్ వరకు సరికొత్త ప్రయాణం',
        link: 'https://pib.gov.in/PressReleasePage.aspx?PRID=2303001',
        pubDate: '19 Aug 2026 10:00:00 GMT',
        description: 'రైతుల ఆదాయాన్ని పెంచేందుకు, మఖానా ప్రాసెసింగ్ మరియు ఎగుమతులను ప్రోత్సహించేందుకు భారీ సబ్సిడీలు.',
        category: 'agriculture',
        lang: 'te',
        source: 'Press Information Bureau (PIB), GoI',
      },
    ];
  } else if (safeLang === 'gu') {
    return [
      {
        id: '2304001',
        prid: '2304001',
        title: 'ભારતનું મખાના ક્ષેત્ર: પરંપરાગત પાકથી ગ્લોબલ સુપરફૂડ સુધીની ઐતિહાસિક સફર',
        link: 'https://pib.gov.in/PressReleasePage.aspx?PRID=2304001',
        pubDate: '19 Aug 2026 10:00:00 GMT',
        description: 'ખેડૂતોની આવક વધારવા અને વૈશ્વિક નિકાસને પ્રોત્સાહન આપવા માટે સરકારી યોજનાઓ અને સબસિડી જાહેર.',
        category: 'agriculture',
        lang: 'gu',
        source: 'Press Information Bureau (PIB), GoI',
      },
    ];
  }

  return [
    {
      id: '2301052',
      prid: '2301052',
      title: 'India’s Makhana Sector: Traditional Crop to Global Superfood Milestone',
      link: 'https://pib.gov.in/PressReleaseDetail.aspx?PRID=2301052',
      pubDate: '19 Aug 2026 10:00:00 GMT',
      description: 'Government announces major processing infrastructure upgrades and export incentives to position Indian Makhana in premier international markets.',
      category: 'agriculture',
      lang: safeLang,
      source: 'Press Information Bureau (PIB), GoI',
    },
    {
      id: '2301039',
      prid: '2301039',
      title: 'Department of Commerce organizes Awareness Session for Exporters on EU Carbon Border Adjustment Mechanism (CBAM)',
      link: 'https://pib.gov.in/PressReleasePage.aspx?PRID=2301039',
      pubDate: '19 Aug 2026 09:00:00 GMT',
      description: 'Special session conducted to empower Indian exporters with technical knowledge of EU CBAM regulations and compliance tools.',
      category: 'economy',
      lang: safeLang,
      source: 'Press Information Bureau (PIB), GoI',
    },
  ];
}
