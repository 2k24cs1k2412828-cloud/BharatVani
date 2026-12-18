export const SUPPORTED_LANGUAGES = [
  {
    code: 'hi',
    name: 'हिन्दी',
    englishName: 'Hindi',
    greeting: 'नमस्ते! भारतवाणी में आपका स्वागत है।',
    flag: '🇮🇳',
    voiceCode: 'hi-IN',
    ttsCode: 'hi',
    popular: true,
    dir: 'ltr',
  },
  {
    code: 'en',
    name: 'English',
    englishName: 'English',
    greeting: 'Welcome to BharatVani Government News.',
    flag: '🌐',
    voiceCode: 'en-IN',
    ttsCode: 'en-IN',
    popular: true,
    dir: 'ltr',
  },
  {
    code: 'ta',
    name: 'தமிழ்',
    englishName: 'Tamil',
    greeting: 'வணக்கம்! பாரத்வாணிக்கு உங்களை வரவேற்கிறோம்.',
    flag: '🏛️',
    voiceCode: 'ta-IN',
    ttsCode: 'ta',
    popular: true,
    dir: 'ltr',
  },
  {
    code: 'te',
    name: 'తెలుగు',
    englishName: 'Telugu',
    greeting: 'నమస్కారం! భారత్‌వాణికి స్వాగతం.',
    flag: '🌾',
    voiceCode: 'te-IN',
    ttsCode: 'te',
    popular: true,
    dir: 'ltr',
  },
  {
    code: 'gu',
    name: 'ગુજરાતી',
    englishName: 'Gujarati',
    greeting: 'નમસ્તે! ભારતવાણીમાં તમારું સ્વાગત છે.',
    flag: '⚡',
    voiceCode: 'gu-IN',
    ttsCode: 'gu',
    popular: true,
    dir: 'ltr',
  },
];

export const SUPPORTED_LANG_CODES = SUPPORTED_LANGUAGES.map((l) => l.code);

export function getLangMeta(lang = 'hi') {
  return SUPPORTED_LANGUAGES.find((l) => l.code === lang) || SUPPORTED_LANGUAGES[0];
}
