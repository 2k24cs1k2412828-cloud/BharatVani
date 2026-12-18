export const SUPPORTED_LANGUAGES = [
  { code: 'hi', name: 'हिन्दी', englishName: 'Hindi', ttsCode: 'hi', voiceCode: 'hi-IN', promptName: 'HINDI (Devanagari script)', defaultMinistry: 'भारत सरकार' },
  { code: 'en', name: 'English', englishName: 'English', ttsCode: 'en-IN', voiceCode: 'en-IN', promptName: 'ENGLISH', defaultMinistry: 'Government of India' },
  { code: 'ta', name: 'தமிழ்', englishName: 'Tamil', ttsCode: 'ta', voiceCode: 'ta-IN', promptName: 'TAMIL (தமிழ் script)', defaultMinistry: 'இந்திய அரசு' },
  { code: 'te', name: 'తెలుగు', englishName: 'Telugu', ttsCode: 'te', voiceCode: 'te-IN', promptName: 'TELUGU (తెలుగు script)', defaultMinistry: 'భారత ప్రభుత్వం' },
  { code: 'gu', name: 'ગુજરાતી', englishName: 'Gujarati', ttsCode: 'gu', voiceCode: 'gu-IN', promptName: 'GUJARATI (ગુજરાતી script)', defaultMinistry: 'ભારત સરકાર' },
];

export const SUPPORTED_LANG_CODES = SUPPORTED_LANGUAGES.map((l) => l.code);

export function getSafeLang(lang = 'hi') {
  return SUPPORTED_LANG_CODES.includes(lang) ? lang : 'hi';
}

export function getLangMeta(lang = 'hi') {
  return SUPPORTED_LANGUAGES.find((l) => l.code === lang) || SUPPORTED_LANGUAGES[0];
}
