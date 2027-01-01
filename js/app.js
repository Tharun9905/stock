import {
  h,
  qs,
  qsa,
  icon,
  flameIcon,
  progressRing,
  richText,
  safeExternalUrl,
  hydrateIcons,
  actionBtn,
  twoDigit,
} from './dom.js';
import { MEASURES, solve } from './math.js';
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
  computeStreaks,
} from './storage.js';

const MILESTONES = new Set([1, 7, 14, 30, 50, 75, 100, 150, 180, 200, 250, 300, 365]);
const SHORT_TOKENS = new Set(['sip', 'pe', 'nse', 'bse', 'etf', 'ipo', 'eps', 'nav', 'fno', 'dp']);
const CONTENT_LABELS = ['Caption', 'Keywords', 'Hashtags', 'Relatable phrases'];
const LESSON_ICONS = [
  'trending', 'bank', 'shield', 'wallet', 'chart', 'layers', 'trending', 'list', 'chart', 'clock',
  'pie', 'rupee', 'book', 'wallet', 'math', 'clock', 'rupee', 'layers', 'trending', 'chart',
  'wallet', 'clock', 'layers', 'trending', 'math', 'pie', 'chart', 'list', 'shield', 'book',
];

let course = [];
let plan = [];
let topics = [];
let sources = Object.create(null);
let total = 365;

let state = null;
let returning = false;
let view = 'plan';
let scope = 'all';
let noticeTimer = null;
let restoreData = null;
let theme = 'light';
let dialogMode = '';
let dialogLessonId = 1;

const main = qs('#main');
const dlg = qs('#dialog');
const list = qs('#list');
const query = qs('#query');
const topicSelect = qs('#topic');
const monthSelect = qs('#month');
const storageWarning = qs('#storageWarning');
const readProgress = qs('#readProgress');

const dayState = (id = state.current) => state.days[id - 1];
const getLesson = (id = state.current) => course[id - 1];
const isReel = (l) => l.format === 'R';
const blockLabels = (l) =>
  isReel(l)
    ? ['0–5s · Hook', '5–18s · Setup', '18–31s · Example', '31–45s · Takeaway', '45–55s · CTA']
    : Array.from({ length: 5 }, (_, i) => 'Slide ' + (i + 1));

function mistakesCount(id) {
  const l = getLesson(id);
  return dayState(id).answers.filter((a, n) => a !== -1 && a !== l.quiz[n].correct).length;
}

function scoreCount(id) {
  const l = getLesson(id);
  return dayState(id).answers.filter((a, n) => a === l.quiz[n].correct).length;
}

function completeCount() {
  return state.days.filter((d) => d.done).length;
}

function persist() {
  const ok = saveState(state);
  storageWarning.hidden = ok;
  return ok;
}

function toast(msg) {
  const t = qs('#toast');
  t.textContent = String(msg);
  t.classList.add('pop');
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => t.classList.remove('pop'), 2600);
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
  const done = completeCount();
  const pctNum = done === 0 ? 0 : done === total ? 100 : Math.min(99.9, Math.round((done / total) * 1000) / 10);
  const pctLabel = pctNum + '%';
  qs('#progressBar').value = pctNum;
  qs('#percent').textContent = pctLabel;
  qs('#count').textContent = `${done} of ${total} days completed`;

  const streaks = computeStreaks(state.days);
  const streakEl = qs('#streak');
  streakEl.classList.toggle('active', streaks.current > 0);
  streakEl.replaceChildren(
    flameIcon(18),
    h('span', { class: 'streakNum' }, String(streaks.current)),
    h('span', { class: 'streakText' }, streaks.current === 1 ? ' day' : ' days')
  );
  streakEl.setAttribute('title', `Current streak: ${streaks.current} day${streaks.current === 1 ? '' : 's'} · Best: ${streaks.best}`);

  const ringEl = qs('#profileRing');
  const ringPct = Math.round((done / total) * 100);
  ringEl.replaceChildren(
    progressRing(ringPct, 42, 3.2),
    h('span', { class: 'ringCenter' }, ringPct + '%')
  );

  qs('#mobileSeries').replaceChildren(
    icon('list', 19),
    h('span', null, '365-Day Series'),
    h('span', { class: 'mobileCount' }, `${done}/${total} done`),
    icon('down', 17)
  );
}

