import {
  h,
  qs,
  qsa,
  icon,
  flameIcon,
  googleLogoIcon,
  progressRing,
  richText,
  safeExternalUrl,
  hydrateIcons,
  actionBtn,
  twoDigit,
} from './dom.js';
import { getMeasureLabels, solve } from './math.js';
import { getUI, PLAN_DESC_EN } from './i18n.js';
import {
  isConfigured as isCloudConfigured,
  initCloudAuth,
  signInWithGoogle,
  signOutGoogle,
  loadAndWatchUserDoc,
  saveUserDoc,
  mergeStates,
} from './cloud.js';
import {
  MAX_BACKUP_BYTES,
  DRAFT_FIELDS,
  indiaDate,
  freshState,
  validateBackup,
  loadState,
  saveState,
  loadTheme,
  saveTheme,
  loadLang,
  saveLang,
  computeStreaks,
} from './storage.js';

const MILESTONES = new Set([1, 7, 14, 30, 50, 75, 100, 150, 180, 200, 250, 300, 365]);
const SHORT_TOKENS = new Set(['sip', 'pe', 'nse', 'bse', 'etf', 'ipo', 'eps', 'nav', 'fno', 'dp']);
const CONTENT_LABELS_TE = ['Caption', 'Keywords', 'Hashtags', 'Relatable phrases'];
const CONTENT_LABELS_EN = ['Caption', 'Keywords', 'Hashtags', 'Relatable hooks'];
const LESSON_ICONS = [
  'trending', 'bank', 'shield', 'wallet', 'chart', 'layers', 'trending', 'list', 'chart', 'clock',
  'pie', 'rupee', 'book', 'wallet', 'math', 'clock', 'rupee', 'layers', 'trending', 'chart',
  'wallet', 'clock', 'layers', 'trending', 'math', 'pie', 'chart', 'list', 'shield', 'book',
];

let course = [];
let courseEn = null;
let courseEnPromise = null;
let plan = [];
let topics = [];
let sources = Object.create(null);
let total = 365;

let state = null;
let guestCache = null;
let returning = false;
let view = 'plan';
let scope = 'all';
let noticeTimer = null;
let restoreData = null;
let theme = 'light';
let lang = 'te';
let dialogLessonId = 1;

// Cloud Auth & Sync state
let currentUser = null;
let cloudMeta = { configured: false, error: false };
let syncStatus = 'guest'; // 'guest' | 'syncing' | 'synced' | 'offline'
let cloudSaveTimer = null;
let authBusy = false;

const main = qs('#main');
const dlg = qs('#dialog');
const list = qs('#list');
const query = qs('#query');
const topicSelect = qs('#topic');
const monthSelect = qs('#month');
const storageWarning = qs('#storageWarning');
const readProgress = qs('#readProgress');

const ui = () => getUI(lang);
const dayState = (id = state.current) => state.days[id - 1];
const getBaseLesson = (id = state.current) => course[id - 1];
const getEnLesson = (id = state.current) => (courseEn ? courseEn[String(id)] || null : null);
const isReel = (l) => l.format === 'R';
const blockLabels = (l) =>
  isReel(l)
    ? ['0–5s · Hook', '5–18s · Setup', '18–31s · Example', '31–45s · Takeaway', '45–55s · CTA']
    : Array.from({ length: 5 }, (_, i) => 'Slide ' + (i + 1));

function getLessonText(id = state.current) {
  const base = getBaseLesson(id);
  const en = lang === 'en' ? getEnLesson(id) : null;
  if (!en) return base;
  return Object.assign({}, base, {
    desc: en.desc,
    question: en.question,
    intro: en.intro,
    story: en.story,
    terms: en.terms,
    math: en.math,
    quiz: base.quiz.map((q, i) => ({
      question: en.quiz[i].question,
      correct: q.correct,
      options: en.quiz[i].options,
      why: en.quiz[i].why,
    })),
    post: en.post,
    caption: en.caption,
    keywords: en.keywords,
    phrases: en.phrases,
    practice: base.practice
      ? Object.assign({}, base.practice, {
          prompt: en.prompt || base.practice.prompt,
          project: en.project || base.practice.project,
        })
      : null,
  });
}

function getCompanionEn(id = state.current) {
  return lang === 'both' ? getEnLesson(id) : null;
}

function companionBox(text) {
  if (!text) return null;
  return h(
    'div',
    { class: 'companion' },
    h('span', { class: 'companionTag' }, ui().englishCompanion),
    richText(text)
  );
}

function mistakesCount(id) {
  const l = getBaseLesson(id);
  return dayState(id).answers.filter((a, n) => a !== -1 && a !== l.quiz[n].correct).length;
}

function scoreCount(id) {
  const l = getBaseLesson(id);
  return dayState(id).answers.filter((a, n) => a === l.quiz[n].correct).length;
}

function completeCount() {
  return state.days.filter((d) => d.done).length;
}

function toast(msg) {
  const t = qs('#toast');
  t.textContent = String(msg);
  t.classList.add('pop');
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => t.classList.remove('pop'), 2800);
}

/* Persistence (Guest localStorage OR signed-in Cloud Firestore) */
async function flushCloudSave() {
  if (!currentUser) return;
  syncStatus = 'syncing';
  updateAuthButton();
  try {
    await saveUserDoc(currentUser.uid, state, lang, theme);
    syncStatus = 'synced';
  } catch {
    syncStatus = 'offline';
  }
  updateAuthButton();
}

function scheduleCloudSave(immediate = false) {
  if (!currentUser) return;
  clearTimeout(cloudSaveTimer);
  if (immediate) {
    flushCloudSave();
  } else {
    syncStatus = 'syncing';
    updateAuthButton();
    cloudSaveTimer = setTimeout(() => flushCloudSave(), 250);
  }
}

function persist(immediate = false) {
  if (currentUser) {
    scheduleCloudSave(immediate);
    storageWarning.hidden = true;
    return true;
  }
  const ok = saveState(state);
  guestCache = state;
  storageWarning.hidden = ok;
  return ok;
}

/* Lazy English Pack Loader */
async function ensureEnglishPack() {
  if (courseEn) return true;
  if (!courseEnPromise) {
    courseEnPromise = (async () => {
      try {
        const res = await fetch('./data/course-en.json');
        if (!res.ok) throw new Error('fetch failed');
        const payload = await res.json();
        if (!payload || !payload.lessons) throw new Error('invalid payload');
        courseEn = payload.lessons;
        return true;
      } catch {
        courseEnPromise = null;
        return false;
      }
    })();
  }
  return courseEnPromise;
}

async function setLanguage(next) {
  if (next !== 'te' && next !== 'en' && next !== 'both') return;
  if ((next === 'en' || next === 'both') && !courseEn) {
    toast('Loading English lessons...');
    const ok = await ensureEnglishPack();
    if (!ok) {
      toast('Could not load English pack. Check connection.');
      return;
    }
  }
  lang = next;
  saveLang(lang);
  updateStaticChrome();
  renderView(false, true);
  if (currentUser) scheduleCloudSave(false);
  toast(lang === 'en' ? 'Language: English' : lang === 'both' ? 'Language: Tenglish + English' : 'Language: Tenglish');
}

