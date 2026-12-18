export const SUPPORTED_LANGUAGES = [
  { code: 'hi', name: 'हिन्दी', englishName: 'Hindi', ttsCode: 'hi', voiceCode: 'hi-IN', promptName: 'HINDI (Devanagari script)', defaultMinistry: 'भारत सरकार' },
  { code: 'en', name: 'English', englishName: 'English', ttsCode: 'en-IN', voiceCode: 'en-IN', promptName: 'ENGLISH', defaultMinistry: 'Government of India' },
  { code: 'bn', name: 'বাংলা', englishName: 'Bengali', ttsCode: 'bn', voiceCode: 'bn-IN', promptName: 'BENGALI (বাংলা script)', defaultMinistry: 'ভারত সরকার' },
  { code: 'mr', name: 'मराठी', englishName: 'Marathi', ttsCode: 'mr', voiceCode: 'mr-IN', promptName: 'MARATHI (मराठी Devanagari script)', defaultMinistry: 'भारत सरकार' },
  { code: 'ta', name: 'தமிழ்', englishName: 'Tamil', ttsCode: 'ta', voiceCode: 'ta-IN', promptName: 'TAMIL (தமிழ் script)', defaultMinistry: 'இந்திய அரசு' },
  { code: 'te', name: 'తెలుగు', englishName: 'Telugu', ttsCode: 'te', voiceCode: 'te-IN', promptName: 'TELUGU (తెలుగు script)', defaultMinistry: 'భారత ప్రభుత్వం' },
  { code: 'gu', name: 'ગુજરાતી', englishName: 'Gujarati', ttsCode: 'gu', voiceCode: 'gu-IN', promptName: 'GUJARATI (ગુજરાતી script)', defaultMinistry: 'ભારત સરકાર' },
  { code: 'kn', name: 'ಕನ್ನಡ', englishName: 'Kannada', ttsCode: 'kn', voiceCode: 'kn-IN', promptName: 'KANNADA (ಕನ್ನಡ script)', defaultMinistry: 'ಭಾರತ ಸರ್ಕಾರ' },
  { code: 'ml', name: 'മലയാളം', englishName: 'Malayalam', ttsCode: 'ml', voiceCode: 'ml-IN', promptName: 'MALAYALAM (മലയാളം script)', defaultMinistry: 'ഭാരത സർക്കാർ' },
  { code: 'pa', name: 'ਪੰਜਾਬੀ', englishName: 'Punjabi', ttsCode: 'pa', voiceCode: 'pa-IN', promptName: 'PUNJABI (Gurmukhi ਪੰਜਾਬੀ script)', defaultMinistry: 'ਭਾਰਤ ਸਰਕਾਰ' },
  { code: 'ur', name: 'اردو', englishName: 'Urdu', ttsCode: 'ur', voiceCode: 'ur-PK', promptName: 'URDU (اردو Nastaliq/Arabic script)', defaultMinistry: 'حکومت ہند' },
];

export const SUPPORTED_LANG_CODES = SUPPORTED_LANGUAGES.map((l) => l.code);

export function getSafeLang(lang = 'hi') {
  return SUPPORTED_LANG_CODES.includes(lang) ? lang : 'hi';
}

export function getLangMeta(lang = 'hi') {
  return SUPPORTED_LANGUAGES.find((l) => l.code === lang) || SUPPORTED_LANGUAGES[0];
}