function drawList(reveal = false) {
  const prevScroll = list.scrollTop;
  const items = filteredLessons();
  updateFilterResetButton();

  if (!items.length) {
    list.replaceChildren(
      h(
        'div',
        { class: 'empty' },
        icon('search', 28),
        h('p', null, 'Lessons dorakaledu.'),
        actionBtn('clear', 'Clear filters', { cls: 'link' })
      )
    );
    return;
  }

  const frag = document.createDocumentFragment();
  for (const l of items) {
    const d = dayState(l.id);
    const active = l.id === state.current && view === 'learn';
    const row = h(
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
    );
    frag.appendChild(row);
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

/* Reading Progress Bar */
function updateReadProgress() {
  if (view !== 'learn') {
    readProgress.value = 0;
    return;
  }
  const scrollable = document.documentElement.scrollHeight - window.innerHeight;
  if (scrollable <= 0) {
    readProgress.value = 0;
    return;
  }
  const pct = Math.max(0, Math.min(100, (window.scrollY / scrollable) * 100));
  readProgress.value = Number(pct.toFixed(1));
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
  return dayState(id).draft || originalContent(getLesson(id));
}

function formatAsText(field = 'all', id = state.current) {
  const l = getLesson(id);
  const c = getContent(id);
  const labels = blockLabels(l);
  const postText = c.post.map((s, i) => `${labels[i]}\n${s}`).join('\n\n');
  if (field === 'post') return postText;
  if (/^p[0-4]$/.test(field)) return c.post[Number(field[1])];
  if (field === 'all') {
    const details = DRAFT_FIELDS.slice(1)
      .map((k, i) => `${CONTENT_LABELS[i]}\n${c[k]}`)
      .join('\n\n');
    return `Day ${twoDigit(id)} • ${l.title}\n${isReel(l) ? 'Reel / Short • 55s' : '5-slide carousel'}\n\n${postText}\n\n${details}`;
  }
  return c[field] || '';
}

function estimateWordStats(postLines) {
  const words = postLines.join(' ').trim().split(/\s+/).filter(Boolean).length;
  const secs = Math.max(15, Math.round(words / 2.4));
  return { words, secs };
}

/* Completion Toggle */
function completionBtn() {
  const isDone = Boolean(dayState().done);
  return actionBtn('done', isDone ? 'Completed' : 'Mark complete', {
    ico: 'checked',
    cls: 'primary' + (isDone ? ' done' : ''),
    extra: { 'aria-pressed': String(isDone) },
  });
}

function toggleDone(id) {
  const d = dayState(id);
  d.done = d.done ? '' : indiaDate();
  persist();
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
  } else {
    toast(`Day ${twoDigit(id)} complete! ${done}/${total} done.`);
  }
}

/* Shared Components */
function sectionHeading(ico, title) {
  return h('h2', { class: 'title' }, h('span', null, icon(ico, 21)), h('span', null, title));
}

function updateHeroActions() {
  const target = qs('#heroActions');
  if (!target) return;
  const d = dayState();
  target.replaceChildren(
    completionBtn(),
    actionBtn('note', d.note ? 'Edit note' : 'Add note', { ico: 'write', cls: 'light' }),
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
  const l = getLesson();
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
  const { a, b, op, project } = l.practice;
  const entry = Object.prototype.hasOwnProperty.call(MEASURES, op) ? MEASURES[op] : null;
  if (!entry) return null;
  const [nameA, nameB] = entry;
  const initialSol = solve(op, a, b);

  return h(
    'section',
    { class: 'try' },
    h('div', { class: 'spread' }, h('h3', null, 'Numbers maarchi chudu'), actionBtn('resetCalc', 'Reset', { ico: 'redo', cls: 'link', size: 16 })),
    h(
      'div',
      { class: 'inputs' },
      h(
        'label',
        null,
        nameA,
        h('input', {
          id: 'valA',
          type: 'number',
          step: 'any',
          min: 0,
          max: 100000000000,
          inputmode: 'decimal',
          value: a,
          required: true,
        })
      ),
      h(
        'label',
        null,
        nameB,
        h('input', {
          id: 'valB',
          type: 'number',
          step: 'any',
          min: 0,
          max: 100000000000,
          inputmode: 'decimal',
          value: b,
          required: true,
        })
      )
    ),
    h('output', { id: 'sum', 'aria-live': 'polite' }, initialSol ? initialSol.formula : '—'),
    h(
      'div',
      { class: 'takeNote' },
      h('b', null, `5-day practice · ${l.unit}`),
      h('p', null, project),
      actionBtn('note', 'My note', { ico: 'write', cls: 'link', size: 16 })
    )
  );
}

function refreshCalculator() {
  const inputA = qs('#valA');
  const inputB = qs('#valB');
  const out = qs('#sum');
  if (!inputA || !inputB || !out) return;
  const { op } = getLesson().practice;
  const a = inputA.valueAsNumber;
  const b = inputB.valueAsNumber;

  if (!inputA.validity.valid || !inputB.validity.valid || !Number.isFinite(a) || !Number.isFinite(b)) {
    out.textContent = 'Rendu valid numbers ivvu.';
    return;
  }
  if (('gd'.includes(op) && a === 0) || ('r/nx'.includes(op) && b === 0)) {
    out.textContent = 'Zero tho divide cheyyalem. Base ni maarchu.';
    return;
  }
  if (op === 'l' && b > 100) {
    out.textContent = '0 nunchi 100% madhya decrease ivvu.';
    return;
  }
  if (op === 'd' && b > a) {
    out.textContent = 'Ikkada value perigindi. Fall chudataniki later value thagginchu.';
    return;
  }
  const sol = solve(op, a, b);
  out.textContent = sol && Number.isSafeInteger(Math.trunc(sol.value * 100)) ? sol.formula : 'Smaller numbers tho try cheyyi.';
}

function buildQuizContent() {
  const l = getLesson();
  const answers = dayState().answers;
  const answered = answers.filter((a) => a !== -1).length;
  const correct = scoreCount(l.id);
  const allRight = answered === 3 && correct === 3;

  const frag = document.createDocumentFragment();
  frag.appendChild(
    h(
      'div',
      { class: 'spread' },
      sectionHeading('quiz', 'Quick quiz'),
      h(
        'span',
        { class: 'badge' + (allRight ? ' goodBadge' : '') },
        answered === 3 ? `${correct}/3 correct` : `${answered}/3 answered`
      )
    )
  );

  if (allRight) {
    frag.appendChild(
      h('div', { class: 'quizCelebrate', role: 'status' }, icon('trophy', 19), 'Super! 3/3 correct — ee concept lock ayyindi!')
    );
  }

  l.quiz.forEach((q, qi) => {
    const ans = answers[qi];
    const ok = ans === q.correct;
    const qa = h(
      'div',
      { class: 'qa', role: 'group', 'aria-label': `Question ${qi + 1}` },
      h('h3', null, `${qi + 1}. ${q.question}`),
      q.options.map((optText, j) => {
        const cls = ['option'];
        if (ans !== -1) {
          if (j === q.correct) cls.push('good');
          else if (j === ans) cls.push('bad');
        }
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
          h('span', null, optText),
          ans !== -1 && j === q.correct ? icon('check', 17) : ans === j ? icon('x', 17) : null
        );
      }),
      ans !== -1
        ? h(
            'p',
            { class: 'feedback', role: 'status' },
            h('b', { class: ok ? 'yes' : 'no' }, ok ? 'Correct! ' : `Correct answer ${'ABC'[q.correct]}. `),
            q.why
          )
        : null
    );
    frag.appendChild(qa);
  });

  if (answered > 0) {
    frag.appendChild(actionBtn('redo', 'Retry quiz', { ico: 'redo', cls: 'secondary' }));
  }

  return frag;
}

function buildLearningView() {
  const l = getLesson();
  const refChips = l.refs
    .map((refKey) => {
      const entry = Object.prototype.hasOwnProperty.call(sources, refKey) ? sources[refKey] : null;
      if (!entry) return null;
      const safeUrl = safeExternalUrl(entry[1]);
      if (!safeUrl) return null;
      return h(
        'a',
        { class: 'refChip', href: safeUrl, target: '_blank', rel: 'noopener noreferrer' },
        entry[0],
        icon('external', 13)
      );
    })
    .filter(Boolean);

  return h(
    'article',
    { class: 'article fadeIn' },
    sectionHeading('bulb', l.question),
    h('p', { class: 'explain' }, richText(l.intro)),
    h(
      'div',
      { class: 'story' },
      h(
        'div',
        null,
        h('h3', null, icon(l.id === 1 ? 'cup' : 'quote', 20), l.story[0]),
        h('p', null, richText(l.story[1]))
      ),
      l.id === 1
        ? h('img', {
            src: './assets/chai-shop.webp',
            alt: 'Chai shop cart with biscuits and a steaming glass of cutting tea',
            width: 560,
            height: 413,
            loading: 'lazy',
          })
        : null
    ),
    h(
      'section',
      null,
      sectionHeading('terms', 'Key terms'),
      h(
        'dl',
        null,
        l.terms.map(([term, meaning]) => h('div', null, h('dt', null, term), h('dd', null, meaning)))
      )
    ),
    h(
      'section',
      null,
      sectionHeading('math', 'Example tho chuddam'),
      h('div', { class: 'example' }, h('p', null, l.math[0]), h('strong', null, l.math[1]), h('p', null, l.math[2]))
    ),
    l.practice ? buildPracticeBlock(l) : null,
    h('section', { id: 'quiz' }, buildQuizContent()),
    h(
      'section',
      { class: 'references' },
      h('h3', null, 'Inka nerchukovali ante'),
      h('div', { class: 'refList' }, refChips),
      h('p', null, 'Examples practice kosam maatrame. Investment advice kaadu.')
    ),
    h(
      'div',
      { class: 'spread end' },
      h('span', { id: 'endAction' }, completionBtn()),
      actionBtn('part2', 'Follower Content', { ico: 'clapper', cls: 'link' })
    )
  );
}

/* Part 2: Creator Studio */
function copyBtn(field, label = '', ariaName = field) {
  return actionBtn('copy', label, {
    ico: 'copy',
    size: 16,
    cls: label ? 'secondary' : 'plain',
    extra: {
      dataset: { field },
      'aria-label': `Copy ${ariaName}`,
      title: `Copy ${ariaName}`,
    },
  });
}

function buildCreatorView() {
  const l = getLesson();
  const c = getContent();
  const reel = isReel(l);
  const labels = blockLabels(l);
  const stats = estimateWordStats(c.post);

  return h(
    'article',
    { class: 'article creator fadeIn' },
    h(
      'div',
      { class: 'spread creatorHead' },
      sectionHeading(reel ? 'video' : 'layers', reel ? 'Reel / Short script' : '5-slide carousel'),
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
      actionBtn('edit', dayState().draft ? 'Edit draft' : 'Edit content', { ico: 'write', cls: 'primary' }),
      copyBtn('post', reel ? 'Copy script' : 'Copy slides', reel ? 'script' : 'slides'),
      copyBtn('all', 'Copy all', 'all content'),
      actionBtn('download', 'Download .txt', { ico: 'download', cls: 'secondary', size: 16 })
    ),
    dayState().draft
      ? h(
          'div',
          { class: 'spread draft' },
          h('span', null, 'Showing your edited draft'),
          actionBtn('original', 'Compare / restore original', { cls: 'link' })
        )
      : null,
    h(
      'div',
      { class: 'script' },
      c.post.map((line, i) =>
        h(
          'div',
          { class: 'block' },
          h(
            'div',
            { class: 'spread' },
            h('h3', null, h('span', { class: 'blockNum' }, String(i + 1)), labels[i]),
            copyBtn('p' + i, '', labels[i])
          ),
          h('p', null, line)
        )
      )
    ),
    DRAFT_FIELDS.slice(1).map((key, i) =>
      h(
        'section',
        { class: 'postDetail' },
        h('div', { class: 'spread' }, h('h3', null, CONTENT_LABELS[i]), copyBtn(key, '', CONTENT_LABELS[i])),
        h('p', null, c[key])
      )
    ),
    h(
      'div',
      { class: 'spread end' },
      h('span', { id: 'endAction' }, completionBtn()),
      actionBtn('part1', 'Back to lesson', { ico: 'book', cls: 'link' })
    )
  );
}

function renderPart() {
  qsa('.tabs button').forEach((btn, i) => {
    const active = state.part === i + 1;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
  const partEl = qs('#part');
  if (partEl) {
    partEl.replaceChildren(state.part === 1 ? buildLearningView() : buildCreatorView());
  }
  updateReadProgress();
}

/* Year Plan View */
function renderYearPlan() {
  const openMonths = qsa('details[open]', main).map((d) => Number(d.dataset.month));
  const from = dayState().done ? state.days.findIndex((d, i) => i >= state.current && !d.done) : state.current - 1;
  const firstGap = state.days.findIndex((d) => !d.done);
  const target = from >= 0 ? from + 1 : firstGap >= 0 ? firstGap + 1 : 1;
  const fresh = !returning && firstGap === 0 && state.current === 1;
  const planned = plan[getLesson(target).month];

  const done = completeCount();
  const answered = state.days.reduce((n, d) => n + d.answers.filter((a) => a >= 0).length, 0);
  const correct = course.reduce((n, l) => n + scoreCount(l.id), 0);
  const accuracy = answered ? Math.round((correct / answered) * 100) + '%' : '—';
  const streaks = computeStreaks(state.days);
  const savedNotes = state.days.filter((d) => d.star || d.note).length;

  const statsStrip = h(
    'div',
    { class: 'quickStats fadeIn' },
    h(
      'div',
      { class: 'statTile' },
      h('small', null, 'Progress'),
      h('strong', null, `${done} / ${total}`),
      h('span', { class: 'statHint' }, done === 0 ? '5 min/day pace' : `${Math.round((done / total) * 100)}% complete`)
    ),
    h(
      'div',
      { class: 'statTile' },
      h('small', null, 'Quiz Accuracy'),
      h('strong', null, accuracy),
      h('span', { class: 'statHint' }, answered ? `${correct}/${answered} right` : `${(total * 3).toLocaleString('en-IN')} MCQs ready`)
    ),
    h(
      'div',
      { class: 'statTile' },
      h('small', null, 'Daily Streak'),
      h('strong', null, `${streaks.current} ${streaks.current === 1 ? 'day' : 'days'}`),
      h('span', { class: 'statHint' }, streaks.best > 0 ? `Best: ${streaks.best} days` : 'Start today!')
    ),
    h(
      'div',
      { class: 'statTile' },
      h('small', null, 'Creator Pack'),
      h('strong', null, `${course.filter(isReel).length}R · ${course.filter((l) => !isReel(l)).length}C`),
      h('span', { class: 'statHint' }, savedNotes ? `${savedNotes} saved/noted` : 'Reels & carousels')
    )
  );

  const monthCards = plan.map((m, i) => {
    const lessons = course.slice(m.start - 1, m.end);
    const n = lessons.length;
    const count = lessons.filter((l) => dayState(l.id).done).length;
    const isOpen = openMonths.length ? openMonths.includes(i) : planned === m;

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
        h(
          'div',
          { class: 'mName' },
          h('small', null, m.label, h('em', null, '·'), `Days ${m.start}–${m.end}`),
          h('h3', null, m.title)
        ),
        h(
          'div',
          { class: 'miniCount' },
          h('span', null, `${count}/${n}`),
          h('progress', { class: 'progressBar sm', max: n, value: count, 'aria-label': `${m.title} progress` })
        ),
        icon('down', 19)
      ),
      h('div', { class: 'monthBody' }, h('p', null, m.desc), chapters)
    );
  });

  const jumpForm = h(
    'form',
    { id: 'jump' },
    h(
      'label',
      { class: 'jumpLabel' },
      h('span', null, 'Day'),
      h('input', {
        type: 'number',
        id: 'jumpDay',
        required: true,
        inputmode: 'numeric',
        min: 1,
        max: total,
        step: 1,
        placeholder: '1–' + total,
        'aria-label': 'Jump to day',
      })
    ),
    h('button', { type: 'submit', class: 'primary' }, 'Go')
  );
  jumpForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const val = Number(qs('#jumpDay').value);
    if (Number.isInteger(val) && val >= 1 && val <= total) {
      openLesson(val, 1);
    }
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
          h('b', null, 'Free & Offline-ready'),
          h('span', null, 'Tenglish'),
          h('em', { 'aria-hidden': 'true' }),
          h('span', { class: 'timeMeta' }, icon('sparkle', 15), ' Beginner friendly')
        ),
        h('h1', null, '365 Days of Stocks'),
        h(
          'p',
          null,
          'Roju oka 5-minute lesson, 3 quiz questions, followers kosam oka Reel script leda carousel. Mana Indian market ni step by step nerchukundam!'
        ),
        h(
          'div',
          { class: 'row planBtns' },
          actionBtn(
            'dayLink',
            firstGap < 0 ? 'Revisit Day 01' : (fresh ? 'Start Day ' : 'Continue Day ') + twoDigit(target),
            { ico: 'book', cls: 'primary', extra: { dataset: { id: target } } }
          ),
          actionBtn('random', 'Surprise me', { ico: 'shuffle', cls: 'light' }),
          actionBtn('profile', 'My progress', { ico: 'chart', cls: 'light' })
        )
      ),
      h('img', {
        class: 'market',
        src: './assets/hero-market.webp',
        alt: 'Mumbai stock exchange and rupee coins',
        width: 960,
        height: 716,
        fetchpriority: 'high',
      })
    ),
    statsStrip,
    h(
      'div',
      { class: 'panel coursePlan fadeIn' },
      h(
        'div',
        { class: 'planTop spread' },
        h(
          'div',
          null,
          h('h2', null, 'Your learning path'),
          h('p', null, '12 months × 30 days + 5-day final paper portfolio')
        ),
        jumpForm
      ),
      monthCards
    )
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
        h('h3', null, needle ? 'No matches found' : rev ? emptyTitles[scope] : 'Start your first note'),
        h(
          'p',
          null,
          needle
            ? 'Vere keyword tho try cheyyi.'
            : rev
              ? 'Lesson lo bookmark, progress, quiz answers, edited posts ikkada dorukuthayi.'
              : 'Lesson lo “Add note” nokki nee first takeaway raayi.'
        ),
        actionBtn('learn', 'Go to lesson', { ico: 'book', cls: 'primary' })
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
          [
            d.star ? 'Saved' : '',
            d.done ? 'Completed' : '',
            d.draft ? 'Edited post' : '',
            d.note ? 'Has notes' : '',
            d.answers.some((a) => a >= 0) ? `${scoreCount(id)}/3 correct` : '',
          ]
            .filter(Boolean)
            .map((label) => h('span', null, label))
        )
      : h('p', null, d.note);

    const actions = rev
      ? [
          actionBtn('open', 'Revise lesson', { ico: 'book', cls: 'secondary', extra: { dataset: { id } } }),
          actionBtn('reuse', 'Reuse content', { ico: 'copy', cls: 'secondary', extra: { dataset: { id } } }),
          wrong
            ? actionBtn('mistake', `${wrong} to review`, { ico: 'quiz', cls: 'link', extra: { dataset: { id } } })
            : null,
        ]
      : [
          actionBtn('open', 'Open lesson', { ico: 'book', cls: 'secondary', extra: { dataset: { id } } }),
          actionBtn('note', 'Edit note', { ico: 'write', cls: 'secondary', extra: { dataset: { id } } }),
          actionBtn('copyNote', 'Copy', { ico: 'copy', cls: 'link', extra: { dataset: { id } } }),
        ];

    frag.appendChild(
      h(
        'div',
        { class: 'record' },
        h('small', null, `Day ${twoDigit(id)} · ${l.topic}`),
        h('h3', null, l.title),
        middle,
        h('div', { class: 'row' }, actions)
      )
    );
  }
  listEl.replaceChildren(frag);
}

