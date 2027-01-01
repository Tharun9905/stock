# Enable Real Gmail / Google Sign-In & Cloud Progress Sync

Market Mitra is already configured to use **Firebase Authentication (Google Sign-In)** + **Cloud Firestore** (100% free Spark plan — no backend server required, works directly on GitHub Pages!).

Until you paste your Firebase Web App config into `js/firebase-config.js`, the website works cleanly in **Guest Mode** (progress saved in the browser). Once configured, signing in with any **Gmail / Google account** saves completed days, quiz answers, bookmarks, notes, drafts, streak, and language choice directly to the cloud so **Day 1 stays completed whenever and wherever they log in**.

## 5-Minute Setup

### 1. Create a free Firebase project
1. Go to https://console.firebase.google.com/
2. Click **Add project** (e.g. `market-mitra-365`). Google Analytics is optional.
3. Choose the **Spark (Free)** plan.

### 2. Enable Google / Gmail Sign-In
1. In the left menu, go to **Build → Authentication → Get started**.
2. Open the **Sign-in method** tab → click **Google** → toggle **Enable**.
3. Pick your support email (`tharunsaidevarla@gmail.com`) and click **Save**.
4. Open the **Settings** tab → **Authorized domains** → click **Add domain** and add:
   - `tharun9905.github.io`
   - *(Leave `localhost` enabled; also add `127.0.0.1` if testing locally on `127.0.0.1`.)*

### 3. Create Cloud Firestore & apply security rules
1. Go to **Build → Firestore Database → Create database**.
2. Choose a nearby region (e.g. `asia-south1` Mumbai) and start in **production mode**.
3. Open the **Rules** tab, paste the exact contents of [`firestore.rules`](./firestore.rules) from this repo, and click **Publish**.
   - These rules enforce strict server-side isolation: each user can **only** read/write their own `/users/{uid}` progress document.

### 4. Register your Web App & copy the config
1. Click the gear icon → **Project settings** → **General** → **Your apps** → click the **`</>` (Web)** icon.
2. Give it a nickname (e.g. `Market Mitra Web`) and click **Register app**.
3. Copy the `firebaseConfig` values (`apiKey`, `authDomain`, `projectId`, `storageBucket`, `messagingSenderId`, `appId`) into [`js/firebase-config.js`](./js/firebase-config.js).
4. Optional hardening (recommended):
   - In **Google Cloud Console → APIs & Services → Credentials**, click your browser API key and restrict **HTTP referrers** to `https://tharun9905.github.io/*` and `http://127.0.0.1:*/*`.
   - In `index.html`, you can tighten `frame-src` from `https://*.firebaseapp.com` to `https://<your-project-id>.firebaseapp.com`.

### 5. Push to GitHub Pages
```bash
git add js/firebase-config.js
git commit -m "Connect Firebase Google Sign-In and Firestore sync"
git push origin main
```
GitHub Pages automatically updates **https://tharun9905.github.io/stock/** within ~1 minute!

## How Cloud Sync Works
- **Guest Mode**: Works right away with zero login required; progress saves in the browser.
- **On Gmail Sign-In**: Guest progress automatically **merges** into the user's cloud account (never losing any completed day, bookmark, or quiz answer).
- **Live Sync Across Devices**: Marking Day 1 complete on a phone immediately updates Cloud Firestore and appears as **Completed** on laptop or any other browser signed into the same Gmail.
- **Safe Logout**: Clears the signed-in user's data from memory and UI immediately so another user on the same device won't see it.
- **Privacy**: Only masked emails (e.g. `th***@gmail.com`) are shown in UI badges, and no tokens or PII are logged.
