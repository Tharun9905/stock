/**
 * Local progress persistence, theme preference, and strict JSON backup validation.
 * TODO(security): This is a purely static, client-side educational app with no user
 * accounts, authentication, passwords, or API tokens. Only non-sensitive learning
 * progress (completed dates, notes, quiz answers, creator drafts, theme preference)
 * is stored locally in localStorage so it works privately without a server.
 */

export const STORE_KEY = 'market-mitra-v1';
export const THEME_KEY = 'market-mitra-theme';
export const LANG_KEY = 'market-mitra-lang';
export const MAX_BACKUP_BYTES = 10_000_000;
const MAX_NOTE_LENGTH = 20_000;
const MAX_DRAFT_FIELD_LENGTH = 10_000;
export const DRAFT_FIELDS = Object.freeze(['post', 'caption', 'keywords', 'hashtags', 'phrases']);

export function indiaDate(daysAgo = 0) {
  return new Date(Date.now() + 19_800_000 - daysAgo * 86_400_000).toISOString().slice(0, 10);
}

export function emptyDay() {
  return {
    note: '',
    done: '',
    star: false,
    answers: [-1, -1, -1],
    draft: null,
  };
}

export function freshState(total) {
  return {
    version: 2,
    current: 1,
    part: 1,
    days: Array.from({ length: total }, emptyDay),
  };
}

function isPlainObject(val) {
  return val !== null && typeof val === 'object' && !Array.isArray(val);
}

/**
 * Strictly validates both v1 (30-day) and v2 (365-day) Market Mitra backups.
 * Builds fresh objects using only allow-listed keys to prevent prototype pollution.
 */
export function validateBackup(data, total) {
  if (!isPlainObject(data)) throw new Error('Invalid backup object');
  if (!Array.isArray(data.days)) throw new Error('Missing days array');

  const isLegacy = data.version === 1 && data.days.length === 30;
  const isCurrent = data.version === 2 && data.days.length === total;
  if (!isLegacy && !isCurrent) throw new Error('Unsupported backup version');

  if (!Number.isInteger(data.current) || data.current < 1 || data.current > data.days.length) {
    throw new Error('Invalid current day');
  }

  const days = data.days.map((d) => {
    if (!isPlainObject(d)) throw new Error('Invalid day entry');
    if (typeof d.note !== 'string' || d.note.length > MAX_NOTE_LENGTH) throw new Error('Invalid note');
    if (typeof d.done !== 'string' || (d.done && !/^\d{4}-\d\d-\d\d$/.test(d.done))) throw new Error('Invalid completion date');
    if (typeof d.star !== 'boolean') throw new Error('Invalid star flag');
    if (!Array.isArray(d.answers) || d.answers.length !== 3 || d.answers.some((a) => ![-1, 0, 1, 2].includes(a))) {
      throw new Error('Invalid quiz answers');
    }

    let draft = null;
    if (d.draft !== null && d.draft !== undefined) {
      if (!isPlainObject(d.draft)) throw new Error('Invalid draft object');
      if (
        !Array.isArray(d.draft.post) ||
        d.draft.post.length !== 5 ||
        d.draft.post.some((v) => typeof v !== 'string' || v.length > MAX_DRAFT_FIELD_LENGTH)
      ) {
        throw new Error('Invalid draft post');
      }
      for (const k of DRAFT_FIELDS.slice(1)) {
        if (typeof d.draft[k] !== 'string' || d.draft[k].length > MAX_DRAFT_FIELD_LENGTH) {
          throw new Error('Invalid draft field');
        }
      }
      draft = {
        post: [...d.draft.post],
        caption: d.draft.caption,
        keywords: d.draft.keywords,
        hashtags: d.draft.hashtags,
        phrases: d.draft.phrases,
      };
    }

    return {
      note: d.note,
      done: d.done,
      star: d.star,
      answers: [d.answers[0], d.answers[1], d.answers[2]],
      draft,
    };
  });

  while (days.length < total) {
    days.push(emptyDay());
  }

  return {
    version: 2,
    current: data.current,
    part: data.part === 2 ? 2 : 1,
    days,
  };
}

export function loadState(total) {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) {
      return { state: freshState(total), returning: false, storageOk: true };
    }
    const parsed = JSON.parse(raw);
    return { state: validateBackup(parsed, total), returning: true, storageOk: true };
  } catch {
    return { state: freshState(total), returning: false, storageOk: false };
  }
}

export function saveState(state) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function loadTheme() {
  try {
    const stored = localStorage.getItem(THEME_KEY);
    if (stored === 'light' || stored === 'dark') return stored;
  } catch {
    // ignore storage failures
  }
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function saveTheme(theme) {
  try {
    if (theme === 'light' || theme === 'dark') {
      localStorage.setItem(THEME_KEY, theme);
    }
  } catch {
    // ignore storage failures
  }
}

export function loadLang() {
  try {
    const stored = localStorage.getItem(LANG_KEY);
    if (stored === 'te' || stored === 'en' || stored === 'both') return stored;
  } catch {
    // ignore storage failures
  }
  return 'te';
}

export function saveLang(lang) {
  try {
    if (lang === 'te' || lang === 'en' || lang === 'both') {
      localStorage.setItem(LANG_KEY, lang);
    }
  } catch {
    // ignore storage failures
  }
}

export function computeStreaks(days) {
  const uniqueDates = Array.from(new Set(days.map((d) => d.done).filter(Boolean))).sort();
  if (!uniqueDates.length) return { current: 0, best: 0 };

  const dateSet = new Set(uniqueDates);
  let current = 0;
  const offset = dateSet.has(indiaDate(0)) ? 0 : 1;
  while (dateSet.has(indiaDate(current + offset))) current++;

  let best = 1;
  let run = 1;
  for (let i = 1; i < uniqueDates.length; i++) {
    const prev = Date.parse(uniqueDates[i - 1] + 'T00:00:00Z');
    const curr = Date.parse(uniqueDates[i] + 'T00:00:00Z');
    if (curr - prev === 86_400_000) {
      run++;
      if (run > best) best = run;
    } else {
      run = 1;
    }
  }
  return { current, best };
}
