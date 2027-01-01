# Market Mitra · 365 Days of Indian Stock Market (Tenglish)

A friendly, fast, offline-ready website to learn Indian stock market basics in **Tenglish** — 5 minutes a day for 365 days! Built for curious beginners and content creators by **@tharuncreations.ai**.

## What's Inside

- **365-Day Structured Path**: 12 monthly modules × 30 days + a 5-day final virtual paper portfolio project.
- **Friendly Daily Lessons (Part 1)**: Simple Tenglish explanations, relatable chai-shop style stories, key terms, worked rupee examples, and interactive **"Numbers maarchi chudu"** calculators.
- **1,095 Practice MCQs**: 3 instant-feedback quiz questions on every lesson with explanations and retry support.
- **Creator Studio (Part 2)**: Ready-to-edit **143 Reel/Short scripts** and **222 5-slide carousels** with word count / speaking-time estimates, captions, keywords, hashtags, relatable hooks, one-click copy, and `.txt` downloads.
- **Revision & My Notes**: Bookmark lessons, review mistakes, filter with live counts, search across topics/terms/day numbers, and export all personal notes as a single `.txt` file.
- **Private & Offline-Ready**: All progress, notes, streaks, and creator drafts stay privately in your browser (`localStorage`), with JSON backup/restore compatible with both v1 (30-day) and v2 (365-day) `Market-Mitra-365-Offline.html` backups.
- **Light & Dark Mode**: Automatic system detection with a one-click toggle.
- **Shareable Lesson Links**: Direct links like `#day-01` or `#day-01/content` for easy sharing on Instagram, YouTube, or WhatsApp.
- **Keyboard Shortcuts**: `/` to search, `←`/`→` or `J`/`K` for previous/next day, `Esc` to close drawers/modals.

## Project Structure

```text
.
├── .nojekyll               # Serves static assets directly on GitHub Pages
├── index.html              # Semantic app shell with strict CSP & Open Graph tags
├── manifest.webmanifest    # PWA manifest for mobile "Add to Home Screen"
├── sw.js                   # Lightweight offline Service Worker (same-origin)
├── css/styles.css          # Light/dark design system & responsive layouts
├── js/
│   ├── app.js              # Hash routing, views, shortcuts, and UI logic
│   ├── dom.js              # Safe DOM builder & SVG icon factory (zero innerHTML)
│   ├── math.js             # Financial formula engine for practice calculators
│   └── storage.js          # Local persistence, streaks, & strict backup validator
├── data/course.json        # All 365 lessons, plan, topics, & 35 trusted sources
└── assets/                 # Optimized WebP art, DM Sans fonts (OFL), & PWA icons
```

## Local Preview

Because the app loads `data/course.json` via `fetch`, open it through a local HTTP server instead of double-clicking `index.html`:

```bash
python -m http.server 8000 --bind 127.0.0.1
```

Then visit `http://127.0.0.1:8000`.

## Publish on GitHub Pages

1. Push this repository to GitHub (branch `main`).
2. Go to **Settings → Pages**.
3. Under **Build and deployment**, select **Deploy from a branch**, pick **`main`** and folder **`/ (root)`**, then click **Save**.
4. Your site will be live at `https://<your-username>.github.io/<repo-name>/` in a minute or two!

## Disclaimer

This website is purely for educational practice and is **not investment advice**. Consult a SEBI-registered investment advisor before making financial decisions.

## Font License

Bundled **DM Sans** fonts are licensed under the SIL Open Font License 1.1 (`assets/fonts/OFL.txt`).
