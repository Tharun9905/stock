/**
 * Firebase Authentication (Google / Gmail Sign-In) & Cloud Firestore sync.
 *
 * Security notes:
 * - Uses pinned modular Firebase ES SDK from Google's gstatic CDN.
 * - Never writes ID tokens, OAuth tokens, or passwords to localStorage/sessionStorage.
 * - Never logs emails, UIDs, or tokens via console.log.
 * - Masks email addresses in visible UI labels (PII minimization).
 * - Strict server-side authorization is enforced by firestore.rules.
 */

import { FIREBASE_CONFIG, FIREBASE_SDK_VERSION, isFirebaseConfigured } from './firebase-config.js';
import { emptyDay } from './storage.js';

const SDK_BASE = `https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}`;
const MAX_NOTE_LENGTH = 20_000;
const MAX_DRAFT_FIELD_LENGTH = 10_000;

let sdk = null;
let app = null;
let auth = null;
let db = null;
let googleProvider = null;
let initPromise = null;
let unsubscribeDoc = null;

/**
 * Masks an email address for UI display (e.g., "th***@gmail.com").
 */
export function maskEmail(email) {
  const raw = String(email || '').trim();
  const at = raw.indexOf('@');
  if (at <= 0) return 'Google account';
  const local = raw.slice(0, at);
  const domain = raw.slice(at + 1);
  const visible = local.length <= 2 ? local[0] : local.slice(0, 2);
  return `${visible}***@${domain}`;
}

export function isConfigured() {
  return isFirebaseConfigured();
}

export async function initCloudAuth(onUserChange) {
  if (!isFirebaseConfigured()) {
    onUserChange(null, { configured: false });
    return false;
  }

  if (!initPromise) {
    initPromise = (async () => {
      const [appMod, authMod, fsMod] = await Promise.all([
        import(`${SDK_BASE}/firebase-app.js`),
        import(`${SDK_BASE}/firebase-auth.js`),
        import(`${SDK_BASE}/firebase-firestore.js`),
      ]);
      sdk = { appMod, authMod, fsMod };
      app = appMod.initializeApp(FIREBASE_CONFIG);
      auth = authMod.getAuth(app);
      db = fsMod.getFirestore(app);
      googleProvider = new authMod.GoogleAuthProvider();
      googleProvider.setCustomParameters({ prompt: 'select_account' });
    })();
  }

  try {
    await initPromise;
  } catch {
    onUserChange(null, { configured: true, error: true });
    return false;
  }

  // Handle redirect-flow sign-in completion cleanly on mobile browsers.
  try {
    await sdk.authMod.getRedirectResult(auth);
  } catch {
    // Ignore benign empty redirect results
  }

  sdk.authMod.onAuthStateChanged(auth, (user) => {
    if (!user) {
      stopSyncListener();
      onUserChange(null, { configured: true });
      return;
    }
    const safeUser = {
      uid: user.uid,
      displayName: user.displayName ? String(user.displayName).slice(0, 60) : 'Learner',
      maskedEmail: maskEmail(user.email),
      photoURL: typeof user.photoURL === 'string' && user.photoURL.startsWith('https://') ? user.photoURL : '',
    };
    onUserChange(safeUser, { configured: true });
  });

  return true;
}

export async function signInWithGoogle() {
  if (!isFirebaseConfigured()) {
    throw new Error('NOT_CONFIGURED');
  }
  await initPromise;
  try {
    await sdk.authMod.signInWithPopup(auth, googleProvider);
  } catch (err) {
    const code = err && err.code ? String(err.code) : '';
    if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
      await sdk.authMod.signInWithRedirect(auth, googleProvider);
      return;
    }
    throw err;
  }
}

export async function signOutGoogle() {
  stopSyncListener();
  if (!auth || !sdk) return;
  await sdk.authMod.signOut(auth);
}

export function stopSyncListener() {
  if (unsubscribeDoc) {
    try {
      unsubscribeDoc();
    } catch {
      // ignore unsubscribe errors
    }
    unsubscribeDoc = null;
  }
}

function isEmptyDay(d) {
  return !d || (!d.note && !d.done && !d.star && !d.draft && (!Array.isArray(d.answers) || d.answers.every((a) => a === -1)));
}

/**
 * Compacts 365-day state into a tiny map containing only non-empty days
 * so Firestore docs stay well under 1 MB (typically < 2 KB).
 */
export function serializeCloudDoc(state, lang, theme) {
  const daysMap = Object.create(null);
  for (let i = 0; i < state.days.length; i++) {
    const d = state.days[i];
    if (isEmptyDay(d)) continue;
    const entry = {
      note: String(d.note || '').slice(0, MAX_NOTE_LENGTH),
      done: typeof d.done === 'string' && /^\d{4}-\d\d-\d\d$/.test(d.done) ? d.done : '',
      star: Boolean(d.star),
      answers: [
        [-1, 0, 1, 2].includes(d.answers[0]) ? d.answers[0] : -1,
        [-1, 0, 1, 2].includes(d.answers[1]) ? d.answers[1] : -1,
        [-1, 0, 1, 2].includes(d.answers[2]) ? d.answers[2] : -1,
      ],
      draft: null,
    };
    if (d.draft && Array.isArray(d.draft.post) && d.draft.post.length === 5) {
      entry.draft = {
        post: d.draft.post.map((p) => String(p || '').slice(0, MAX_DRAFT_FIELD_LENGTH)),
        caption: String(d.draft.caption || '').slice(0, MAX_DRAFT_FIELD_LENGTH),
        keywords: String(d.draft.keywords || '').slice(0, MAX_DRAFT_FIELD_LENGTH),
        hashtags: String(d.draft.hashtags || '').slice(0, MAX_DRAFT_FIELD_LENGTH),
        phrases: String(d.draft.phrases || '').slice(0, MAX_DRAFT_FIELD_LENGTH),
      };
    }
    daysMap[String(i + 1)] = entry;
  }

  return {
    version: 2,
    current: Number.isInteger(state.current) && state.current >= 1 && state.current <= 365 ? state.current : 1,
    part: state.part === 2 ? 2 : 1,
    lang: lang === 'en' || lang === 'both' ? lang : 'te',
    theme: theme === 'dark' ? 'dark' : 'light',
    days: daysMap,
    updatedAt: Date.now(),
  };
}