/* Theme */
function applyTheme(next) {
  theme = next === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', theme);
  const meta = qs('#themeColorMeta');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#171628' : '#6746e8');
  const btn = qs('#themeToggle');
  if (btn) {
    btn.replaceChildren(icon(theme === 'dark' ? 'sun' : 'moon', 18));
    btn.setAttribute('aria-label', theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
    btn.setAttribute('title', theme === 'dark' ? 'Light mode' : 'Dark mode');
  }
}

/* Static Bilingual Chrome */
function updateStaticChrome() {
  const t = ui();
  qsa('.langSwitch button').forEach((b) => {
    const active = b.dataset.lang === lang;
    b.classList.toggle('active', active);
    b.setAttribute('aria-pressed', String(active));
  });
  const navMap = { plan: t.navPlan, learn: t.navLearn, revision: t.navRevision, notes: t.navNotes };
  qsa('.top nav button').forEach((b) => {
    const sp = b.querySelector('span');
    if (sp && navMap[b.dataset.act]) sp.textContent = navMap[b.dataset.act];
  });
  const sideH2 = qs('.sideTop h2');
  if (sideH2) sideH2.textContent = t.seriesTitle;
  const resetSide = qs('#clearFiltersSide');
  if (resetSide) resetSide.textContent = t.reset;
  query.placeholder = t.searchPlaceholder;
  if (monthSelect.options[0]) monthSelect.options[0].textContent = t.allMonths;
  if (topicSelect.options[0]) topicSelect.options[0].textContent = t.allTopics;
  const disclaimerEl = qs('.disclaimer');
  if (disclaimerEl) disclaimerEl.textContent = t.disclaimer;
  updateAuthButton();
}

/* Auth Button & Account Modal */
function makeAvatar(user, large = false) {
  const cls = large ? 'authAvatar lg' : 'authAvatar';
  if (user.photoURL) {
    return h('img', { class: cls, src: user.photoURL, alt: '', referrerpolicy: 'no-referrer' });
  }
  const initial = (user.displayName || 'U').trim().charAt(0).toUpperCase() || 'U';
  return h('span', { class: cls, 'aria-hidden': 'true' }, initial);
}

function updateAuthButton() {
  const btn = qs('#authBtn');
  if (!btn) return;
  if (!currentUser) {
    btn.classList.remove('signedIn');
    btn.setAttribute('aria-label', 'Sign in with Gmail');
    btn.setAttribute('title', 'Sign in with Gmail to sync progress across devices');
    btn.replaceChildren(icon('user', 17), h('span', { class: 'authLabel' }, ui().signInBtn));
    return;
  }
  btn.classList.add('signedIn');
  const firstName = currentUser.displayName.split(/\s+/)[0].slice(0, 12);
  btn.setAttribute('aria-label', `Account: ${currentUser.maskedEmail}`);
  btn.setAttribute('title', `${currentUser.maskedEmail} · ${syncStatus}`);
  btn.replaceChildren(
    makeAvatar(currentUser, false),
    h('span', { class: 'authLabel' }, firstName),
    h('span', { class: 'syncDot ' + (syncStatus === 'syncing' ? 'syncing' : syncStatus === 'offline' ? 'offline' : ''), 'aria-hidden': 'true' })
  );
}

function syncBadgeNode() {
  const t = ui();
  if (!currentUser) return h('span', { class: 'syncBadge guest' }, icon('info', 13), t.guestLabel);
  if (syncStatus === 'syncing') return h('span', { class: 'syncBadge syncing' }, icon('cloud', 13), t.syncingLabel);
  if (syncStatus === 'offline') return h('span', { class: 'syncBadge offline' }, icon('cloud', 13), t.offlineLabel);
  return h('span', { class: 'syncBadge' }, icon('cloud', 13), t.syncedLabel);
}

function openAccountModal() {
  const t = ui();
  if (currentUser) {
    openModal(t.accountTitle, [
      h(
        'div',
        { class: 'accountCard' },
        makeAvatar(currentUser, true),
        h(
          'div',
          null,
          h('h3', null, currentUser.displayName),
          h('p', null, currentUser.maskedEmail),
          syncBadgeNode()
        )
      ),
      h('p', null, 'Your completed days (including Day 1), quiz answers, bookmarks, notes, and language preference are synced privately to your Google account.'),
      h(
        'div',
        { class: 'row backups' },
        actionBtn('syncNow', 'Sync now', { ico: 'cloud', cls: 'secondary' }),
        actionBtn('backup', 'Download backup', { ico: 'download', cls: 'secondary' })
      ),
      h(
        'div',
        { class: 'dividerTop spread' },
        h('small', null, 'Signed in on this browser'),
        actionBtn('signOut', t.signOut, { ico: 'logout', cls: 'link danger', size: 16 })
      ),
    ]);
    return;
  }

  const configured = isCloudConfigured();
  openModal(t.accountTitle, [
    h(
      'div',
      { class: 'accountCard' },
      h('span', { class: 'authAvatar lg', 'aria-hidden': 'true' }, icon('user', 24)),
      h('div', null, h('h3', null, 'Sync across devices'), syncBadgeNode())
    ),
    h('p', null, t.signInPitch),
    configured
      ? h(
          'button',
          { type: 'button', class: 'googleBtn', dataset: { act: 'signInGoogle' }, disabled: authBusy },
          googleLogoIcon(19),
          h('span', null, authBusy ? 'Opening Google...' : t.signInGoogle)
        )
      : h(
          'div',
          { class: 'setupNote' },
          h('strong', null, t.firebasePendingTitle),
          h('span', null, t.firebasePendingBody),
          h('div', null, h('a', { href: './FIREBASE_SETUP.md', target: '_blank', rel: 'noopener noreferrer' }, 'Open FIREBASE_SETUP.md'))
        ),
    h(
      'div',
      { class: 'dialogFoot' },
      actionBtn('close', 'Continue as Guest', { cls: 'secondary' })
    ),
  ]);
}

async function handleGoogleSignIn() {
  if (authBusy) return;
  authBusy = true;
  openAccountModal();
  try {
    await signInWithGoogle();
    if (dlg.open) dlg.close();
  } catch (err) {
    const code = err && err.code ? String(err.code) : '';
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      toast('Sign-in cancelled.');
    } else if (code === 'auth/unauthorized-domain') {
      toast('Add this domain in Firebase Auth -> Authorized domains.');
    } else {
      toast('Google sign-in failed. Please try again.');
    }
  } finally {
    authBusy = false;
    if (!currentUser && dlg.open && qs('.googleBtn', dlg)) {
      openAccountModal();
    }
  }
}

async function handleGoogleSignOut() {
  clearTimeout(cloudSaveTimer);
  try {
    await signOutGoogle();
  } catch {
    // ignore sign-out error and still reset local UI safely
  }
  currentUser = null;
  syncStatus = 'guest';
  state = guestCache ? validateBackup(guestCache, total) : loadState(total).state;
  updateAuthButton();
  if (dlg.open) dlg.close();
  renderView(false, true);
  toast('Signed out · Guest mode');
}

function setupCloudSync() {
  initCloudAuth(async (user, meta) => {
    cloudMeta = meta;
    if (!user) {
      if (currentUser) {
        currentUser = null;
        syncStatus = 'guest';
        state = guestCache ? validateBackup(guestCache, total) : loadState(total).state;
        renderView(false, true);
      }
      updateAuthButton();
      return;
    }

    currentUser = user;
    syncStatus = 'syncing';
    updateAuthButton();

    try {
      const remote = await loadAndWatchUserDoc(user.uid, total, {
        onRemoteUpdate: (incoming) => {
          state = incoming;
          if (incoming.lang && incoming.lang !== lang) {
            lang = incoming.lang;
            saveLang(lang);
            if ((lang === 'en' || lang === 'both') && !courseEn) {
              ensureEnglishPack().then(() => {
                updateStaticChrome();
                renderView(false, true);
              });
            }
          }
          if (incoming.theme && incoming.theme !== theme) {
            applyTheme(incoming.theme);
            saveTheme(theme);
          }
          syncStatus = 'synced';
          updateStaticChrome();
          renderView(false, true);
        },
        onError: () => {
          syncStatus = 'offline';
          updateAuthButton();
        },
      });

      const localBase = guestCache || loadState(total).state;
      if (remote) {
        const merged = mergeStates(localBase, remote, total);
        state = merged;
        if (remote.lang && (remote.lang === 'te' || remote.lang === 'en' || remote.lang === 'both')) {
          lang = remote.lang;
          saveLang(lang);
          if ((lang === 'en' || lang === 'both') && !courseEn) await ensureEnglishPack();
        }
        if (remote.theme === 'dark' || remote.theme === 'light') {
          applyTheme(remote.theme);
          saveTheme(theme);
        }
        // Only write back if Guest had anything missing from cloud.
        if (JSON.stringify(merged.days) !== JSON.stringify(remote.days)) {
          await saveUserDoc(user.uid, state, lang, theme);
        }
      } else {
        state = localBase;
        await saveUserDoc(user.uid, state, lang, theme);
      }
      syncStatus = 'synced';
      updateStaticChrome();
      renderView(false, true);
      toast('Signed in · Progress synced!');
    } catch {
      syncStatus = 'offline';
      updateAuthButton();
      toast('Signed in, but cloud sync is offline right now.');
    }
  });
}

/* Hash Routing */
function buildHash() {
  if (view === 'learn') {
    return '#day-' + twoDigit(state.current) + (state.part === 2 ? '/content' : '');
  }
  return '#' + view;
}

function syncHash(replace = false) {
  const target = buildHash();
  if (location.hash === target) return;
  try {
    if (replace) history.replaceState(null, '', target);
    else history.pushState(null, '', target);
  } catch {
    // ignore restricted history environments
  }
}

