import { SUPPORTED_LANG_CODES } from '../server/languages.js';
import { getDatabaseStats } from '../server/dbService.js';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const dbStats = await getDatabaseStats();
  res.status(200).json({
    status: 'online',
    timestamp: new Date().toISOString(),
    service: 'BharatVani PIB Live & Archive News Engine (Firebase + Vercel Serverless)',
    database: dbStats,
    languages: SUPPORTED_LANG_CODES,
    endpoints: [
      '/api/news',
      '/api/news/detail',
      '/api/news/summarize',
      '/api/news/factcheck',
      '/api/ai/storyboard',
      '/api/tts',
      '/api/health',
    ],
  });
}
