import React, { useState, useEffect, useMemo } from 'react';
import axios from 'axios';
import {
  RotateCw,
  Inbox,
  Sprout,
  Terminal,
  Radio,
  X,
  Calendar,
} from 'lucide-react';

import Navbar from './components/Navbar';
import HeroBanner from './components/HeroBanner';
import CategoryPills from './components/CategoryPills';
import SearchBar from './components/SearchBar';
import NewsCard from './components/NewsCard';
import ArticleModal from './components/ArticleModal';
import VideoPlayerModal from './components/VideoPlayerModal';
import FactSheetModal from './components/FactSheetModal';
import AudioPlayerBar from './components/AudioPlayerBar';
import Footer from './components/Footer';
import LandingPage from './components/LandingPage';
import LanguageSelectionModal from './components/LanguageSelectionModal';
import AuthModal from './components/AuthModal';
import ProfileModal from './components/ProfileModal';

import { getTranslation } from './translations';
import { speakFemaleVoice, stopAllSpeech, pauseSpeech, resumeSpeech } from './utils/voiceEngine';
import {
  subscribeToLiveNews,
  subscribeFirebaseAuth,
  isFirebaseClientConfigured,
  fetchArticlesFromFirebase,
  saveUserProfile,
} from './utils/firebaseClient';
import { getFallbackNews } from './data/fallbackNews';
import { getLangMeta } from './utils/languages';

const API_BASE = import.meta.env.VITE_API_URL || '';