function parseHash() {
  const raw = location.hash.replace(/^#/, '').trim().toLowerCase();
  if (!raw || raw === 'plan') return { view: 'plan' };
  if (raw === 'revision') return { view: 'revision' };
  if (raw === 'notes') return { view: 'notes' };
  const m = raw.match(/^day-0*(\d{1,3})(\/content)?$/);
  if (m) {
    const id = Number(m[1]);
    if (id >= 1 && id <= total) {
      return { view: 'learn', id, part: m[2] ? 2 : 1 };
    }
  }
  return null;
}

/* Search & Filtering */
function normalizeText(s) {
  return String(s)
    .toLowerCase()
    .replace(/nifty\s*50/g, 'nifty50')
    .replace(/p\s*\/\s*e\b/g, 'pe')
    .replace(/f\s*&\s*o\b/g, 'fno')
    .replace(/[.]/g, '')
    .replace(/[&/:–\-+_]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function matchesQuery(haystack, rawQuery) {
  const a = normalizeText(haystack);
  const q = normalizeText(rawQuery);
  if (!q) return true;
  if (SHORT_TOKENS.has(q)) return a.split(/[^a-z0-9]+/).includes(q);
  return a.includes(q);
}

function filteredLessons() {
  const q = query.value.trim();
  if (!q && !topicSelect.value && !monthSelect.value) return course;
  return course
    .filter((l) => {
      if (monthSelect.value && Number(monthSelect.value) !== l.month + 1) return false;
      if (topicSelect.value && topicSelect.value !== l.topic) return false;
      if (!q) return true;
      const dayMatch = q.match(/^(?:day\s*)?0*(\d{1,3})$/i);
      if (dayMatch) return l.id === Number(dayMatch[1]);
      const d = dayState(l.id);
      const en = getEnLesson(l.id);
      const blob = [
        l.title,
        l.desc,
        l.question,
        l.topic,
        l.unit,
        l.intro,
        ...l.story,
        ...l.terms.flat(),
        ...l.math,
        ...l.post,
        en ? en.desc + ' ' + en.intro + ' ' + en.story.join(' ') : '',
        ...(d.draft ? d.draft.post : []),
        d.draft ? d.draft.caption : '',
        d.draft ? d.draft.keywords : '',
        l.keywords,
        isReel(l) ? 'Reel' : 'Carousel',
        d.note,
      ].join(' ');
      return matchesQuery(blob, q);
    })
    .sort((a, b) => (q ? Number(matchesQuery(b.title, q)) - Number(matchesQuery(a.title, q)) : 0));
}

function resetFilters() {
  query.value = '';
  topicSelect.value = '';
  monthSelect.value = '';
  updateFilterResetButton();
}

function updateFilterResetButton() {
  const btn = qs('#clearFiltersSide');
  if (btn) btn.hidden = !(query.value.trim() || topicSelect.value || monthSelect.value);
}

/* Progress & Sidebar */
function updateProgressUI() {
  const t = ui();
  const done = completeCount();
  const pctNum = done === 0 ? 0 : done === total ? 100 : Math.min(99.9, Math.round((done / total) * 1000) / 10);
  qs('#progressBar').value = pctNum;
  qs('#percent').textContent = pctNum + '%';
  qs('#count').textContent = t.completedOf(done, total);

  const streaks = computeStreaks(state.days);
  const streakEl = qs('#streak');
  streakEl.classList.toggle('active', streaks.current > 0);
  streakEl.replaceChildren(
    flameIcon(18),
    h('span', { class: 'streakNum' }, String(streaks.current)),
    h('span', { class: 'streakText' }, ' ' + (streaks.current === 1 ? t.dayLabel : t.daysLabel))
  );
  streakEl.setAttribute('title', `Current streak: ${streaks.current} · Best: ${streaks.best}`);

  const ringEl = qs('#profileRing');
  const ringPct = Math.round((done / total) * 100);
  ringEl.replaceChildren(
    progressRing(ringPct, 42, 3.2),
    h('span', { class: 'ringCenter' }, ringPct + '%')
  );

  qs('#mobileSeries').replaceChildren(
    icon('list', 19),
    h('span', null, t.seriesTitle),
    h('span', { class: 'mobileCount' }, t.doneShort(done, total)),
    icon('down', 17)
  );
}

function drawList(reveal = false) {
  const t = ui();
  const prevScroll = list.scrollTop;
  const items = filteredLessons();
  updateFilterResetButton();

  if (!items.length) {
    list.replaceChildren(
      h('div', { class: 'empty' }, icon('search', 28), h('p', null, t.noLessons), actionBtn('clear', t.clearFilters, { cls: 'link' }))
    );
    return;
  }

  const frag = document.createDocumentFragment();
  for (const l of items) {
    const d = dayState(l.id);
    const active = l.id === state.current && view === 'learn';
    frag.appendChild(
      h(
        'div',
        { class: `lessonRow${active ? ' selected' : ''}${d.done ? ' finished' : ''}` },
        h(
          'button',
          {
            type: 'button',
            class: 'openLesson',
            dataset: { act: 'open', id: l.id },
            'aria-current': active ? 'step' : false,
          },
          h('span', { class: 'mini' }, icon(LESSON_ICONS[l.id - 1] || plan[l.month].icon, 18)),
          h(
            'span',
            null,
            h('small', null, `Day ${twoDigit(l.id)}`, d.star ? icon('bookmark', 12, true) : null),
            h('strong', null, l.title)
          )
        ),
        h(
          'label',
          { class: 'tick', title: d.done ? 'Mark incomplete' : 'Mark complete' },
          h('input', {
            type: 'checkbox',
            'aria-label': `Complete day ${l.id}`,
            value: l.id,
            checked: Boolean(d.done),
          }),
          h('span', null, icon('check', 13))
        )
      )
    );
  }
  list.replaceChildren(frag);
  list.scrollTop = prevScroll;

  if (reveal) {
    const el = list.querySelector('.selected');
    if (el && (el.offsetTop < list.scrollTop || el.offsetTop + el.offsetHeight > list.scrollTop + list.clientHeight)) {
      list.scrollTop = Math.max(0, el.offsetTop - 12);
    }
  }
}

/* Mobile Sidebar Drawer */
function hideSide() {
  document.body.classList.remove('browsing');
  qs('.shade').hidden = true;
  qs('#mobileSeries').setAttribute('aria-expanded', 'false');
  const side = qs('#side');
  if (side.getAttribute('role') === 'dialog') {
    side.removeAttribute('role');
    side.removeAttribute('aria-modal');
    qs('.top').inert = false;
    main.inert = false;
    qs('#mobileSeries').inert = false;
    qs('#mobileSeries').focus();
  }
}

function showSide() {
  document.body.classList.add('browsing');
  qs('.shade').hidden = false;
  qs('#mobileSeries').setAttribute('aria-expanded', 'true');
  const side = qs('#side');
  side.setAttribute('role', 'dialog');
  side.setAttribute('aria-modal', 'true');
  qs('.top').inert = true;
  main.inert = true;
  qs('#mobileSeries').inert = true;
  drawList(true);
  qs('#closeSide').focus();
}

function updateReadProgress() {
  if (view !== 'learn') {
    readProgress.value = 0;
    return;
  }
  const scrollable = document.documentElement.scrollHeight - window.innerHeight;
  readProgress.value = scrollable <= 0 ? 0 : Number(Math.max(0, Math.min(100, (window.scrollY / scrollable) * 100)).toFixed(1));
}

/* Content Helpers */
function originalContent(l) {
  return {
    post: [...l.post],
    caption: l.caption,
    keywords: l.keywords,
    hashtags: l.hashtags,
    phrases: l.phrases.join('\n'),
  };
}

function getContent(id = state.current) {
  return dayState(id).draft || originalContent(getLessonText(id));
}

function contentLabels() {
  return lang === 'te' ? CONTENT_LABELS_TE : CONTENT_LABELS_EN;
}

function formatAsText(field = 'all', id = state.current) {
  const l = getLessonText(id);
  const c = getContent(id);
  const labels = blockLabels(l);
  const postText = c.post.map((s, i) => `${labels[i]}\n${s}`).join('\n\n');
  if (field === 'post') return postText;
  if (/^p[0-4]$/.test(field)) return c.post[Number(field[1])];
  if (field === 'all') {
    const details = DRAFT_FIELDS.slice(1)
      .map((k, i) => `${contentLabels()[i]}\n${c[k]}`)
      .join('\n\n');
    return `Day ${twoDigit(id)} • ${l.title}\n${isReel(l) ? 'Reel / Short • 55s' : '5-slide carousel'}\n\n${postText}\n\n${details}`;
  }
  return c[field] || '';
}

function estimateWordStats(postLines) {
  const words = postLines.join(' ').trim().split(/\s+/).filter(Boolean).length;
  return { words, secs: Math.max(15, Math.round(words / 2.4)) };
}

/* Completion Toggle */
function completionBtn() {
  const t = ui();
  const isDone = Boolean(dayState().done);
  return actionBtn('done', isDone ? t.completed : t.markComplete, {
    ico: 'checked',
    cls: 'primary' + (isDone ? ' done' : ''),
    extra: { 'aria-pressed': String(isDone) },
  });
}

function toggleDone(id) {
  const d = dayState(id);
  d.done = d.done ? '' : indiaDate();
  persist(true); // immediate sync to cloud when signed in!
  updateProgressUI();
  drawList();
  if (view === 'learn' && id === state.current) updateHeroActions();
  if (view === 'plan') renderYearPlan();
  else if (view !== 'learn') drawCollection();

  const done = completeCount();
  if (!d.done) {
    toast(`Day ${twoDigit(id)} marked incomplete`);
  } else if (done === total) {
    toast('Congrats! 365 days complete! True Market Mitra!');
  } else if (MILESTONES.has(done)) {
    toast(`Milestone unlocked! ${done} days complete!`);
  } else if (currentUser) {
    toast(`Day ${twoDigit(id)} completed & saved to Gmail sync!`);
  } else {
    toast(`Day ${twoDigit(id)} complete! ${done}/${total} done.`);
  }
}

/* Shared Components */
function sectionHeading(ico, title) {
  return h('h2', { class: 'title' }, h('span', null, icon(ico, 21)), h('span', null, title));
}

function updateHeroActions() {
  const t = ui();
  const target = qs('#heroActions');
  if (!target) return;
  const d = dayState();
  target.replaceChildren(
    completionBtn(),
    actionBtn('note', d.note ? t.editNote : t.addNote, { ico: 'write', cls: 'light' }),
    h(
      'button',
      {
        type: 'button',
        class: 'light square' + (d.star ? ' starred' : ''),
        dataset: { act: 'star' },
        title: d.star ? 'Remove from revision' : 'Save for revision',
        'aria-label': d.star ? 'Remove from revision' : 'Save for revision',
        'aria-pressed': String(d.star),
      },
      icon('bookmark', 19, d.star)
    ),
    h(
      'button',
      {
        type: 'button',
        class: 'light square',
        dataset: { act: 'shareLesson' },
        title: 'Share lesson link',
        'aria-label': 'Share lesson link',
      },
      icon('share', 18)
    )
  );
  const endEl = qs('#endAction');
  if (endEl) endEl.replaceChildren(completionBtn());
}

function buildLessonHero() {
  const l = getLessonText();
  const enComp = getCompanionEn(l.id);
  return h(
    'section',
    { class: 'hero fadeIn' },
    h(
      'div',
      { class: 'heroCopy' },
      h(
        'div',
        { class: 'meta' },
        h('b', null, 'Day ' + twoDigit(l.id)),
        h('span', null, l.topic),
        h('em', { 'aria-hidden': 'true' }),
        h('span', { class: 'timeMeta' }, icon('clock', 15), ' 5 min'),
        h('span', { class: 'pill ' + (isReel(l) ? 'formatR' : 'formatC') }, isReel(l) ? 'Reel' : 'Carousel')
      ),
      h('h1', { class: l.title.length > 22 ? 'long' : '' }, l.title),
      h('p', null, l.desc),
      enComp ? companionBox(enComp.desc) : null,
      h('div', { id: 'heroActions', class: 'row heroActions' })
    ),
    h('img', {
      class: 'market',
      src: './assets/hero-market.webp',
      alt: 'Mumbai stock exchange tower, growth chart and rupee coins',
      width: 960,
      height: 716,
      fetchpriority: 'high',
    })
  );
}

/* Part 1: Learning View */
function buildPracticeBlock(l) {
  const t = ui();
  const { a, b, op, project } = l.practice;
  const entry = getMeasureLabels(op, lang === 'en' ? 'en' : 'te');
  if (!entry) return null;
  const [nameA, nameB] = entry;
  const initialSol = solve(op, a, b);
  const enComp = getCompanionEn(l.id);

  return h(
    'section',
    { class: 'try' },
    h('div', { class: 'spread' }, h('h3', null, t.tryTitle), actionBtn('resetCalc', t.reset, { ico: 'redo', cls: 'link', size: 16 })),
    h(
      'div',
      { class: 'inputs' },
      h(
        'label',
        null,
        nameA,
        h('input', { id: 'valA', type: 'number', step: 'any', min: 0, max: 100000000000, inputmode: 'decimal', value: a, required: true })
      ),
      h(
        'label',
        null,
        nameB,
        h('input', { id: 'valB', type: 'number', step: 'any', min: 0, max: 100000000000, inputmode: 'decimal', value: b, required: true })
      )
    ),
    h('output', { id: 'sum', 'aria-live': 'polite' }, initialSol ? initialSol.formula : '—'),
    h(
      'div',
      { class: 'takeNote' },
      h('b', null, `${t.practicePrefix}${l.unit}`),
      h('p', null, project),
      enComp && enComp.project ? companionBox(enComp.project) : null,
      actionBtn('note', t.myNote, { ico: 'write', cls: 'link', size: 16 })
    )
  );
}

function refreshCalculator() {
  const t = ui();
  const inputA = qs('#valA');
  const inputB = qs('#valB');
  const out = qs('#sum');
  if (!inputA || !inputB || !out) return;
  const { op } = getBaseLesson().practice;
  const a = inputA.valueAsNumber;
  const b = inputB.valueAsNumber;

  if (!inputA.validity.valid || !inputB.validity.valid || !Number.isFinite(a) || !Number.isFinite(b)) {
    out.textContent = t.calcInvalid;
    return;
  }
  if (('gd'.includes(op) && a === 0) || ('r/nx'.includes(op) && b === 0)) {
    out.textContent = t.calcZero;
    return;
  }
  if (op === 'l' && b > 100) {
    out.textContent = t.calcDecreaseRange;
    return;
  }
  if (op === 'd' && b > a) {
    out.textContent = t.calcFallHint;
    return;
  }
  const sol = solve(op, a, b);
  out.textContent = sol && Number.isSafeInteger(Math.trunc(sol.value * 100)) ? sol.formula : t.calcSmaller;
}

function buildQuizContent() {
  const t = ui();
  const l = getLessonText();
  const enComp = getCompanionEn(l.id);
  const answers = dayState().answers;
  const answered = answers.filter((a) => a !== -1).length;
  const correct = scoreCount(l.id);
  const allRight = answered === 3 && correct === 3;

  const frag = document.createDocumentFragment();
  frag.appendChild(
    h(
      'div',
      { class: 'spread' },
      sectionHeading('quiz', t.quickQuiz),
      h(
        'span',
        { class: 'badge' + (allRight ? ' goodBadge' : '') },
        answered === 3 ? t.correctCount(correct) : t.answeredCount(answered)
      )
    )
  );

  if (allRight) {
    frag.appendChild(h('div', { class: 'quizCelebrate', role: 'status' }, icon('trophy', 19), t.quizPerfect));
  }

  l.quiz.forEach((q, qi) => {
    const ans = answers[qi];
    const ok = ans === q.correct;
    const enQ = enComp ? enComp.quiz[qi] : null;
    frag.appendChild(
      h(
        'div',
        { class: 'qa', role: 'group', 'aria-label': `Question ${qi + 1}` },
        h('h3', null, `${qi + 1}. ${q.question}`),
        enQ ? companionBox(enQ.question) : null,
        q.options.map((optText, j) => {
          const cls = ['option'];
          if (ans !== -1) {
            if (j === q.correct) cls.push('good');
            else if (j === ans) cls.push('bad');
          }
          const displayOpt = enQ ? `${optText} — ${enQ.options[j]}` : optText;
          return h(
            'button',
            {
              type: 'button',
              class: cls.join(' '),
              dataset: { act: 'answer', q: qi, n: j },
              'aria-pressed': String(ans === j),
              disabled: ans !== -1,
            },
            h('span', { class: 'optKey' }, 'ABC'[j]),
            h('span', null, displayOpt),
            ans !== -1 && j === q.correct ? icon('check', 17) : ans === j ? icon('x', 17) : null
          );
        }),
        ans !== -1
          ? h(
              'p',
              { class: 'feedback', role: 'status' },
              h('b', { class: ok ? 'yes' : 'no' }, ok ? t.correctPrefix : t.wrongPrefix('ABC'[q.correct])),
              q.why,
              enQ ? companionBox(enQ.why) : null
            )
          : null
      )
    );
  });

  if (answered > 0) {
    frag.appendChild(actionBtn('redo', t.retryQuiz, { ico: 'redo', cls: 'secondary' }));
  }
  return frag;
}

function buildLearningView() {
  const t = ui();
  const l = getLessonText();
  const enComp = getCompanionEn(l.id);
  const refChips = l.refs
    .map((refKey) => {
      const entry = Object.prototype.hasOwnProperty.call(sources, refKey) ? sources[refKey] : null;
      if (!entry) return null;
      const safeUrl = safeExternalUrl(entry[1]);
      if (!safeUrl) return null;
      return h('a', { class: 'refChip', href: safeUrl, target: '_blank', rel: 'noopener noreferrer' }, entry[0], icon('external', 13));
    })
    .filter(Boolean);

  return h(
    'article',
    { class: 'article fadeIn' },
    sectionHeading('bulb', l.question),
    enComp ? companionBox(enComp.question) : null,
    h('p', { class: 'explain' }, richText(l.intro)),
    enComp ? companionBox(enComp.intro) : null,
    h(
      'div',
      { class: 'story' },
      h(
        'div',
        null,
        h('h3', null, icon(l.id === 1 ? 'cup' : 'quote', 20), l.story[0]),
        h('p', null, richText(l.story[1])),
        enComp ? companionBox(enComp.story[1]) : null
      ),
      l.id === 1
        ? h('img', { src: './assets/chai-shop.webp', alt: 'Chai shop cart with biscuits and a steaming glass of cutting tea', width: 560, height: 413, loading: 'lazy' })
        : null
    ),
    h(
      'section',
      null,
      sectionHeading('terms', t.keyTerms),
      h(
        'dl',
        null,
        l.terms.map(([term, meaning], idx) =>
          h(
            'div',
            null,
            h('dt', null, term),
            h('dd', null, meaning, enComp && enComp.terms[idx] ? companionBox(enComp.terms[idx][1]) : null)
          )
        )
      )
    ),
    h(
      'section',
      null,
      sectionHeading('math', t.exampleTitle),
      h(
        'div',
        { class: 'example' },
        h('p', null, l.math[0]),
        h('strong', null, l.math[1]),
        h('p', null, l.math[2]),
        enComp ? companionBox(enComp.math[0] + ' ' + enComp.math[2]) : null
      )
    ),
    l.practice ? buildPracticeBlock(l) : null,
    h('section', { id: 'quiz' }, buildQuizContent()),
    h(
      'section',
      { class: 'references' },
      h('h3', null, t.learnMore),
      h('div', { class: 'refList' }, refChips),
      h('p', null, t.practiceDisclaimer)
    ),
    h('div', { class: 'spread end' }, h('span', { id: 'endAction' }, completionBtn()), actionBtn('part2', t.followerContent, { ico: 'clapper', cls: 'link' }))
  );
}

/* Part 2: Creator Studio */
function copyBtn(field, label = '', ariaName = field) {
  return actionBtn('copy', label, {
    ico: 'copy',
    size: 16,
    cls: label ? 'secondary' : 'plain',
    extra: { dataset: { field }, 'aria-label': `Copy ${ariaName}`, title: `Copy ${ariaName}` },
  });
}

function buildCreatorView() {
  const t = ui();
  const l = getLessonText();
  const c = getContent();
  const enComp = getCompanionEn(l.id);
  const reel = isReel(l);
  const labels = blockLabels(l);
  const stats = estimateWordStats(c.post);

  return h(
    'article',
    { class: 'article creator fadeIn' },
    h(
      'div',
      { class: 'spread creatorHead' },
      sectionHeading(reel ? 'video' : 'layers', reel ? t.reelTitle : t.carouselTitle),
      h(
        'div',
        { class: 'creatorMeta' },
        h('span', { class: 'badge' }, reel ? `~${stats.secs}s read` : `${stats.words} words`),
        reel ? h('span', { class: 'badge' }, '45–60 sec target') : h('span', { class: 'badge' }, '5 slides')
      )
    ),
    h(
      'div',
      { class: 'row creatorBtns' },
      actionBtn('edit', dayState().draft ? t.editDraft : t.editContent, { ico: 'write', cls: 'primary' }),
      copyBtn('post', reel ? t.copyScript : t.copySlides, reel ? 'script' : 'slides'),
      copyBtn('all', t.copyAll, 'all content'),
      actionBtn('download', t.downloadTxt, { ico: 'download', cls: 'secondary', size: 16 })
    ),
    dayState().draft
      ? h('div', { class: 'spread draft' }, h('span', null, t.showingDraft), actionBtn('original', t.compareOriginal, { cls: 'link' }))
      : null,
    h(
      'div',
      { class: 'script' },
      c.post.map((line, i) =>
        h(
          'div',
          { class: 'block' },
          h('div', { class: 'spread' }, h('h3', null, h('span', { class: 'blockNum' }, String(i + 1)), labels[i]), copyBtn('p' + i, '', labels[i])),
          h('p', null, line),
          !dayState().draft && enComp ? companionBox(enComp.post[i]) : null
        )
      )
    ),
    DRAFT_FIELDS.slice(1).map((key, i) =>
      h(
        'section',
        { class: 'postDetail' },
        h('div', { class: 'spread' }, h('h3', null, contentLabels()[i]), copyBtn(key, '', contentLabels()[i])),
        h('p', null, c[key]),
        !dayState().draft && key === 'caption' && enComp ? companionBox(enComp.caption) : null
      )
    ),
    h('div', { class: 'spread end' }, h('span', { id: 'endAction' }, completionBtn()), actionBtn('part1', t.backToLesson, { ico: 'book', cls: 'link' }))
  );
}

function renderPart() {
  qsa('.tabs button').forEach((btn, i) => {
    const active = state.part === i + 1;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
  const partEl = qs('#part');
  if (partEl) partEl.replaceChildren(state.part === 1 ? buildLearningView() : buildCreatorView());
  updateReadProgress();
}

/* Year Plan View */
function renderYearPlan() {
  const t = ui();
  const openMonths = qsa('details[open]', main).map((d) => Number(d.dataset.month));
  const from = dayState().done ? state.days.findIndex((d, i) => i >= state.current && !d.done) : state.current - 1;
  const firstGap = state.days.findIndex((d) => !d.done);
  const target = from >= 0 ? from + 1 : firstGap >= 0 ? firstGap + 1 : 1;
  const fresh = !returning && firstGap === 0 && state.current === 1;
  const planned = plan[getBaseLesson(target).month];

  const done = completeCount();
  const answered = state.days.reduce((n, d) => n + d.answers.filter((a) => a >= 0).length, 0);
  const correct = course.reduce((n, l) => n + scoreCount(l.id), 0);
  const accuracy = answered ? Math.round((correct / answered) * 100) + '%' : '—';
  const streaks = computeStreaks(state.days);
  const savedNotes = state.days.filter((d) => d.star || d.note).length;

  const statsStrip = h(
    'div',
    { class: 'quickStats fadeIn' },
    h('div', { class: 'statTile' }, h('small', null, t.statProgress), h('strong', null, `${done} / ${total}`), h('span', { class: 'statHint' }, done === 0 ? t.paceHint : `${Math.round((done / total) * 100)}% complete`)),
    h('div', { class: 'statTile' }, h('small', null, t.statQuiz), h('strong', null, accuracy), h('span', { class: 'statHint' }, answered ? `${correct}/${answered}` : t.mcqsReady((total * 3).toLocaleString('en-IN')))),
    h('div', { class: 'statTile' }, h('small', null, t.statStreak), h('strong', null, `${streaks.current} ${streaks.current === 1 ? t.dayLabel : t.daysLabel}`), h('span', { class: 'statHint' }, streaks.best > 0 ? t.bestStreak(streaks.best) : t.startToday)),
    h('div', { class: 'statTile' }, h('small', null, t.statCreator), h('strong', null, `${course.filter(isReel).length}R · ${course.filter((l) => !isReel(l)).length}C`), h('span', { class: 'statHint' }, savedNotes ? `${savedNotes} saved/noted` : t.reelsCarousels))
  );

  const monthCards = plan.map((m, i) => {
    const lessons = course.slice(m.start - 1, m.end);
    const n = lessons.length;
    const count = lessons.filter((l) => dayState(l.id).done).length;
    const isOpen = openMonths.length ? openMonths.includes(i) : planned === m;
    const desc = lang === 'te' ? m.desc : PLAN_DESC_EN[i] || m.desc;

    const chapters = [];
    for (let start = m.start; start <= m.end; start += 5) {
      const group = course.slice(start - 1, start + 4);
      chapters.push(
        h(
          'div',
          { class: 'chapter' },
          h('b', null, group[0].unit),
          h(
            'div',
            { class: 'tiles' },
            group.map((l) => {
              const d = dayState(l.id);
              const classes = ['dayTile'];
              if (d.done) classes.push('covered');
              else if (l.id === target) classes.push('nextUp');
              if (d.star) classes.push('saved');
              return h(
                'button',
                {
                  type: 'button',
                  class: classes.join(' '),
                  dataset: { act: 'dayLink', id: l.id },
                  title: `Day ${l.id} · ${l.title}${d.done ? ' (completed)' : ''}`,
                  'aria-label': `Day ${l.id} · ${l.title}${d.done ? ', completed' : ''}`,
                },
                twoDigit(l.id)
              );
            })
          )
        )
      );
    }

    return h(
      'details',
      { class: 'monthPane', dataset: { month: i }, open: isOpen },
      h(
        'summary',
        null,
        h('div', { class: `monthArt tone${i % 4}` }, icon(m.icon, 21)),
        h('div', { class: 'mName' }, h('small', null, m.label, h('em', null, '·'), `Days ${m.start}–${m.end}`), h('h3', null, m.title)),
        h('div', { class: 'miniCount' }, h('span', null, `${count}/${n}`), h('progress', { class: 'progressBar sm', max: n, value: count, 'aria-label': `${m.title} progress` })),
        icon('down', 19)
      ),
      h('div', { class: 'monthBody' }, h('p', null, desc), chapters)
    );
  });

  const jumpForm = h(
    'form',
    { id: 'jump' },
    h(
      'label',
      { class: 'jumpLabel' },
      h('span', null, t.dayWord),
      h('input', { type: 'number', id: 'jumpDay', required: true, inputmode: 'numeric', min: 1, max: total, step: 1, placeholder: '1–' + total, 'aria-label': 'Jump to day' })
    ),
    h('button', { type: 'submit', class: 'primary' }, t.go)
  );
  jumpForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const val = Number(qs('#jumpDay').value);
    if (Number.isInteger(val) && val >= 1 && val <= total) openLesson(val, 1);
  });

  main.replaceChildren(
    h(
      'section',
      { class: 'hero planHero fadeIn' },
      h(
        'div',
        { class: 'heroCopy' },
        h(
          'div',
          { class: 'meta' },
          h('b', null, t.planBadge),
          h('span', null, lang === 'en' ? 'English' : lang === 'both' ? 'Tenglish + English' : 'Tenglish'),
          h('em', { 'aria-hidden': 'true' }),
          h('span', { class: 'timeMeta' }, icon('sparkle', 15), ' Beginner friendly')
        ),
        h('h1', null, t.planHeroTitle),
        h('p', null, t.planHeroDesc),
        h(
          'div',
          { class: 'row planBtns' },
          actionBtn(
            'dayLink',
            firstGap < 0 ? t.revisitDay01 : fresh ? t.startDay(twoDigit(target)) : t.continueDay(twoDigit(target)),
            { ico: 'book', cls: 'primary', extra: { dataset: { id: target } } }
          ),
          actionBtn('random', t.surpriseMe, { ico: 'shuffle', cls: 'light' }),
          actionBtn('profile', t.myProgress, { ico: 'chart', cls: 'light' })
        )
      ),
      h('img', { class: 'market', src: './assets/hero-market.webp', alt: 'Mumbai stock exchange and rupee coins', width: 960, height: 716, fetchpriority: 'high' })
    ),
    statsStrip,
    h('div', { class: 'panel coursePlan fadeIn' }, h('div', { class: 'planTop spread' }, h('div', null, h('h2', null, t.learningPath), h('p', null, t.learningPathSub)), jumpForm), monthCards)
  );
}

/* Revision & My Notes */
function getRevisionCounts() {
  const counts = { all: 0, saved: 0, done: 0, wrong: 0, draft: 0 };
  for (const l of course) {
    const d = dayState(l.id);
    const hasWrong = mistakesCount(l.id) > 0;
    const any = d.star || Boolean(d.done) || Boolean(d.draft) || d.answers.some((v) => v !== -1) || Boolean(d.note);
    if (any) counts.all++;
    if (d.star) counts.saved++;
    if (d.done) counts.done++;
    if (hasWrong) counts.wrong++;
    if (d.draft) counts.draft++;
  }
  return counts;
}

function drawCollection() {
  const t = ui();
  const rev = view === 'revision';
  const findEl = qs('#find');
  const needle = findEl ? findEl.value : '';
  const listEl = qs('#collectionList');
  if (!listEl) return;

  const found = course.filter((l) => {
    const d = dayState(l.id);
    const flags = {
      saved: d.star,
      done: Boolean(d.done),
      wrong: mistakesCount(l.id) > 0,
      draft: Boolean(d.draft),
      all: d.star || Boolean(d.done) || Boolean(d.draft) || d.answers.some((v) => v !== -1) || Boolean(d.note),
    };
    const hay = [l.title, l.topic, d.note, 'Day ' + twoDigit(l.id), rev ? formatAsText('all', l.id) : ''].join(' ');
    return (rev ? flags[scope] : Boolean(d.note)) && matchesQuery(hay, needle);
  });

  if (!found.length) {
    const emptyTitles = {
      saved: 'No saved lessons yet',
      done: 'No completed days yet',
      wrong: 'No mistakes to review',
      draft: 'No saved drafts yet',
      all: 'Ready to revise?',
    };
    listEl.replaceChildren(
      h(
        'div',
        { class: 'empty' },
        icon(rev ? 'bookmark' : 'note', 34),
        h('h3', null, needle ? t.noMatches : rev ? emptyTitles[scope] : t.emptyNotesTitle),
        h('p', null, needle ? t.noMatchesSub : rev ? t.emptyRevSub : t.emptyNotesSub),
        actionBtn('learn', t.goToLesson, { ico: 'book', cls: 'primary' })
      )
    );
    return;
  }

  const frag = document.createDocumentFragment();
  for (const l of found) {
    const id = l.id;
    const d = dayState(id);
    const wrong = mistakesCount(id);

    const middle = rev
      ? h(
          'div',
          { class: 'flags' },
          [d.star ? 'Saved' : '', d.done ? 'Completed' : '', d.draft ? 'Edited post' : '', d.note ? 'Has notes' : '', d.answers.some((a) => a >= 0) ? `${scoreCount(id)}/3 correct` : '']
            .filter(Boolean)
            .map((label) => h('span', null, label))
        )
      : h('p', null, d.note);

    const actions = rev
      ? [
          actionBtn('open', t.reviseLesson, { ico: 'book', cls: 'secondary', extra: { dataset: { id } } }),
          actionBtn('reuse', t.reuseContent, { ico: 'copy', cls: 'secondary', extra: { dataset: { id } } }),
          wrong ? actionBtn('mistake', t.toReview(wrong), { ico: 'quiz', cls: 'link', extra: { dataset: { id } } }) : null,
        ]
      : [
          actionBtn('open', t.openLesson, { ico: 'book', cls: 'secondary', extra: { dataset: { id } } }),
          actionBtn('note', t.editNote, { ico: 'write', cls: 'secondary', extra: { dataset: { id } } }),
          actionBtn('copyNote', t.copy, { ico: 'copy', cls: 'link', extra: { dataset: { id } } }),
        ];

    frag.appendChild(h('div', { class: 'record' }, h('small', null, `Day ${twoDigit(id)} · ${l.topic}`), h('h3', null, l.title), middle, h('div', { class: 'row' }, actions)));
  }
  listEl.replaceChildren(frag);
}

function renderCollection() {
  const t = ui();
  const rev = view === 'revision';
  const counts = getRevisionCounts();
  const noteCount = state.days.filter((d) => d.note).length;

  const findInput = h('input', { id: 'find', type: 'search', placeholder: rev ? t.searchRev : t.searchNotes, 'aria-label': 'Search this view' });
  findInput.addEventListener('input', drawCollection);

  const scopesRow = rev
    ? h(
        'div',
        { class: 'row scopes' },
        [
          ['all', 'All'],
          ['saved', 'Saved'],
          ['done', 'Completed'],
          ['wrong', 'Mistakes'],
          ['draft', 'Drafts'],
        ].map(([k, label]) =>
          h('button', { type: 'button', class: scope === k ? 'primary' : 'secondary', dataset: { act: 'scope', filter: k }, 'aria-pressed': String(scope === k) }, label, h('span', { class: 'scopeCount' }, `(${counts[k]})`))
        )
      )
    : null;

  main.replaceChildren(
    h(
      'div',
      { class: 'panel collection fadeIn' },
      sectionHeading(rev ? 'bookmark' : 'note', rev ? t.navRevision : t.navNotes),
      h('p', null, rev ? t.revDesc : t.notesDesc),
      scopesRow,
      h(
        'div',
        { class: 'collectionToolbar' },
        h('label', { class: 'search' }, icon('search', 18), findInput),
        !rev && noteCount > 0 ? actionBtn('exportNotes', t.exportNotes, { ico: 'download', cls: 'secondary' }) : null
      ),
      h('div', { id: 'collectionList' })
    )
  );
  drawCollection();
}

/* Main View Router */
function renderView(scrollTop = false, skipHash = false) {
  const t = ui();
  qsa('.top nav button').forEach((btn) => {
    const active = btn.dataset.act === view;
    btn.classList.toggle('active', active);
    if (active) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  });

  if (view === 'learn') {
    document.title = `Day ${twoDigit(state.current)} · ${getBaseLesson().title} · Market Mitra`;
    main.replaceChildren(
      buildLessonHero(),
      h(
        'div',
        { class: 'panel lessonPanel' },
        h(
          'div',
          { class: 'tabs', role: 'group', 'aria-label': 'Lesson section' },
          h('button', { type: 'button', dataset: { act: 'part1' } }, icon('book', 20), h('span', null, t.part1Label, h('span', { class: 'punct' }, ': '), h('strong', null, t.part1Title))),
          h('button', { type: 'button', dataset: { act: 'part2' } }, icon('clapper', 20), h('span', null, t.part2Label, h('span', { class: 'punct' }, ': '), h('strong', null, t.part2Title)))
        ),
        h('div', { id: 'part' })
      ),
      h(
        'div',
        { class: 'bottomNav' },
        state.current > 1 ? actionBtn('prev', t.prevDay, { ico: 'left', size: 17 }) : h('span'),
        h('span', { class: 'dayIndicator' }, `Day ${twoDigit(state.current)} / ${total}`),
        state.current < total
          ? h('button', { type: 'button', class: 'primary', dataset: { act: 'next' } }, h('span', null, t.nextDay), icon('right', 17))
          : actionBtn('revision', t.navRevision, { ico: 'bookmark', cls: 'primary' })
      )
    );
    renderPart();
    updateHeroActions();
  } else if (view === 'plan') {
    document.title = '365-Day Plan · Market Mitra';
    renderYearPlan();
  } else {
    document.title = (view === 'revision' ? t.navRevision : t.navNotes) + ' · Market Mitra';
    renderCollection();
  }

  drawList(true);
  updateProgressUI();
  updateReadProgress();
  if (!skipHash) syncHash();
  if (scrollTop) {
    window.scrollTo(0, 0);
    main.focus({ preventScroll: true });
  }
}

function openLesson(id, part = 1) {
  if (!course[id - 1]) return;
  if (!filteredLessons().some((l) => l.id === id)) resetFilters();
  view = 'learn';
  state.current = id;
  state.part = part === 2 ? 2 : 1;
  hideSide();
  persist(false);
  renderView(true);
}

/* Clipboard & Downloads */
async function copyText(str, okMsg = 'Copied!') {
  let copied = false;
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(str);
      copied = true;
    }
  } catch {
    copied = false;
  }
  if (!copied) {
    const temp = h('textarea', { readOnly: true, value: str, 'aria-label': 'Copy text' });
    temp.className = 'srOnly';
    document.body.appendChild(temp);
    temp.select();
    try {
      copied = document.execCommand('copy');
    } catch {
      copied = false;
    }
    temp.remove();
  }
  if (copied) {
    toast(okMsg);
  } else {
    openModal('Copy text', [h('p', null, 'Select and copy the text below.'), h('textarea', { id: 'copyText', readOnly: true, rows: 8, value: str })], false);
    const box = qs('#copyText');
    if (box) box.select();
  }
}

function triggerDownload(filename, content, mime = 'text/plain') {
  const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '-');
  const blob = new Blob([content], { type: mime + ';charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: safeName });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

async function shareCurrentLesson() {
  const l = getLessonText();
  const shareUrl = location.origin + location.pathname + '#day-' + twoDigit(l.id);
  if (navigator.share) {
    try {
      await navigator.share({ title: `Day ${twoDigit(l.id)} · ${l.title} · Market Mitra`, text: l.desc, url: shareUrl });
      return;
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }
  }
  await copyText(shareUrl, 'Lesson link copied!');
}

function exportAllNotes() {
  const notes = course
    .map((l) => {
      const n = dayState(l.id).note.trim();
      return n ? `=== Day ${twoDigit(l.id)} · ${l.title} (${l.topic}) ===\n${n}` : '';
    })
    .filter(Boolean);
  if (!notes.length) {
    toast('No notes to export yet.');
    return;
  }
  const header = `Market Mitra · My Notes (${indiaDate()})\n${'='.repeat(40)}\n\n`;
  triggerDownload(`Market-Mitra-Notes-${indiaDate()}.txt`, header + notes.join('\n\n'));
  toast(`Exported ${notes.length} notes!`);
}

/* Modals */
function openModal(title, bodyNodes, wide = false) {
  const toastNode = qs('#toast');
  dlg.className = wide ? 'wide' : '';
  const body = Array.isArray(bodyNodes) ? bodyNodes : [bodyNodes];
  dlg.replaceChildren(
    h('div', { class: 'dialogHead spread' }, h('h2', { id: 'dlgTitle' }, title), actionBtn('close', '', { ico: 'x', cls: 'plain', extra: { 'aria-label': 'Close dialog' } })),
    h('div', { class: 'dialogBody' }, body)
  );
  dlg.appendChild(toastNode);
  if (!dlg.open) dlg.showModal();
  document.body.classList.add('modal');
  dlg.scrollTop = 0;
}

dlg.addEventListener('close', () => {
  document.body.appendChild(qs('#toast'));
  document.body.classList.remove('modal');
});

function modalFooter(primaryAct, primaryLabel, extraLeft = null) {
  return h('div', { class: 'dialogFoot' }, extraLeft, actionBtn('close', 'Cancel', { cls: 'secondary' }), actionBtn(primaryAct, primaryLabel, { cls: 'primary' }));
}

function openNoteModal(id) {
  const l = getBaseLesson(id);
  dialogLessonId = id;
  const noteVal = dayState(id).note;
  openModal(`Day ${twoDigit(id)} · My notes`, [
    h('h3', null, l.title),
    h('textarea', { id: 'noteText', rows: 8, value: noteVal, maxlength: 20000, placeholder: 'Write your takeaway, doubts, or next Reel idea...', 'aria-label': 'Lesson notes' }),
    h('small', null, currentUser ? 'Synced privately to your Google account.' : 'Saved privately in this browser.'),
    modalFooter('saveNote', 'Save note', noteVal ? actionBtn('deleteNote', 'Delete', { cls: 'link danger' }) : null),
  ]);
  const ta = qs('#noteText');
  if (ta) ta.focus();
}

function openEditorModal(reset = false) {
  const l = getLessonText();
  const c = reset ? originalContent(l) : getContent();
  const labels = blockLabels(l);
  const makeField = (label, key, value, rows) => h('label', { class: 'editLabel' }, label, h('textarea', { id: 'e_' + key, rows, value, required: true, maxlength: 10000 }));
  openModal(
    (reset ? 'Original content' : 'Edit content') + ' · Day ' + twoDigit(l.id),
    [
      h('p', null, 'The original copy is always preserved. Your draft saves privately.'),
      ...c.post.map((line, i) => makeField(labels[i], 'p' + i, line, isReel(l) ? 4 : 3)),
      ...DRAFT_FIELDS.slice(1).map((k, i) => makeField(contentLabels()[i], k, c[k], k === 'caption' ? 6 : 3)),
      modalFooter('saveDraft', reset ? 'Use this version' : 'Save draft'),
    ],
    true
  );
}

function saveDraftChanges() {
  for (const ta of qsa('textarea', dlg)) {
    if (!ta.value.trim()) {
      ta.focus();
      toast('Please fill in all fields.');
      return;
    }
  }
  const val = (k) => qs('#e_' + k).value.trim();
  const draft = {
    post: [0, 1, 2, 3, 4].map((i) => val('p' + i)),
    caption: val('caption'),
    keywords: val('keywords'),
    hashtags: val('hashtags'),
    phrases: val('phrases'),
  };
  const isSameAsOriginal = JSON.stringify(draft) === JSON.stringify(originalContent(getLessonText()));
  dayState().draft = isSameAsOriginal ? null : draft;
  const saved = persist(false);
  dlg.close();
  renderPart();
  updateHeroActions();
  drawList();
  toast(saved ? (dayState().draft ? 'Draft saved!' : 'Original restored') : 'Draft kept in memory only');
}

function openProfileModal() {
  const done = completeCount();
  const pct = Math.round((done / total) * 100);
  const answered = state.days.reduce((n, d) => n + d.answers.filter((a) => a >= 0).length, 0);
  const correct = course.reduce((n, l) => n + scoreCount(l.id), 0);
  const streaks = computeStreaks(state.days);
  const savedCount = state.days.filter((d) => d.star).length;
  const notesCount = state.days.filter((d) => d.note).length;
  const draftsCount = state.days.filter((d) => d.draft).length;

  openModal('My progress', [
    h(
      'div',
      { class: 'profileHero' },
      h('div', { class: 'profileHeroRing' }, progressRing(pct, 74, 6), h('span', { class: 'ringCenter lg' }, pct + '%')),
      h('div', null, h('h3', null, done === total ? '365-Day Champion!' : done > 0 ? 'Keep going, Mitra!' : 'Welcome to Market Mitra!'), h('p', null, `${done} of ${total} days completed · Streak: ${streaks.current}d (Best: ${streaks.best}d)`), syncBadgeNode())
    ),
    h(
      'div',
      { class: 'stats' },
      [
        ['Questions answered', `${answered} / ${(total * 3).toLocaleString('en-IN')}`],
        ['Correct answers', answered ? `${correct} / ${answered} (${Math.round((correct / answered) * 100)}%)` : '0 / 0'],
        ['Saved for revision', String(savedCount)],
        ['Personal notes', String(notesCount)],
        ['Edited creator drafts', String(draftsCount)],
      ].map(([label, val]) => h('div', { class: 'spread' }, h('span', null, label), h('strong', null, val)))
    ),
    h('h3', null, 'Backup & restore'),
    h('p', null, 'Download a JSON backup anytime. Both v1 (30-day) and v2 (365-day) backups import smoothly.'),
    h(
      'div',
      { class: 'row backups' },
      actionBtn('backup', 'Download backup', { ico: 'download', cls: 'primary' }),
      actionBtn('restore', 'Import backup', { ico: 'upload', cls: 'secondary' }),
      actionBtn('account', currentUser ? 'Google account' : 'Sync with Gmail', { ico: 'cloud', cls: 'secondary' })
    ),
    h('div', { class: 'dividerTop spread' }, h('small', null, 'Want a fresh start?'), actionBtn('resetAllAsk', 'Reset progress', { ico: 'trash', cls: 'link danger', size: 16 })),
  ]);
}

function openShortcutsModal() {
  const rows = [
    [['/'], 'Search lessons in sidebar'],
    [['←', 'J'], 'Previous day (in Learn view)'],
    [['→', 'K'], 'Next day (in Learn view)'],
    [['Esc'], 'Close drawer or modal'],
  ];
  openModal('Keyboard shortcuts', [
    h('p', null, 'Navigate fast when outside text fields.'),
    h('div', { class: 'shortcutGrid' }, rows.map(([keys, desc]) => h('div', { class: 'shortcutRow' }, h('span', null, desc), h('div', { class: 'shortcutKeys' }, keys.map((k) => h('kbd', null, k)))))),
    modalFooter('close', 'Got it'),
  ]);
}

/* Event Handlers */
function setupBackupImport() {
  const input = qs('#backupFile');
  input.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    input.value = '';
    if (!file) return;
    try {
      if (file.size > MAX_BACKUP_BYTES) throw new Error('File too large');
      const raw = JSON.parse(await file.text());
      const legacy = raw && raw.version === 1;
      restoreData = validateBackup(raw, total);
      if (legacy) restoreData.days.splice(30, total - 30, ...state.days.slice(30));
      const doneCount = restoreData.days.filter((d) => d.done).length;
      const noteCount = restoreData.days.filter((d) => d.note).length;
      openModal('Restore backup?', [
        h('p', null, `This backup has ${doneCount} completed days and ${noteCount} notes. ${legacy ? 'Only Days 1–30 will be replaced.' : 'Current progress, notes, and drafts will be replaced.'}`),
        modalFooter('confirmRestore', 'Replace my data'),
      ]);
    } catch {
      toast('Please select a valid Market Mitra JSON backup.');
    }
  });
}

function handleAction(btn) {
  const act = btn.dataset.act;
  const id = Number(btn.dataset.id || state.current);

  switch (act) {
    case 'plan':
    case 'learn':
    case 'revision':
    case 'notes':
      view = act;
      scope = 'all';
      renderView(true);
      break;
    case 'setLang':
      setLanguage(btn.dataset.lang);
      break;
    case 'account':
      openAccountModal();
      break;
    case 'signInGoogle':
      handleGoogleSignIn();
      break;
    case 'signOut':
      handleGoogleSignOut();
      break;
    case 'syncNow':
      flushCloudSave().then(() => {
        if (dlg.open) openAccountModal();
        toast(syncStatus === 'synced' ? 'Synced to cloud!' : 'Offline — will sync later.');
      });
      break;
    case 'open':
      openLesson(id, 1);
      break;
    case 'reuse':
      openLesson(id, 2);
      break;
    case 'random': {
      const pick = Math.floor(Math.random() * total) + 1;
      openLesson(pick, 1);
      toast(`Surprise pick: Day ${twoDigit(pick)}!`);
      break;
    }
    case 'next':
    case 'prev':
      openLesson(id + (act === 'next' ? 1 : -1), state.part);
      break;
    case 'clear':
      resetFilters();
      drawList(true);
      break;
    case 'resetCalc': {
      const { a, b } = getBaseLesson().practice;
      qs('#valA').value = a;
      qs('#valB').value = b;
      refreshCalculator();
      break;
    }
    case 'dayLink':
      resetFilters();
      openLesson(id, 1);
      break;
    case 'lessons':
      showSide();
      break;
    case 'hideSide':
      hideSide();
      break;
    case 'done':
      toggleDone(id);
      break;
    case 'star':
      dayState().star = !dayState().star;
      persist(false);
      drawList();
      updateHeroActions();
      toast(dayState().star ? 'Saved for revision' : 'Bookmark removed');
      break;
    case 'shareLesson':
      shareCurrentLesson();
      break;
    case 'toggleTheme': {
      const next = theme === 'dark' ? 'light' : 'dark';
      applyTheme(next);
      saveTheme(next);
      if (currentUser) scheduleCloudSave(false);
      break;
    }
    case 'part1':
    case 'part2':
      state.part = act === 'part1' ? 1 : 2;
      persist(false);
      syncHash(true);
      renderPart();
      updateHeroActions();
      if (btn.closest('.end')) {
        const tabsEl = qs('.tabs');
        if (tabsEl) tabsEl.scrollIntoView({ block: 'start' });
      }
      break;
    case 'answer': {
      const qIdx = Number(btn.dataset.q);
      const choice = Number(btn.dataset.n);
      if (dayState().answers[qIdx] !== -1) break;
      const beforeTop = btn.getBoundingClientRect().top;
      dayState().answers[qIdx] = choice;
      persist(false);
      const quizEl = qs('#quiz');
      quizEl.replaceChildren(buildQuizContent());
      const afterBtn = qs(`[data-q="${qIdx}"][data-n="${choice}"]`);
      if (afterBtn) window.scrollBy(0, afterBtn.getBoundingClientRect().top - beforeTop);
      break;
    }
    case 'redo':
      dayState().answers = [-1, -1, -1];
      persist(false);
      qs('#quiz').replaceChildren(buildQuizContent());
      qs('#quiz').scrollIntoView({ behavior: 'smooth' });
      break;
    case 'copy':
      copyText(formatAsText(btn.dataset.field));
      break;
    case 'copyNote':
      copyText(dayState(id).note, 'Note copied!');
      break;
    case 'exportNotes':
      exportAllNotes();
      break;
    case 'download':
      triggerDownload(`Market-Mitra-Day-${twoDigit(id)}-${lang}.txt`, formatAsText());
      toast('Text downloaded!');
      break;
    case 'edit':
      openEditorModal(false);
      break;
    case 'original':
      openEditorModal(true);
      break;
    case 'saveDraft':
      saveDraftChanges();
      break;
    case 'close':
      dlg.close();
      break;
    case 'scope': {
      scope = btn.dataset.filter;
      const prev = qs('#find') ? qs('#find').value : '';
      renderCollection();
      if (qs('#find')) qs('#find').value = prev;
      drawCollection();
      break;
    }
    case 'mistake':
      openLesson(id, 1);
      setTimeout(() => {
        const q = qs('#quiz');
        if (q) q.scrollIntoView({ behavior: 'smooth' });
      }, 40);
      break;
    case 'note':
      openNoteModal(id);
      break;
    case 'deleteNote':
      openModal('Delete this note?', [h('p', null, `Day ${twoDigit(dialogLessonId)} note will be permanently deleted.`), modalFooter('confirmDelete', 'Delete note')]);
      break;
    case 'confirmDelete':
    case 'saveNote': {
      const targetId = dialogLessonId;
      const d = dayState(targetId);
      if (act === 'saveNote') {
        const txt = qs('#noteText').value.trim();
        if (!txt) {
          toast('Write a note before saving.');
          qs('#noteText').focus();
          break;
        }
        d.note = txt;
      } else {
        d.note = '';
      }
      const saved = persist(false);
      dlg.close();
      if (view === 'learn') updateHeroActions();
      else drawCollection();
      drawList();
      toast(saved ? (d.note ? 'Note saved!' : 'Note deleted') : 'Changes kept in memory only');
      break;
    }
    case 'profile':
      openProfileModal();
      break;
    case 'shortcuts':
      openShortcutsModal();
      break;
    case 'backup':
      triggerDownload(`Market-Mitra-${indiaDate()}.json`, JSON.stringify(state), 'application/json');
      toast('Backup downloaded!');
      break;
    case 'restore':
      qs('#backupFile').click();
      break;
    case 'confirmRestore':
      if (restoreData) {
        state = restoreData;
        restoreData = null;
        const saved = persist(true);
        dlg.close();
        view = 'learn';
        resetFilters();
        renderView(true);
        toast(saved ? 'Backup restored!' : 'Restored in memory only');
      }
      break;
    case 'resetAllAsk':
      openModal('Reset all progress?', [
        h('p', null, 'All completed days, quiz answers, notes, and drafts will be cleared. Download a backup first if needed!'),
        modalFooter('resetAllConfirm', 'Yes, reset everything', actionBtn('backup', 'Download backup', { cls: 'link' })),
      ]);
      break;
    case 'resetAllConfirm':
      state = freshState(total);
      persist(true);
      dlg.close();
      view = 'plan';
      resetFilters();
      renderView(true);
      toast('Progress reset — fresh start!');
      break;
  }
}

function wireEvents() {
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-act], .shade[data-act]');
    if (!btn || btn.disabled) return;
    handleAction(btn);
  });

  query.addEventListener('input', () => {
    drawList();
    list.scrollTop = 0;
  });
  topicSelect.addEventListener('change', () => {
    if (topicSelect.value) monthSelect.value = '';
    drawList();
    list.scrollTop = 0;
  });
  monthSelect.addEventListener('change', () => {
    if (monthSelect.value) topicSelect.value = '';
    drawList();
    list.scrollTop = 0;
  });
  list.addEventListener('change', (e) => {
    if (e.target.type === 'checkbox') toggleDone(Number(e.target.value));
  });

  main.addEventListener('input', (e) => {
    if (e.target.id === 'valA' || e.target.id === 'valB') refreshCalculator();
  });

  window.addEventListener('scroll', updateReadProgress, { passive: true });
  window.addEventListener('hashchange', () => {
    const route = parseHash();
    if (!route) return;
    if (route.view === 'learn') {
      state.current = route.id;
      state.part = route.part;
      view = 'learn';
      renderView(true, true);
    } else if (route.view !== view) {
      view = route.view;
      renderView(true, true);
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !dlg.open) {
      hideSide();
      return;
    }
    if (dlg.open) return;
    const tag = document.activeElement ? document.activeElement.tagName : '';
    const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (document.activeElement && document.activeElement.isContentEditable);
    if (isTyping || e.ctrlKey || e.metaKey || e.altKey) return;

    if (e.key === '/') {
      e.preventDefault();
      if (window.innerWidth <= 910) showSide();
      query.focus();
    } else if (view === 'learn' && (e.key === 'ArrowRight' || e.key === 'j' || e.key === 'J')) {
      if (state.current < total) openLesson(state.current + 1, state.part);
    } else if (view === 'learn' && (e.key === 'ArrowLeft' || e.key === 'k' || e.key === 'K')) {
      if (state.current > 1) openLesson(state.current - 1, state.part);
    }
  });

  matchMedia('(min-width: 911px)').addEventListener('change', (e) => {
    if (e.matches) hideSide();
  });

  setupBackupImport();
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // Optional offline enhancement
    });
  }
}