function renderCollection() {
  const rev = view === 'revision';
  const counts = getRevisionCounts();
  const noteCount = state.days.filter((d) => d.note).length;

  const findInput = h('input', {
    id: 'find',
    type: 'search',
    placeholder: rev ? 'Search revision...' : 'Search your notes...',
    'aria-label': 'Search this view',
  });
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
          h(
            'button',
            {
              type: 'button',
              class: scope === k ? 'primary' : 'secondary',
              dataset: { act: 'scope', filter: k },
              'aria-pressed': String(scope === k),
            },
            label,
            h('span', { class: 'scopeCount' }, `(${counts[k]})`)
          )
        )
      )
    : null;

  main.replaceChildren(
    h(
      'div',
      { class: 'panel collection fadeIn' },
      sectionHeading(rev ? 'bookmark' : 'note', rev ? 'Revision' : 'My Notes'),
      h(
        'p',
        null,
        rev
          ? 'Saved lessons malli chaduvu, mistakes revise cheyyi, content ni reuse chesuko.'
          : 'Prathi lesson lo raasina notes anni ikkade. Oka idea tho malli start cheddam!'
      ),
      scopesRow,
      h(
        'div',
        { class: 'collectionToolbar' },
        h('label', { class: 'search' }, icon('search', 18), findInput),
        !rev && noteCount > 0 ? actionBtn('exportNotes', 'Export notes (.txt)', { ico: 'download', cls: 'secondary' }) : null
      ),
      h('div', { id: 'collectionList' })
    )
  );
  drawCollection();
}