export default function App() {
  const [currentUser, setCurrentUser] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('bharatvani_user') || 'null');
    } catch {
      return null;
    }
  });

  // Show Login/Signup + Language Portal first if user is not signed in yet
  const [showLanding, setShowLanding] = useState(() => {
    const hasUser = Boolean(localStorage.getItem('bharatvani_user'));
    const seenGateway = Boolean(localStorage.getItem('bharatvani_landing_seen'));
    return !hasUser && !seenGateway;
  });

  const [showLanguageModal, setShowLanguageModal] = useState(false);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);

  // Single Active Language (one language at a time)
  const [lang, setLang] = useState(() => localStorage.getItem('pib_lang') || 'hi');
  const [theme, setTheme] = useState(() => localStorage.getItem('pib_theme') || 'light');
  const [mode, setMode] = useState(() => localStorage.getItem('pib_mode') || 'kisan');
  const [fontScale, setFontScale] = useState(() => parseFloat(localStorage.getItem('pib_font_scale') || '1'));

  const [activeCategory, setActiveCategory] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDate, setSelectedDate] = useState(''); // '' = Today Live, 'all' = All Archive, 'YYYY-MM-DD' = Specific date
  const [availableDates, setAvailableDates] = useState([]);
  const [articles, setArticles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Modals for news detail, video, fact-check
  const [selectedArticle, setSelectedArticle] = useState(null);
  const [videoArticle, setVideoArticle] = useState(null);
  const [factArticle, setFactArticle] = useState(null);

  // Real-time notification toast from Firebase Firestore
  const [realtimeNotification, setRealtimeNotification] = useState(null);

  // Bookmarks & Reading History
  const [bookmarks, setBookmarks] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('pib_bookmarks') || '[]');
    } catch {
      return [];
    }
  });

  const [readingHistory, setReadingHistory] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('pib_reading_history') || '[]');
    } catch {
      return [];
    }
  });

  const [audioState, setAudioState] = useState({
    isPlaying: false,
    isPaused: false,
    currentArticle: null,
    rate: 1,
  });

  const t = getTranslation(lang);

  // Sync settings to localStorage & HTML DOM
  useEffect(() => {
    localStorage.setItem('pib_lang', lang);
    document.documentElement.setAttribute('lang', lang);
    document.documentElement.setAttribute('dir', getLangMeta(lang).dir || 'ltr');
  }, [lang]);

  useEffect(() => {
    localStorage.setItem('pib_theme', theme);
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem('pib_mode', mode);
  }, [mode]);

  useEffect(() => {
    localStorage.setItem('pib_font_scale', fontScale.toString());
    document.documentElement.style.setProperty('--font-scale', fontScale.toString());
  }, [fontScale]);

  useEffect(() => {
    localStorage.setItem('pib_bookmarks', JSON.stringify(bookmarks));
  }, [bookmarks]);

  useEffect(() => {
    localStorage.setItem('pib_reading_history', JSON.stringify(readingHistory));
  }, [readingHistory]);

  // Keyboard Escape handler for smooth Newsroom UX
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (videoArticle) { stopAllSpeech(); setVideoArticle(null); }
        else if (factArticle) setFactArticle(null);
        else if (selectedArticle) setSelectedArticle(null);
        else if (showProfileModal) setShowProfileModal(false);
        else if (showLanguageModal) setShowLanguageModal(false);
        else if (showAuthModal) setShowAuthModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [videoArticle, factArticle, selectedArticle, showProfileModal, showLanguageModal, showAuthModal]);

  // Listen to Firebase Auth State & Load Personalized Profile Preferences
  useEffect(() => {
    if (!isFirebaseClientConfigured()) return;

    const unsubscribe = subscribeFirebaseAuth((user) => {
      if (user) {
        setCurrentUser(user);
        localStorage.setItem('bharatvani_user', JSON.stringify(user));

        const profile = user.profile || {};
        if (profile.preferredLang && ['hi', 'en', 'ta', 'te', 'gu'].includes(profile.preferredLang)) {
          setLang(profile.preferredLang);
        }
        if (profile.readingMode) {
          setMode(profile.readingMode);
        }
        if (Array.isArray(profile.bookmarks) && profile.bookmarks.length > 0) {
          setBookmarks(profile.bookmarks);
        }
        if (Array.isArray(profile.readingHistory) && profile.readingHistory.length > 0) {
          setReadingHistory(profile.readingHistory);
        }
      }
    });

    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, []);

  // Switch single active language and persist to Firebase User Profile if signed in
  const handleLanguageChange = (newLang) => {
    setLang(newLang);
    if (currentUser) {
      const updatedUser = {
        ...currentUser,
        user_metadata: {
          ...currentUser.user_metadata,
          preferred_lang: newLang,
        },
      };
      setCurrentUser(updatedUser);
      localStorage.setItem('bharatvani_user', JSON.stringify(updatedUser));
      if (isFirebaseClientConfigured() && currentUser.uid) {
        saveUserProfile(currentUser.uid, { preferredLang: newLang }).catch(() => {});
      }
    }
  };

  // Background Batch Summarization: ensures ALL news items get complete whole-article summaries
  const enrichArticleSummaries = async (articlesList = [], targetLang = 'hi') => {
    const needsSummary = articlesList.filter((a) => {
      const desc = a.description || '';
      const isStubDesc =
        desc.startsWith('भारत सरकार द्वारा जारी आधिकारिक प्रेस विज्ञप्ति:') ||
        desc.startsWith('Official press release from Government of India regarding') ||
        desc.length < 40;
      return isStubDesc && (!a.wholeSummary || a.wholeSummary.length < 40);
    });

    if (needsSummary.length === 0) return;

    const apiKey = typeof window !== 'undefined' ? (localStorage.getItem('pib_gemini_key') || '') : '';
    const BATCH_SIZE = 10;

    for (let i = 0; i < needsSummary.length; i += BATCH_SIZE) {
      const chunk = needsSummary.slice(i, i + BATCH_SIZE);
      try {
        const res = await axios.post(
          `${API_BASE}/api/news/summarize`,
          { articles: chunk, lang: targetLang, apiKey },
          { timeout: 22000 }
        );
        if (res.data?.success && Array.isArray(res.data.data)) {
          const sumMap = new Map(res.data.data.map((s) => [String(s.prid || s.id), s]));
          setArticles((prev) =>
            prev.map((item) => {
              const match = sumMap.get(String(item.prid || item.id));
              if (match && match.wholeSummary) {
                return {
                  ...item,
                  description: match.wholeSummary,
                  wholeSummary: match.wholeSummary,
                  keyTakeaways: match.keyTakeaways?.length ? match.keyTakeaways : item.keyTakeaways,
                };
              }
              return item;
            })
          );
        }
      } catch (err) {
        console.warn('Background summary enrichment notice:', err.message);
        break;
      }
    }
  };

  // Fetch News Feed (supports Today Live, Specific Historical Date, or All Firebase Archive)
  const fetchNews = async (force = false, dateOverride = selectedDate) => {
    if (force) setIsRefreshing(true);
    else setLoading(true);

    let loadedArticles = [];
    const isHistorical = Boolean(dateOverride);
    const params = new URLSearchParams({
      lang,
      force: String(force),
    });

    if (dateOverride === 'all') {
      params.set('archive', 'true');
    } else if (dateOverride) {
      params.set('date', dateOverride);
    }

    // 1. Attempt to fetch from Backend / Serverless API
    try {
      const res = await axios.get(`${API_BASE}/api/news?${params.toString()}`, {
        timeout: 15000,
      });
      if (res.data && res.data.success && Array.isArray(res.data.data)) {
        loadedArticles = res.data.data;
        if (Array.isArray(res.data.availableDates) && res.data.availableDates.length > 0) {
          setAvailableDates(res.data.availableDates);
        }
      }
    } catch (err) {
      console.warn('Backend API unavailable, checking Firebase / fallback:', err.message);
    }

    // 2. If backend failed or returned empty on historical date, query Firebase Firestore directly
    if (loadedArticles.length === 0 && isFirebaseClientConfigured()) {
      try {
        const fbArticles = await fetchArticlesFromFirebase(lang, {
          date: dateOverride && dateOverride !== 'all' ? dateOverride : '',
        });
        if (fbArticles && fbArticles.length > 0) {
          loadedArticles = fbArticles;
        }
      } catch (err) {
        console.warn('Direct Firebase fetch failed:', err.message);
      }
    }

    // 3. Only use bundled fallback on Live Today (if user explicitly picked a past date with 0 archived stories, show clean empty archive state)
    if (loadedArticles.length === 0 && !isHistorical) {
      loadedArticles = getFallbackNews(lang);
    }

    setArticles(loadedArticles);
    setLoading(false);
    setIsRefreshing(false);

    if (loadedArticles.length > 0) {
      enrichArticleSummaries(loadedArticles, lang);
    }
  };

  useEffect(() => {
    fetchNews(false, selectedDate);
  }, [lang, selectedDate]);

  // Real-time Firebase Firestore Listener for Live Incoming News
  useEffect(() => {
    const unsubscribe = subscribeToLiveNews((newArticle) => {
      if (selectedDate && selectedDate !== newArticle.dateKey) return;
      setArticles((prev) => {
        if (prev.some((a) => a.id === newArticle.id || a.prid === newArticle.prid)) {
          return prev;
        }
        return [newArticle, ...prev];
      });

      setRealtimeNotification({
        title: newArticle.title,
        article: newArticle,
        time: new Date().toLocaleTimeString(),
      });
    }, lang);

    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, [lang, selectedDate]);

  const handleExploreNews = () => {
    localStorage.setItem('bharatvani_landing_seen', 'true');
    setShowLanding(false);
  };

  // Open Article + Record into User Reading History (synced to Firebase)
  const handleOpenArticle = (article) => {
    setSelectedArticle(article);
    if (!article) return;

    setReadingHistory((prev) => {
      const compact = {
        id: article.id,
        prid: article.prid,
        title: article.title,
        description: article.description,
        category: article.category,
        ministry: article.ministry,
        lang: article.lang || lang,
        pubDate: article.pubDate,
        dateKey: article.dateKey,
      };
      const next = [compact, ...prev.filter((h) => h.id !== article.id)].slice(0, 20);
      if (currentUser?.uid && isFirebaseClientConfigured()) {
        saveUserProfile(currentUser.uid, { readingHistory: next }).catch(() => {});
      }
      return next;
    });
  };

  // Bookmarking Toggle (synced to Firebase User Profile)
  const toggleBookmark = (article) => {
    setBookmarks((prev) => {
      const exists = prev.some((b) => b.id === article.id);
      const next = exists ? prev.filter((b) => b.id !== article.id) : [...prev, article];
      if (currentUser?.uid && isFirebaseClientConfigured()) {
        saveUserProfile(currentUser.uid, { bookmarks: next }).catch(() => {});
      }
      return next;
    });
  };

  const stopAudio = () => {
    stopAllSpeech();
    setAudioState((prev) => ({
      ...prev,
      isPlaying: false,
      isPaused: false,
      currentArticle: null,
    }));
  };

  const playAudio = (article) => {
    if (audioState.isPlaying && audioState.currentArticle?.id === article.id) {
      if (audioState.isPaused) {
        resumeSpeech();
        setAudioState((prev) => ({ ...prev, isPaused: false }));
      } else {
        pauseSpeech();
        setAudioState((prev) => ({ ...prev, isPaused: true }));
      }
      return;
    }

    stopAudio();

    const textToSpeak = article.textToRead || `${article.title}. ${article.description || ''}`;

    speakFemaleVoice({
      text: textToSpeak,
      lang,
      rate: audioState.rate,
      onEnd: () => {
        setAudioState((prev) => ({
          ...prev,
          isPlaying: false,
          isPaused: false,
          currentArticle: null,
        }));
      },
      onError: () => {
        setAudioState((prev) => ({
          ...prev,
          isPlaying: false,
          isPaused: false,
          currentArticle: null,
        }));
      },
    });

    setAudioState((prev) => ({
      ...prev,
      isPlaying: true,
      isPaused: false,
      currentArticle: article,
    }));
  };

  const togglePauseAudio = () => {
    if (audioState.isPaused) {
      resumeSpeech();
      setAudioState((prev) => ({ ...prev, isPaused: false }));
    } else {
      pauseSpeech();
      setAudioState((prev) => ({ ...prev, isPaused: true }));
    }
  };

  const changeAudioRate = (newRate) => {
    setAudioState((prev) => ({ ...prev, rate: newRate }));
    if (audioState.isPlaying && audioState.currentArticle) {
      playAudio(audioState.currentArticle);
    }
  };

  const openVideoPlayer = (article) => {
    stopAudio();
    setVideoArticle(article);
  };

  const preferredTopics = currentUser?.user_metadata?.preferred_categories || [];
  const hasPersonalization = Boolean(currentUser && preferredTopics.length > 0);

  const counts = useMemo(() => {
    const res = { all: articles.length };
    articles.forEach((a) => {
      res[a.category] = (res[a.category] || 0) + 1;
    });
    return res;
  }, [articles]);

  const forYouCount = useMemo(() => {
    if (!hasPersonalization) return 0;
    return articles.filter((a) => preferredTopics.includes(a.category)).length;
  }, [articles, hasPersonalization, preferredTopics]);

  const filteredArticles = useMemo(() => {
    let list = articles;

    if (activeCategory === 'bookmarks') {
      list = bookmarks;
    } else if (activeCategory === 'for_you' && hasPersonalization) {
      list = list.filter((a) => preferredTopics.includes(a.category));
    } else if (activeCategory !== 'all') {
      list = list.filter((a) => a.category === activeCategory);
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter((a) =>
        (a.title && a.title.toLowerCase().includes(q)) ||
        (a.description && a.description.toLowerCase().includes(q)) ||
        (a.category && a.category.toLowerCase().includes(q)) ||
        (a.prid && a.prid.toString().includes(q))
      );
    }

    return list;
  }, [articles, bookmarks, activeCategory, searchQuery, hasPersonalization, preferredTopics]);

  const spotlightArticle = useMemo(() => {
    if (filteredArticles.length > 0 && (activeCategory === 'all' || activeCategory === 'for_you') && !searchQuery) {
      return filteredArticles[0];
    }
    return null;
  }, [filteredArticles, activeCategory, searchQuery]);

  const gridArticles = useMemo(() => {
    if (spotlightArticle && (activeCategory === 'all' || activeCategory === 'for_you') && !searchQuery) {
      return filteredArticles.slice(1);
    }
    return filteredArticles;
  }, [filteredArticles, spotlightArticle, activeCategory, searchQuery]);

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      {/* Language Switcher Modal (5 Languages - One at a Time) */}
      {showLanguageModal && (
        <LanguageSelectionModal
          currentLang={lang}
          onSelectLanguage={handleLanguageChange}
          onComplete={() => setShowLanguageModal(false)}
          isModal={true}
        />
      )}

      {/* Top Sticky Navigation */}
      <Navbar
        lang={lang}
        setLang={handleLanguageChange}
        theme={theme}
        setTheme={setTheme}
        mode={mode}
        setMode={setMode}
        fontScale={fontScale}
        setFontScale={setFontScale}
        onRefresh={() => fetchNews(true, selectedDate)}
        isRefreshing={isRefreshing}
        bookmarkCount={bookmarks.length}
        activeCategory={activeCategory}
        setActiveCategory={setActiveCategory}
        user={currentUser}
        onOpenAuth={() => setShowAuthModal(true)}
        onOpenProfile={() => setShowProfileModal(true)}
        onOpenLanguageModal={() => setShowLanguageModal(true)}
        onOpenLanding={() => setShowLanding(true)}
      />

      {/* Main View: Login/Signup + Language Portal First OR Interactive Newsroom */}
      {showLanding ? (
        <LandingPage
          lang={lang}
          setLang={handleLanguageChange}
          articles={articles}
          onExploreNews={handleExploreNews}
          onOpenAuth={() => setShowAuthModal(true)}
          onOpenArticle={handleOpenArticle}
          onPlayAudio={(art) => playAudio(art)}
          onWatchVideo={(art) => openVideoPlayer(art)}
          onOpenFactSheet={(art) => setFactArticle(art)}
          currentUser={currentUser}
          onAuthSuccess={(u) => {
            setCurrentUser(u);
            if (u?.user_metadata?.preferred_lang) {
              setLang(u.user_metadata.preferred_lang);
            }
          }}
        />
      ) : (
        <>
          {/* Live Breaking News Ticker Strip */}
          {articles.length > 0 && (
            <div style={{
              background: 'var(--bg-secondary)',
              borderBottom: '1px solid var(--border-color)',
              padding: '0.4rem 1.25rem',
              fontSize: '0.8rem',
              display: 'flex',
              alignItems: 'center',
              gap: '0.75rem',
              overflow: 'hidden',
            }}>
              <span style={{
                background: '#b91c1c',
                color: '#fff',
                fontWeight: '800',
                fontSize: '0.68rem',
                padding: '2px 7px',
                borderRadius: '3px',
                textTransform: 'uppercase',
                flexShrink: 0,
              }}>
                {t.headlineBadge || 'HEADLINES'}
              </span>
              <div style={{
                display: 'flex',
                gap: '1.5rem',
                overflowX: 'auto',
                whiteSpace: 'nowrap',
                scrollbarWidth: 'none',
              }}>
                {articles.slice(0, 5).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleOpenArticle(item)}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: 'var(--text-primary)',
                      fontWeight: '600',
                      fontSize: '0.8rem',
                      cursor: 'pointer',
                      padding: 0,
                    }}
                  >
                    • {item.title}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Real-time Live PIB Press Release Toast Banner */}
          {realtimeNotification && (
            <div style={{
              background: 'linear-gradient(135deg, #1e3c72 0%, #2a5298 100%)',
              color: '#ffffff',
              padding: '0.65rem 1.25rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
              fontSize: '0.88rem',
              zIndex: 90,
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', flex: 1, overflow: 'hidden' }}>
                <span style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  background: '#ef4444',
                  color: '#fff',
                  fontSize: '0.72rem',
                  fontWeight: 800,
                  padding: '2px 8px',
                  borderRadius: '999px',
                  textTransform: 'uppercase',
                }}>
                  <Radio size={12} /> LIVE
                </span>
                <span style={{ fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {lang === 'hi' ? 'ताज़ा विज्ञप्ति:' : 'New Release:'} {realtimeNotification.title}
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexShrink: 0 }}>
                <button
                  onClick={() => {
                    handleOpenArticle(realtimeNotification.article);
                    setRealtimeNotification(null);
                  }}
                  style={{
                    background: '#ffffff',
                    color: '#1e3c72',
                    border: 'none',
                    fontWeight: 700,
                    fontSize: '0.78rem',
                    padding: '4px 10px',
                    borderRadius: '4px',
                    cursor: 'pointer',
                  }}
                >
                  {lang === 'hi' ? 'अभी देखें' : 'View Now'}
                </button>
                <button
                  onClick={() => setRealtimeNotification(null)}
                  style={{ background: 'transparent', border: 'none', color: '#ffffff', cursor: 'pointer', display: 'flex' }}
                  title="Close"
                >
                  <X size={16} />
                </button>
              </div>
            </div>
          )}

          {/* Main Content Area */}
          <main className="container" style={{ flex: 1, paddingBottom: '3rem' }}>
            {/* Historical Date Indicator Banner if viewing a past date */}
            {selectedDate && (
              <div style={{
                marginTop: '1rem',
                padding: '0.6rem 1rem',
                background: 'var(--gov-navy-light)',
                border: '1px solid var(--gov-navy-border)',
                borderRadius: 'var(--radius-sm)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                fontSize: '0.84rem',
                color: 'var(--gov-navy)',
                fontWeight: '700',
              }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Calendar size={15} />
                  {selectedDate === 'all'
                    ? (lang === 'hi' ? 'संपूर्ण संग्रहीत समाचार (Firebase Archive)' : 'Showing All Archived Releases from Firebase')
                    : (lang === 'hi' ? `चयनित तिथि के समाचार: ${selectedDate}` : `Showing Archived News for Date: ${selectedDate}`)}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedDate('')}
                  style={{ textDecoration: 'underline', fontWeight: '700', color: 'var(--gov-navy)', cursor: 'pointer' }}
                >
                  {lang === 'hi' ? 'आज की लाइव खबरों पर लौटें' : 'Back to Today Live'}
                </button>
              </div>
            )}

            {/* Hero Spotlight Announcement */}
            {spotlightArticle && (
              <HeroBanner
                article={spotlightArticle}
                lang={lang}
                onOpenArticle={handleOpenArticle}
                onPlayAudio={(art) => playAudio(art)}
                onWatchVideo={(art) => openVideoPlayer(art)}
                onOpenFactSheet={(art) => setFactArticle(art)}
                isPlaying={audioState.isPlaying}
                currentAudioId={audioState.currentArticle?.id}
              />
            )}

            {/* Category Pills Filters (including personalized "For You") */}
            <div style={{ marginTop: spotlightArticle ? '1.5rem' : '1.25rem' }}>
              <CategoryPills
                activeCategory={activeCategory}
                setActiveCategory={setActiveCategory}
                counts={counts}
                lang={lang}
                bookmarkCount={bookmarks.length}
                forYouCount={forYouCount}
                hasPersonalization={hasPersonalization}
              />
            </div>

            {/* Search Bar + Date Picker */}
            <SearchBar
              searchQuery={searchQuery}
              setSearchQuery={setSearchQuery}
              totalResults={filteredArticles.length}
              lang={lang}
              selectedDate={selectedDate}
              onSelectDate={(d) => setSelectedDate(d)}
              availableDates={availableDates}
            />

            {/* Mode Indicator Banner */}
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              background: mode === 'kisan' ? 'var(--gov-green-bg)' : 'var(--gov-navy-light)',
              border: `1px solid ${mode === 'kisan' ? 'var(--gov-green-border)' : 'var(--gov-navy-border)'}`,
              borderRadius: 'var(--radius-sm)',
              padding: '0.65rem 1rem',
              margin: '0.75rem 0 1.25rem 0',
              fontSize: '0.85rem',
              color: mode === 'kisan' ? 'var(--gov-green)' : 'var(--gov-navy)',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: '600' }}>
                {mode === 'kisan' ? <Sprout size={16} /> : <Terminal size={16} />}
                <span>{mode === 'kisan' ? t.kisanModeDesc : t.proModeDesc}</span>
              </div>

              <button
                onClick={() => setMode(mode === 'kisan' ? 'pro' : 'kisan')}
                style={{
                  fontWeight: '700',
                  textDecoration: 'underline',
                  color: 'inherit',
                  fontSize: '0.82rem',
                }}
              >
                {mode === 'kisan' ? `👉 ${t.proMode}` : `👉 ${t.kisanMode}`}
              </button>
            </div>

            {/* News Cards Grid or Loading / Empty States */}
            {loading ? (
              <div style={{ textAlign: 'center', padding: '4rem 1rem', color: 'var(--text-muted)' }}>
                <RotateCw size={32} className="spin-icon" style={{ animation: 'spin 1s linear infinite', marginBottom: '1rem' }} />
                <h3>{lang === 'hi' ? 'पीआईबी से ताज़ा विज्ञप्तियां लोड हो रही हैं...' : 'Fetching press releases...'}</h3>
              </div>
            ) : gridArticles.length === 0 ? (
              <div style={{
                textAlign: 'center',
                padding: '4rem 1.5rem',
                background: 'var(--bg-card)',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--border-color)',
                marginTop: '1.5rem',
              }}>
                <Inbox size={48} color="var(--text-muted)" style={{ marginBottom: '0.75rem' }} />
                <h3 style={{ fontSize: '1.25rem', marginBottom: '0.5rem' }}>
                  {activeCategory === 'bookmarks'
                    ? t.noBookmarksTitle
                    : selectedDate
                    ? (lang === 'hi' ? `${selectedDate} के लिए कोई संग्रहीत समाचार नहीं मिला` : `No archived news found for ${selectedDate}`)
                    : t.noNewsTitle}
                </h3>
                <p style={{ color: 'var(--text-secondary)', maxWidth: '460px', margin: '0 auto 1.5rem auto', fontSize: '0.92rem' }}>
                  {activeCategory === 'bookmarks'
                    ? t.noBookmarksDesc
                    : selectedDate
                    ? (lang === 'hi' ? 'आज से आगे के सभी दैनिक समाचार स्वतः Firebase में सहेजे जाते हैं। कृपया कोई अन्य तिथि या आज की लाइव खबरें चुनें।' : 'Daily news from today onward is automatically archived in Firebase. Pick another date or return to Today Live.')
                    : t.noNewsDesc}
                </p>
                {(activeCategory !== 'all' || searchQuery || selectedDate) && (
                  <button
                    onClick={() => {
                      setActiveCategory('all');
                      setSearchQuery('');
                      setSelectedDate('');
                    }}
                    className="btn btn-primary"
                  >
                    {selectedDate ? (lang === 'hi' ? 'आज की लाइव खबरें देखें' : 'Back to Today Live') : t.viewAll}
                  </button>
                )}
              </div>
            ) : (
              <div className="news-grid">
                {gridArticles.map((article) => {
                  const isBookmarked = bookmarks.some((b) => b.id === article.id);
                  return (
                    <NewsCard
                      key={article.id}
                      article={article}
                      mode={mode}
                      lang={lang}
                      onOpenArticle={handleOpenArticle}
                      onPlayAudio={(art) => playAudio(art)}
                      onWatchVideo={(art) => openVideoPlayer(art)}
                      onOpenFactSheet={(art) => setFactArticle(art)}
                      isPlaying={audioState.isPlaying}
                      currentAudioId={audioState.currentArticle?.id}
                      isBookmarked={isBookmarked}
                      onToggleBookmark={toggleBookmark}
                    />
                  );
                })}
              </div>
            )}
          </main>
        </>
      )}

      {/* Article Detail Reading Modal */}
      {selectedArticle && (
        <ArticleModal
          article={selectedArticle}
          onClose={() => setSelectedArticle(null)}
          lang={lang}
          mode={mode}
          onPlayAudio={(art) => playAudio(art)}
          onWatchVideo={(art) => openVideoPlayer(art)}
          onOpenFactSheet={(art) => setFactArticle(art)}
          isPlaying={audioState.isPlaying}
          currentAudioId={audioState.currentArticle?.id}
          isBookmarked={bookmarks.some((b) => b.id === selectedArticle.id)}
          onToggleBookmark={toggleBookmark}
        />
      )}

      {/* Full-screen AI Video Storyboard Player */}
      {videoArticle && (
        <VideoPlayerModal
          article={videoArticle}
          onClose={() => setVideoArticle(null)}
          lang={lang}
        />
      )}

      {/* Fact Sheet & Grounding Verification Modal */}
      {factArticle && (
        <FactSheetModal
          article={factArticle}
          onClose={() => setFactArticle(null)}
          lang={lang}
        />
      )}

      {/* Floating Audio Player Bar */}
      {audioState.isPlaying && audioState.currentArticle && !videoArticle && (
        <AudioPlayerBar
          currentArticle={audioState.currentArticle}
          isPlaying={audioState.isPlaying}
          isPaused={audioState.isPaused}
          onTogglePause={togglePauseAudio}
          onStop={stopAudio}
          rate={audioState.rate}
          onChangeRate={changeAudioRate}
          lang={lang}
        />
      )}

      {/* Auth Modal (Firebase Sign Up / Sign In / Google OAuth) */}
      <AuthModal
        isOpen={showAuthModal}
        onClose={() => setShowAuthModal(false)}
        currentLang={lang}
        onSelectLanguage={handleLanguageChange}
        onAuthSuccess={(user) => {
          setCurrentUser(user);
          if (user?.user_metadata?.preferred_lang) {
            setLang(user.user_metadata.preferred_lang);
          }
          setShowAuthModal(false);
          setShowLanding(false);
        }}
      />

      {/* Personalized Profile Modal */}
      <ProfileModal
        isOpen={showProfileModal}
        onClose={() => setShowProfileModal(false)}
        user={currentUser}
        onUpdateProfile={(updatedUser) => setCurrentUser(updatedUser)}
        onSignOut={() => {
          setCurrentUser(null);
          localStorage.removeItem('bharatvani_landing_seen');
          setShowLanding(true);
        }}
        bookmarkCount={bookmarks.length}
        lang={lang}
        onChangeLang={handleLanguageChange}
        mode={mode}
        onChangeMode={setMode}
        readingHistory={readingHistory}
        onOpenArticle={handleOpenArticle}
      />

      {/* Footer */}
      <Footer lang={lang} mode={mode} onOpenLanding={() => setShowLanding(true)} />
    </div>
  );
}