async function init() {
  hydrateIcons(document);
  applyTheme(loadTheme());
  const urlLang = new URLSearchParams(location.search).get('lang');
  lang = urlLang === 'te' || urlLang === 'en' || urlLang === 'both' ? urlLang : loadLang();
  wireEvents();

  if (location.protocol === 'file:') {
    main.replaceChildren(
      h('section', { class: 'panel loadingCard' }, icon('info', 34), h('h2', null, 'Open with a local web server'), h('p', null, 'Serve this folder over http:// (e.g. GitHub Pages or python -m http.server) so lesson data loads cleanly.'))
    );
    return;
  }

  try {
    const res = await fetch('./data/course.json');
    if (!res.ok) throw new Error('Failed to load course data');
    const data = await res.json();
    if (!data || !Array.isArray(data.course) || !Array.isArray(data.plan) || !Array.isArray(data.topics)) {
      throw new Error('Malformed course data');
    }
    course = data.course;
    plan = data.plan;
    topics = data.topics;
    sources = Object.assign(Object.create(null), data.sources);
    total = Number.isInteger(data.total) ? data.total : course.length;
  } catch {
    main.replaceChildren(
      h('section', { class: 'panel loadingCard' }, icon('info', 34), h('h2', null, 'Could not load lessons'), h('p', null, 'Check your internet connection and refresh the page.'), h('button', { type: 'button', class: 'primary', dataset: { act: 'reload' } }, 'Refresh page'))
    );
    const reloadBtn = qs('[data-act="reload"]');
    if (reloadBtn) reloadBtn.addEventListener('click', () => location.reload());
    return;
  }

  if (lang === 'en' || lang === 'both') {
    await ensureEnglishPack();
  }

  monthSelect.append(...plan.map((p, i) => h('option', { value: i + 1 }, p.label)));
  topicSelect.append(...topics.map((t) => h('option', { value: t }, t)));

  const loaded = loadState(total);
  state = loaded.state;
  guestCache = loaded.state;
  returning = loaded.returning;
  storageWarning.hidden = loaded.storageOk;

  const route = parseHash();
  if (route) {
    view = route.view;
    if (route.view === 'learn') {
      state.current = route.id;
      state.part = route.part;
    }
  } else {
    view = returning ? 'learn' : 'plan';
  }

  updateStaticChrome();
  renderView(false, true);
  syncHash(true);
  registerServiceWorker();
  setupCloudSync();
}

init();
