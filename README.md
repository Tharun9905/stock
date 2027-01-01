# Market Mitra · 365 Days of Indian Stock Market (Tenglish & English)

Live site: **https://tharun9905.github.io/stock/**

A friendly, fast, offline-ready website to learn Indian stock market basics in **Tenglish**, **English**, or **Both together** — 5 minutes a day for 365 days! Built for curious beginners and content creators by **@tharuncreations.ai**.

## What's Inside

- **3 Language Modes (`TE` · `EN` · `Both`)**: Switch effortlessly between **Tenglish**, **pure English** (all 365 lessons translated), or **Both together** right from the top bar.
- **Gmail / Google Sign-In & Cloud Sync**: Built with **Firebase Authentication (Google Sign-In)** + **Cloud Firestore** (free Spark plan). When a user signs in with Gmail and marks **Day 1 completed**, it stays completed across every device and login session. Guest mode works instantly too and auto-merges progress on sign-in. See [FIREBASE_SETUP.md](./FIREBASE_SETUP.md) for the 5-minute one-time setup!
- **365-Day Structured Path**: 12 monthly modules × 30 days + a 5-day final virtual paper portfolio project.
- **Friendly Daily Lessons (Part 1)**: Relatable chai-shop style stories, key terms, worked rupee examples, and interactive calculators.
- **1,095 Practice MCQs**: 3 instant-feedback quiz questions on every lesson with explanations and retry support.
- **Creator Studio (Part 2)**: Ready-to-edit **143 Reel/Short scripts** and **222 5-slide carousels** with word count / speaking-time estimates, captions, keywords, hashtags, relatable hooks, one-click copy, and `.txt` downloads.
- **Revision & My Notes**: Bookmark lessons, review mistakes, filter with live counts, search across topics/terms/day numbers, and export all personal notes as a single `.txt` file.
- **Light & Dark Mode**: Automatic system detection with a one-click toggle.
- **Shareable Lesson Links & Shortcuts**: Direct links like `#day-01` or `#day-01/content`, plus `/` to search, `←`/`→` or `J`/`K` for previous/next day, and `Esc` to close drawers/modals.

## Project Structure

```text
.
├── .nojekyll               # Serves static assets directly on GitHub Pages
├── index.html              # Semantic app shell with strict CSP & Open Graph tags
├── manifest.webmanifest    # PWA manifest for mobile "Add to Home Screen"
├── sw.js                   # Offline Service Worker (same-origin only)
├── firestore.rules         # Strict per-user Cloud Firestore security rules
├── FIREBASE_SETUP.md       # 5-minute guide to connect Google Sign-In & Firestore
├── css/styles.css          # Light/dark design system & bilingual layouts
├── js/
│   ├── app.js              # Hash routing, views, language modes, sync wiring
│   ├── cloud.js            # Firebase Auth (Google) & Firestore live sync
│   ├── dom.js              # Safe DOM builder & SVG icon factory (zero innerHTML)
│   ├── firebase-config.js  # Public Firebase Web App config placeholders
│   ├── i18n.js             # Tenglish & English UI strings & module descriptions
│   ├── math.js             # Bilingual financial calculator engine
│   └── storage.js          # Local persistence, streaks, & strict backup validator
├── data/
│   ├── course.json         # All 365 Tenglish lessons, plan, topics, & 35 sources
│   └── course-en.json      # Complete English translations for all 365 lessons
└── assets/                 # Optimized WebP art, DM Sans fonts (OFL), & PWA icons
```

## Local Preview

```bash
python -m http.server 8000 --bind 127.0.0.1
```

Then visit `http://127.0.0.1:8000`.

## Disclaimer

This website is purely for educational practice and is **not investment advice**. Consult a SEBI-registered investment advisor before making financial decisions.

## Font License

Bundled **DM Sans** fonts are licensed under the SIL Open Font License 1.1 (`assets/fonts/OFL.txt`).
