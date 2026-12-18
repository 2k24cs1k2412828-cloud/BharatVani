import 'dotenv/config';
import { fetchPibFeed, fetchArticleDetail } from '../server/scraper.js';
import { upsertArticles } from '../server/dbService.js';
import { summarizeArticlesBatch } from '../server/geminiService.js';
import { SUPPORTED_LANG_CODES } from '../server/languages.js';

async function runSync() {
  console.log('🔄 Starting automated PIB news sync to Supabase across ALL 11 languages (with Full Text & Summaries)...');
  let totalCount = 0;

  for (const lang of SUPPORTED_LANG_CODES) {
    try {
      console.log(`📡 Fetching live PIB feed for [${lang}]...`);
      const articles = await fetchPibFeed(lang, true);
      console.log(`✅ Received ${articles.length} articles for [${lang}]`);

      // Enrich ALL releases (not just first 10) with full body text paragraphs
      console.log(`📖 Scraping full release text for ALL ${articles.length} articles in [${lang}]...`);
      const CONCURRENCY = 4;
      for (let i = 0; i < articles.length; i += CONCURRENCY) {
        const batch = articles.slice(i, i + CONCURRENCY);
        await Promise.all(
          batch.map(async (a) => {
            try {
              const detail = await fetchArticleDetail(a.prid, lang);
              if (detail && Array.isArray(detail.paragraphs) && detail.paragraphs.length > 0) {
                a.paragraphs = detail.paragraphs;
                a.fullText = detail.paragraphs.join('\n\n');
                a.keyTakeaways = detail.keyTakeaways || a.keyTakeaways;
                a.images = detail.images || a.images;
                a.ministry = detail.ministry || a.ministry;
              }
            } catch (detailErr) {
              console.warn(`  ↳ Could not fetch detail for PRID ${a.prid}:`, detailErr.message);
            }
          })
        );
      }

      // Generate whole-article summaries for ALL articles in batch
      try {
        const summaries = await summarizeArticlesBatch(articles, process.env.GEMINI_API_KEY, lang);
        articles.forEach((a) => {
          const sum = summaries.find((s) => s.id === a.id || s.prid === a.prid);
          if (sum?.wholeSummary) {
            a.description = sum.wholeSummary;
            a.wholeSummary = sum.wholeSummary;
            a.keyTakeaways = sum.keyTakeaways || a.keyTakeaways;
          }
        });
      } catch (sumErr) {
        console.warn(`  ↳ Batch summary warning for [${lang}]:`, sumErr.message);
      }

      if (articles.length > 0) {
        const ok = await upsertArticles(articles);
        console.log(`💾 Upserted ${articles.length} [${lang}] articles to Supabase: ${ok ? 'SUCCESS' : 'FAILED'}`);
        totalCount += articles.length;
      }
    } catch (err) {
      console.error(`❌ Error syncing language [${lang}]:`, err.message);
    }
  }

  console.log(`🎉 Sync completed successfully across ${SUPPORTED_LANG_CODES.length} languages! Total processed: ${totalCount}`);
}

runSync().catch((err) => {
  console.error('Fatal sync error:', err);
  process.exit(1);
});