/* Main View Router */
function renderView(scrollTop = false, skipHash = false) {
  qsa('.top nav button').forEach((btn) => {
    const active = btn.dataset.act === view;
    btn.classList.toggle('active', active);
    if (active) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  });

  if (view === 'learn') {
    document.title = `Day ${twoDigit(state.current)} · ${getLesson().title} · Market Mitra`;
    main.replaceChildren(
      buildLessonHero(),
      h(
        'div',
        { class: 'panel lessonPanel' },
        h(
          'div',
          { class: 'tabs', role: 'group', 'aria-label': 'Lesson section' },
          h(
            'button',
            { type: 'button', dataset: { act: 'part1' } },
            icon('book', 20),
            h('span', null, 'Part 1', h('span', { class: 'punct' }, ': '), h('strong', null, 'My Learning'))
          ),
          h(
            'button',
            { type: 'button', dataset: { act: 'part2' } },
            icon('clapper', 20),
            h('span', null, 'Part 2', h('span', { class: 'punct' }, ': '), h('strong', null, 'Follower Content'))
          )
        ),
        h('div', { id: 'part' })
      ),
      h(
        'div',
        { class: 'bottomNav' },
        state.current > 1 ? actionBtn('prev', 'Previous day', { ico: 'left', size: 17 }) : h('span'),
        h('span', { class: 'dayIndicator' }, `Day ${twoDigit(state.current)} / ${total}`),
        state.current < total
          ? h(
              'button',
              { type: 'button', class: 'primary', dataset: { act: 'next' } },
              h('span', null, 'Next day'),
              icon('right', 17)
            )
          : actionBtn('revision', 'Revision', { ico: 'bookmark', cls: 'primary' })
      )
    );
    renderPart();
    updateHeroActions();
  } else if (view === 'plan') {
    document.title = '365-Day Plan · Market Mitra';
    renderYearPlan();
  } else {
    document.title = (view === 'revision' ? 'Revision' : 'My Notes') + ' · Market Mitra';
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
  persist();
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
    openModal(
      'Copy text',
      [
        h('p', null, 'Text select chesi copy cheyyi.'),
        h('textarea', { id: 'copyText', readOnly: true, rows: 8, value: str }),
      ],
      false
    );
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
  const l = getLesson();
  const shareUrl = location.origin + location.pathname + '#day-' + twoDigit(l.id);
  const shareData = {
    title: `Day ${twoDigit(l.id)} · ${l.title} · Market Mitra`,
    text: l.desc,
    url: shareUrl,
  };
  if (navigator.share) {
    try {
      await navigator.share(shareData);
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
      if (!n) return '';
      return `=== Day ${twoDigit(l.id)} · ${l.title} (${l.topic}) ===\n${n}`;
    })
    .filter(Boolean);
  if (!notes.length) {
    toast('Export cheyyadaniki notes levu.');
    return;
  }
  const header = `Market Mitra · My Notes (${indiaDate()})\n${'='.repeat(40)}\n\n`;
  triggerDownload(`Market-Mitra-Notes-${indiaDate()}.txt`, header + notes.join('\n\n'));
  toast(`Exported ${notes.length} notes!`);
}

/* Accessible Modal System */
function openModal(title, bodyNodes, wide = false) {
  const toastNode = qs('#toast');
  dlg.className = wide ? 'wide' : '';
  const body = Array.isArray(bodyNodes) ? bodyNodes : [bodyNodes];
  dlg.replaceChildren(
    h(
      'div',
      { class: 'dialogHead spread' },
      h('h2', { id: 'dlgTitle' }, title),
      actionBtn('close', '', { ico: 'x', cls: 'plain', extra: { 'aria-label': 'Close dialog' } })
    ),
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
  return h(
    'div',
    { class: 'dialogFoot' },
    extraLeft,
    actionBtn('close', 'Cancel', { cls: 'secondary' }),
    actionBtn(primaryAct, primaryLabel, { cls: 'primary' })
  );
}

function openNoteModal(id) {
  const l = getLesson(id);
  dialogMode = 'note';
  dialogLessonId = id;
  const noteVal = dayState(id).note;
  openModal(`Day ${twoDigit(id)} · My notes`, [
    h('h3', null, l.title),
    h('textarea', {
      id: 'noteText',
      rows: 8,
      value: noteVal,
      maxlength: 20000,
      placeholder: 'Em nerchukunnav? Nee example, doubts, next Reel idea ikkada raayi...',
      'aria-label': 'Lesson notes',
    }),
    h('small', null, 'Ee browser lo private ga save avuthayi.'),
    modalFooter(
      'saveNote',
      'Save note',
      noteVal ? actionBtn('deleteNote', 'Delete', { cls: 'link danger' }) : null
    ),
  ]);
  const ta = qs('#noteText');
  if (ta) ta.focus();
}

function openEditorModal(reset = false) {
  const l = getLesson();
  const c = reset ? originalContent(l) : getContent();
  const labels = blockLabels(l);
  dialogMode = 'editor';

  const makeField = (label, key, value, rows) =>
    h(
      'label',
      { class: 'editLabel' },
      label,
      h('textarea', { id: 'e_' + key, rows, value, required: true, maxlength: 10000 })
    );

  openModal(
    (reset ? 'Original content' : 'Edit content') + ' · Day ' + twoDigit(l.id),
    [
      h('p', null, 'Original copy eppudu safe ga untundi. Nee changes ee browser lo draft ga save avuthayi.'),
      ...c.post.map((line, i) => makeField(labels[i], 'p' + i, line, isReel(l) ? 4 : 3)),
      ...DRAFT_FIELDS.slice(1).map((k, i) => makeField(CONTENT_LABELS[i], k, c[k], k === 'caption' ? 6 : 3)),
      modalFooter('saveDraft', reset ? 'Use this version' : 'Save draft'),
    ],
    true
  );
}

function saveDraftChanges() {
  const textareas = qsa('textarea', dlg);
  for (const ta of textareas) {
    if (!ta.value.trim()) {
      ta.focus();
      toast('Anni fields fill cheyyi.');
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
  const isSameAsOriginal = JSON.stringify(draft) === JSON.stringify(originalContent(getLesson()));
  dayState().draft = isSameAsOriginal ? null : draft;
  const saved = persist();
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
      h(
        'div',
        { class: 'profileHeroRing' },
        progressRing(pct, 74, 6),
        h('span', { class: 'ringCenter lg' }, pct + '%')
      ),
      h(
        'div',
        null,
        h('h3', null, done === total ? '365-Day Champion!' : done > 0 ? 'Keep going, Mitra!' : 'Welcome to Market Mitra!'),
        h('p', null, `${done} of ${total} days completed · Current streak: ${streaks.current}d (Best: ${streaks.best}d)`)
      )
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
    h(
      'p',
      null,
      'Progress ee browser lo local ga save avuthundi. Market-Mitra-365-Offline.html backups (v1 & v2) kuda ikkada seamless ga import cheyyachu!'
    ),
    h(
      'div',
      { class: 'row backups' },
      actionBtn('backup', 'Download backup', { ico: 'download', cls: 'primary' }),
      actionBtn('restore', 'Import backup', { ico: 'upload', cls: 'secondary' })
    ),
    h(
      'div',
      { class: 'dividerTop spread' },
      h('small', null, 'Fresh ga start cheyyala?'),
      actionBtn('resetAllAsk', 'Reset progress', { ico: 'trash', cls: 'link danger', size: 16 })
    ),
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
    h('p', null, 'Typing outside search/notes appudu fast ga navigate avvochu.'),
    h(
      'div',
      { class: 'shortcutGrid' },
      rows.map(([keys, desc]) =>
        h(
          'div',
          { class: 'shortcutRow' },
          h('span', null, desc),
          h('div', { class: 'shortcutKeys' }, keys.map((k) => h('kbd', null, k)))
        )
      )
    ),
    modalFooter('close', 'Got it'),
  ]);
}

/* Global Event Handlers */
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
      if (legacy) {
        restoreData.days.splice(30, total - 30, ...state.days.slice(30));
      }
      const doneCount = restoreData.days.filter((d) => d.done).length;
      const noteCount = restoreData.days.filter((d) => d.note).length;
      openModal('Restore backup?', [
        h(
          'p',
          null,
          `Ee backup lo ${doneCount} completed days, ${noteCount} notes unnayi. ${
            legacy
              ? 'Days 1–30 maatrame replace avuthayi; Days 31–365 alage untayi.'
              : 'Current progress, notes, drafts anni replace avuthayi.'
          }`
        ),
        modalFooter('confirmRestore', 'Replace my data'),
      ]);
    } catch {
      toast('Valid Market Mitra JSON backup select cheyyi.');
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
      const { a, b } = getLesson().practice;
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
      persist();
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
      break;
    }
    case 'part1':
    case 'part2':
      state.part = act === 'part1' ? 1 : 2;
      persist();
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
      persist();
      const quizEl = qs('#quiz');
      quizEl.replaceChildren(buildQuizContent());
      const afterBtn = qs(`[data-q="${qIdx}"][data-n="${choice}"]`);
      if (afterBtn) window.scrollBy(0, afterBtn.getBoundingClientRect().top - beforeTop);
      break;
    }
    case 'redo':
      dayState().answers = [-1, -1, -1];
      persist();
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
      triggerDownload(`Market-Mitra-Day-${twoDigit(id)}.txt`, formatAsText());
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
      openModal('Delete this note?', [
        h('p', null, `Day ${twoDigit(dialogLessonId)} note permanently delete avuthundi.`),
        modalFooter('confirmDelete', 'Delete note'),
      ]);
      break;
    case 'confirmDelete':
    case 'saveNote': {
      const targetId = dialogLessonId;
      const d = dayState(targetId);
      if (act === 'saveNote') {
        const txt = qs('#noteText').value.trim();
        if (!txt) {
          toast('Note raasi save cheyyi.');
          qs('#noteText').focus();
          break;
        }
        d.note = txt;
      } else {
        d.note = '';
      }
      const saved = persist();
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
        const saved = persist();
        dlg.close();
        view = 'learn';
        resetFilters();
        renderView(true);
        toast(saved ? 'Backup restored!' : 'Restored in memory only');
      }
      break;
    case 'resetAllAsk':
      openModal('Reset all progress?', [
        h('p', null, 'Completed days, quiz answers, notes, drafts anni clear avuthayi. Mundu backup download chesuko!'),
        modalFooter('resetAllConfirm', 'Yes, reset everything', actionBtn('backup', 'Download backup', { cls: 'link' })),
      ]);
      break;
    case 'resetAllConfirm':
      state = freshState(total);
      persist();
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
      // SW registration is optional; app works fully without it
    });
  }
}

