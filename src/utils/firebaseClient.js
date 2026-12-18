import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  signOut,
  onAuthStateChanged,
} from 'firebase/auth';
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  setDoc,
  getDocs,
  query,
  where,
  limit,
  onSnapshot,
} from 'firebase/firestore';

const firebaseConfig = {
  apiKey:
    import.meta.env.VITE_FIREBASE_API_KEY ||
    import.meta.env.NEXT_PUBLIC_FIREBASE_API_KEY ||
    'AIzaSyARv8FG5x5WAstVdPO9OpQ9GC8VUcVdQFY',
  authDomain:
    import.meta.env.VITE_FIREBASE_AUTH_DOMAIN ||
    import.meta.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ||
    'bharatvani-e3eb0.firebaseapp.com',
  projectId:
    import.meta.env.VITE_FIREBASE_PROJECT_ID ||
    import.meta.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
    'bharatvani-e3eb0',
  storageBucket:
    import.meta.env.VITE_FIREBASE_STORAGE_BUCKET ||
    import.meta.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET ||
    'bharatvani-e3eb0.firebasestorage.app',
  messagingSenderId:
    import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID ||
    import.meta.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID ||
    '885093419277',
  appId:
    import.meta.env.VITE_FIREBASE_APP_ID ||
    import.meta.env.NEXT_PUBLIC_FIREBASE_APP_ID ||
    '1:885093419277:web:36d745fddec813fc4b0844',
  measurementId:
    import.meta.env.VITE_FIREBASE_MEASUREMENT_ID ||
    'G-SHCSH8G6EB',
};

export const isFirebaseClientConfigured = () => {
  return Boolean(
    firebaseConfig.apiKey &&
    firebaseConfig.projectId &&
    !firebaseConfig.apiKey.includes('your_') &&
    !firebaseConfig.projectId.includes('your-')
  );
};

let app = null;
let auth = null;
let db = null;
let googleProvider = null;

if (isFirebaseClientConfigured()) {
  try {
    app = getApps().length ? getApp() : initializeApp(firebaseConfig);
    auth = getAuth(app);
    db = getFirestore(app);
    googleProvider = new GoogleAuthProvider();
    googleProvider.setCustomParameters({ prompt: 'select_account' });
  } catch (err) {
    console.warn('Firebase client init warning:', err.message);
  }
}

export { app, auth, db, googleProvider };

function normalizeFirebaseUser(fbUser, profile = {}) {
  if (!fbUser) return null;
  const fullName =
    profile.fullName ||
    fbUser.displayName ||
    fbUser.email?.split('@')[0] ||
    'Citizen';

  return {
    id: fbUser.uid,
    uid: fbUser.uid,
    email: fbUser.email || '',
    user_metadata: {
      full_name: fullName,
      avatar_url: profile.avatarUrl || fbUser.photoURL || '',
      role: profile.role || 'citizen',
      state: profile.state || 'Delhi',
      district: profile.district || 'New Delhi',
      preferred_lang: profile.preferredLang || localStorage.getItem('pib_lang') || 'hi',
      preferred_categories: profile.preferredCategories || [],
      reading_mode: profile.readingMode || localStorage.getItem('pib_mode') || 'kisan',
    },
    profile,
  };
}

export async function getUserProfile(uid) {
  if (!db || !uid) return null;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    return snap.exists() ? snap.data() : null;
  } catch (err) {
    console.warn('Firestore getUserProfile warning:', err.message);
    return null;
  }
}