/**
 * Safely unpacks a Firestore user document into a validated 365-day state object.
 */
export function deserializeCloudDoc(data, total) {
  const days = Array.from({ length: total }, emptyDay);
  if (data && data.days && typeof data.days === 'object' && !Array.isArray(data.days)) {
    for (const [k, raw] of Object.entries(data.days)) {
      if (!/^\d{1,3}$/.test(k)) continue;
      const idx = Number(k) - 1;
      if (idx < 0 || idx >= total || !raw || typeof raw !== 'object') continue;
      const d = emptyDay();
      if (typeof raw.note === 'string') d.note = raw.note.slice(0, MAX_NOTE_LENGTH);
      if (typeof raw.done === 'string' && /^\d{4}-\d\d-\d\d$/.test(raw.done)) d.done = raw.done;
      if (typeof raw.star === 'boolean') d.star = raw.star;
      if (Array.isArray(raw.answers) && raw.answers.length === 3) {
        d.answers = raw.answers.map((a) => ([-1, 0, 1, 2].includes(a) ? a : -1));
      }
      if (
        raw.draft &&
        typeof raw.draft === 'object' &&
        Array.isArray(raw.draft.post) &&
        raw.draft.post.length === 5 &&
        raw.draft.post.every((p) => typeof p === 'string')
      ) {
        d.draft = {
          post: raw.draft.post.map((p) => p.slice(0, MAX_DRAFT_FIELD_LENGTH)),
          caption: typeof raw.draft.caption === 'string' ? raw.draft.caption.slice(0, MAX_DRAFT_FIELD_LENGTH) : '',
          keywords: typeof raw.draft.keywords === 'string' ? raw.draft.keywords.slice(0, MAX_DRAFT_FIELD_LENGTH) : '',
          hashtags: typeof raw.draft.hashtags === 'string' ? raw.draft.hashtags.slice(0, MAX_DRAFT_FIELD_LENGTH) : '',
          phrases: typeof raw.draft.phrases === 'string' ? raw.draft.phrases.slice(0, MAX_DRAFT_FIELD_LENGTH) : '',
        };
      }
      days[idx] = d;
    }
  }

  return {
    version: 2,
    current: data && Number.isInteger(data.current) && data.current >= 1 && data.current <= total ? data.current : 1,
    part: data && data.part === 2 ? 2 : 1,
    lang: data && (data.lang === 'en' || data.lang === 'both' || data.lang === 'te') ? data.lang : null,
    theme: data && (data.theme === 'dark' || data.theme === 'light') ? data.theme : null,
    updatedAt: data && Number.isInteger(data.updatedAt) ? data.updatedAt : 0,
    days,
  };
}

/**
 * Conflict-safe merge of Guest progress and Cloud progress.
 * Guarantees that completing Day 1 in either Guest or Cloud is NEVER lost.
 */
export function mergeStates(localState, cloudState, total) {
  const mergedDays = Array.from({ length: total }, (_, i) => {
    const a = localState.days[i] || emptyDay();
    const b = cloudState.days[i] || emptyDay();

    // Keep completion date if either side is done (earliest date preserves streaks accurately).
    let done = '';
    if (a.done && b.done) done = a.done < b.done ? a.done : b.done;
    else done = b.done || a.done || '';

    const answers = [0, 1, 2].map((q) => {
      if (b.answers[q] !== -1) return b.answers[q];
      return a.answers[q];
    });

    return {
      done,
      star: Boolean(a.star || b.star),
      note: b.note || a.note || '',
      answers,
      draft: b.draft || a.draft || null,
    };
  });

  const hasCloudProgress = cloudState.days.some((d) => !isEmptyDay(d));
  return {
    version: 2,
    current: hasCloudProgress ? cloudState.current : localState.current,
    part: hasCloudProgress ? cloudState.part : localState.part,
    days: mergedDays,
  };
}

export async function loadAndWatchUserDoc(uid, total, { onRemoteUpdate, onError }) {
  if (!db || !sdk) return null;
  stopSyncListener();

  const ref = sdk.fsMod.doc(db, 'users', uid);
  const initialSnap = await sdk.fsMod.getDoc(ref);
  const initialData = initialSnap.exists() ? deserializeCloudDoc(initialSnap.data(), total) : null;

  unsubscribeDoc = sdk.fsMod.onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) return;
      if (snap.metadata && snap.metadata.hasPendingWrites) return;
      onRemoteUpdate(deserializeCloudDoc(snap.data(), total));
    },
    () => {
      if (onError) onError();
    }
  );

  return initialData;
}

export async function saveUserDoc(uid, state, lang, theme) {
  if (!db || !sdk || !uid) return false;
  const ref = sdk.fsMod.doc(db, 'users', uid);
  const payload = serializeCloudDoc(state, lang, theme);
  await sdk.fsMod.setDoc(ref, payload);
  return true;
}