async function init() {
  hydrateIcons(document);
  applyTheme(loadTheme());
  wireEvents();

  if (location.protocol === 'file:') {
    main.replaceChildren(
      h(
        'section',
        { class: 'panel loadingCard' },
        icon('info', 34),
        h('h2', null, 'Local web server tho open cheyyi'),
        h(
          'p',
          null,
          'Ee website JSON data load chesthundi kabatti GitHub Pages leda localhost server (e.g. VS Code Live Server / python -m http.server) tho open cheyyi.'
        )
      )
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
      h(
        'section',
        { class: 'panel loadingCard' },
        icon('info', 34),
        h('h2', null, 'Lessons load kaaledu'),
        h('p', null, 'Internet / server connection check chesi page refresh cheyyi.'),
        h('button', { type: 'button', class: 'primary', dataset: { act: 'reload' } }, 'Refresh page')
      )
    );
    const reloadBtn = qs('[data-act="reload"]');
    if (reloadBtn) reloadBtn.addEventListener('click', () => location.reload());
    return;
  }

  monthSelect.append(...plan.map((p, i) => h('option', { value: i + 1 }, p.label)));
  topicSelect.append(...topics.map((t) => h('option', { value: t }, t)));

  const loaded = loadState(total);
  state = loaded.state;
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

  renderView(false, true);
  syncHash(true);
  registerServiceWorker();
}

init();