export async function saveUserProfile(uid, profileData = {}) {
  if (!db || !uid) return false;
  try {
    await setDoc(
      doc(db, 'users', uid),
      {
        ...profileData,
        uid,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
    return true;
  } catch (err) {
    console.warn('Firestore saveUserProfile warning:', err.message);
    return false;
  }
}

export async function signUpWithFirebase({
  email,
  password,
  fullName,
  role = 'citizen',
  state = 'Delhi',
  district = 'New Delhi',
  preferredLang = 'hi',
  preferredCategories = [],
}) {
  if (!auth) throw new Error('Firebase Auth is not configured');

  const cred = await createUserWithEmailAndPassword(auth, email, password);
  if (fullName) {
    await updateProfile(cred.user, { displayName: fullName }).catch(() => {});
  }

  const profileData = {
    uid: cred.user.uid,
    email,
    fullName: fullName || email.split('@')[0],
    role,
    state,
    district,
    preferredLang,
    preferredCategories,
    readingMode: role === 'farmer' ? 'kisan' : 'kisan',
    bookmarks: [],
    readingHistory: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  await saveUserProfile(cred.user.uid, profileData);
  return normalizeFirebaseUser(cred.user, profileData);
}

export async function signInWithFirebase(email, password) {
  if (!auth) throw new Error('Firebase Auth is not configured');
  const cred = await signInWithEmailAndPassword(auth, email, password);
  const profile = (await getUserProfile(cred.user.uid)) || {};
  return normalizeFirebaseUser(cred.user, profile);
}

export async function signInWithGoogleFirebase(defaultLang = 'hi') {
  if (!auth || !googleProvider) throw new Error('Firebase Google Auth is not configured');
  const cred = await signInWithPopup(auth, googleProvider);
  let profile = await getUserProfile(cred.user.uid);

  if (!profile) {
    profile = {
      uid: cred.user.uid,
      email: cred.user.email || '',
      fullName: cred.user.displayName || 'Verified Citizen',
      avatarUrl: cred.user.photoURL || '',
      role: 'citizen',
      state: 'Delhi',
      district: 'New Delhi',
      preferredLang: defaultLang,
      preferredCategories: [],
      readingMode: 'kisan',
      bookmarks: [],
      readingHistory: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    await saveUserProfile(cred.user.uid, profile);
  }

  return normalizeFirebaseUser(cred.user, profile);
}

export async function signOutFirebase() {
  if (auth) {
    await signOut(auth);
  }
  localStorage.removeItem('bharatvani_user');
}

export function subscribeFirebaseAuth(callback) {
  if (!auth) return () => {};
  return onAuthStateChanged(auth, async (fbUser) => {
    if (fbUser) {
      const profile = (await getUserProfile(fbUser.uid)) || {};
      callback(normalizeFirebaseUser(fbUser, profile));
    } else {
      callback(null);
    }
  });
}

/**
 * Fetch articles directly from Firestore (supports language & specific date filtering)
 */
export async function fetchArticlesFromFirebase(lang = 'hi', { date = '' } = {}) {
  if (!db) return [];

  try {
    const q = query(
      collection(db, 'articles'),
      where('lang', '==', lang),
      limit(400)
    );
    const snapshot = await getDocs(q);
    let items = [];
    snapshot.forEach((docSnap) => {
      items.push(docSnap.data());
    });

    if (date) {
      items = items.filter((a) => a.dateKey === date);
    }

    items.sort((a, b) => new Date(b.pubDate || 0).getTime() - new Date(a.pubDate || 0).getTime());

    return items.map((item) => ({
      id: item.id || item.prid,
      prid: item.prid || item.id,
      title: item.title,
      description: item.description,
      wholeSummary: item.wholeSummary || item.description,
      fullText: item.fullText || (Array.isArray(item.paragraphs) ? item.paragraphs.join('\n\n') : '') || item.description || '',
      category: item.category || 'governance',
      ministry: item.ministry || 'Government of India',
      lang: item.lang || lang,
      link: item.link || '',
      iframeLink: item.iframeLink || '',
      pubDate: item.pubDate || item.createdAt,
      dateKey: item.dateKey || '',
      paragraphs: item.paragraphs || [],
      keyTakeaways: item.keyTakeaways || [],
      images: item.images || [],
      source: item.source || 'Press Information Bureau (PIB), GoI',
    }));
  } catch (err) {
    console.warn('Direct Firestore fetch warning:', err.message);
    return [];
  }
}

/**
 * Real-time listener on Firestore articles for live updates
 */
export function subscribeToLiveNews(onNewArticle, lang = 'hi') {
  if (!db) return () => {};

  let isInitialLoad = true;
  try {
    const q = query(
      collection(db, 'articles'),
      where('lang', '==', lang),
      limit(25)
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      if (isInitialLoad) {
        isInitialLoad = false;
        return;
      }
      snapshot.docChanges().forEach((change) => {
        if (change.type === 'added') {
          const item = change.doc.data();
          onNewArticle({
            ...item,
            isLiveIncoming: true,
          });
        }
      });
    }, (err) => {
      console.warn('Firestore live listener notice:', err.message);
    });

    return unsubscribe;
  } catch {
    return () => {};
  }
}
