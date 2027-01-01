/**
 * Firebase Web App configuration for Market Mitra.
 *
 * These values are PUBLIC client identifiers (not admin secrets).
 * Real per-user access control is enforced server-side by firestore.rules
 * so each signed-in Gmail account can only read and write its own progress.
 *
 * To enable real Google / Gmail Sign-In on your website, follow FIREBASE_SETUP.md
 * and replace the placeholder values below with your Firebase Web App config.
 *
 * TODO(security): After adding your config:
 * 1. Deploy firestore.rules in Firebase Console -> Firestore Database -> Rules.
 * 2. Restrict the apiKey by HTTP referrer in Google Cloud Console to:
 *    https://tharun9905.github.io/ (and http://127.0.0.1:PORT/ for local tests)
 * 3. Keep FIREBASE_SDK_VERSION updated periodically for security patches.
 */

export const FIREBASE_SDK_VERSION = '13.5.1';

export const FIREBASE_CONFIG = Object.freeze({
  apiKey: 'AIzaSyDgoj_qgcx8SDgJ5JsHJlZKJvSRHdGCtI0',
  authDomain: 'stock-6bd33.firebaseapp.com',
  projectId: 'stock-6bd33',
  storageBucket: 'stock-6bd33.firebasestorage.app',
  messagingSenderId: '612135979479',
  appId: '1:612135979479:web:8a61a0ae36994c4b8ee392',
});

export function isFirebaseConfigured() {
  const { apiKey, authDomain, projectId, appId } = FIREBASE_CONFIG;
  if (!apiKey || !authDomain || !projectId || !appId) return false;
  return ![apiKey, authDomain, projectId, appId].some((v) => String(v).startsWith('YOUR_'));
}
