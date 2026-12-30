/* Beast Job Tracker — vanilla JS, IndexedDB-backed with a localStorage fallback. */
(function () {
  'use strict';

  const LEGACY_KEY = 'beast-job-tracker.v1';
  const DB_NAME = 'beast-job-tracker';
  const DB_VERSION = 1;
  const STORE_NAME = 'jobs';
  const FALLBACK_MAX_FILE_BYTES = 500 * 1024;
  const PAGE_SIZE = 25;
  const CHART_PERIODS = 8;
  const PREVIEW_LIMIT = 9000;
  const DAY_MS = 86400000;
  const ANCHOR_DAY = Math.round(Date.UTC(2024, 0, 1) / DAY_MS); // Monday 2024-01-01
  const STATUSES = ['Applied', 'Interview', 'Offer', 'Rejected'];
  const STATUS_CLASS = { Applied: 'applied', Interview: 'interview', Offer: 'offer', Rejected: 'rejected' };
  const PERIOD_WORD = { weekly: 'week', fortnightly: 'fortnight', monthly: 'month' };
  const PERIOD_LABEL = { weekly: 'Weekly', fortnightly: 'Fortnightly', monthly: 'Monthly' };

  const $ = (id) => document.getElementById(id);

  const els = {
    todayLabel: $('todayLabel'),
    statTotal: $('statTotal'), statTotalSub: $('statTotalSub'),
    statInterviews: $('statInterviews'), statInterviewsSub: $('statInterviewsSub'),
    statOffers: $('statOffers'), statOffersSub: $('statOffersSub'),
    statRejectRate: $('statRejectRate'), statRejectSub: $('statRejectSub'),
    pipelineChart: $('pipelineChart'),
    periodChart: $('periodChart'),
    periodCount: $('periodCount'), periodUnit: $('periodUnit'), periodRange: $('periodRange'),
    periodPerDay: $('periodPerDay'), periodPerWorkday: $('periodPerWorkday'), periodAllTime: $('periodAllTime'),
    periodBtns: Array.prototype.slice.call(document.querySelectorAll('[data-period]')),
    jobCountBadge: $('jobCountBadge'),
    addJobBtn: $('addJobBtn'), addJobLabel: $('addJobLabel'),
    clearAllBtn: $('clearAllBtn'),
    formPanel: $('formPanel'), jobForm: $('jobForm'),
    formEyebrow: $('formEyebrow'), formTitle: $('formTitle'), formCloseBtn: $('formCloseBtn'),
    formError: $('formError'),
    jobTitle: $('jobTitle'), companyName: $('companyName'), dateApplied: $('dateApplied'),
    statusSelect: $('statusSelect'), jobLink: $('jobLink'),
    resumeUrl: $('resumeUrl'), coverUrl: $('coverUrl'), notes: $('notes'),
    resumeUploadBtn: $('resumeUploadBtn'), coverUploadBtn: $('coverUploadBtn'),
    resumeFileInput: $('resumeFileInput'), coverFileInput: $('coverFileInput'),
    resumeMeta: $('resumeMeta'), coverMeta: $('coverMeta'),
    saveJobBtn: $('saveJobBtn'), saveJobLabel: $('saveJobLabel'), cancelFormBtn: $('cancelFormBtn'),
    searchInput: $('searchInput'), filterStatus: $('filterStatus'),
    filterFrom: $('filterFrom'), filterTo: $('filterTo'), clearFiltersBtn: $('clearFiltersBtn'),
    jobList: $('jobList'), loadMoreBtn: $('loadMoreBtn'),
    exportScope: $('exportScope'), exportPreview: $('exportPreview'), exportPreviewCount: $('exportPreviewCount'),
    exportClipboard: $('exportClipboard'), exportWhatsapp: $('exportWhatsapp'),
    exportTxt: $('exportTxt'), exportCsv: $('exportCsv'), exportJson: $('exportJson'),
    toast: $('toast'),
    clearDialog: $('clearDialog'), clearDialogCount: $('clearDialogCount'),
    discardDialog: $('discardDialog'),
    storageUsage: $('storageUsage'), formHint: $('formHint')
  };

  /* ---------- State ---------- */

  let jobs = [];
  let editingId = null;
  let formFiles = { resume: null, cover: null };
  let periodView = 'weekly';
  let visibleCount = PAGE_SIZE;
  let searchTimer = null;
  let toastTimer = null;
  let toastCleanupTimer = null;
  let saveInFlight = false;
  let loadWarning = '';
  let opGeneration = 0;
  const blobUrls = new Map();
  let usedBlobKeys = null;
  const filters = { query: '', status: 'all', from: '', to: '' };

  const fmtToday = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  const fmtShort = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
  const fmtMedium = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  const fmtMonth = new Intl.DateTimeFormat('en-US', { month: 'short' });
  const fmtMonthYear = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' });

  /* ---------- Small helpers ---------- */

  function pad2(n) { return String(n).padStart(2, '0'); }
  function dayNum(d) { return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS); }
  function dateFromDayNum(n) {
    const u = new Date(n * DAY_MS);
    return new Date(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate());
  }
  function todayDate() { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); }
  function todayDayNum() { return dayNum(todayDate()); }
  function toISO(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function todayISO() { return toISO(todayDate()); }

  function parseISO(iso) {
    if (typeof iso !== 'string') return null;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    if (!m) return null;
    const y = Number(m[1]), mo = Number(m[2]), da = Number(m[3]);
    const d = new Date(y, mo - 1, da);
    if (d.getFullYear() !== y || d.getMonth() !== mo - 1 || d.getDate() !== da) return null;
    return d;
  }
  function isoDayNum(iso) {
    const d = parseISO(iso);
    return d ? dayNum(d) : null;
  }
  function formatDate(iso) {
    const d = parseISO(iso);
    return d ? fmtMedium.format(d) : String(iso || '');
  }

  function cleanText(value, max) {
    let s = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
    if (max && s.length > max) s = s.slice(0, max).trim();
    return s;
  }
  function cleanNotes(value) {
    return String(value == null ? '' : value)
      .replace(/\r\n?/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .split('\n')
      .map(function (line) { return line.replace(/\s+$/, ''); })
      .join('\n')
      .trim()
      .slice(0, 2000);
  }
  function singleLine(value) { return String(value == null ? '' : value).replace(/\s+/g, ' ').trim(); }
  function truncate(value, max) {
    const s = String(value == null ? '' : value);
    return s.length > max ? s.slice(0, max - 1).trimEnd() + '\u2026' : s;
  }
  function formatBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return Math.max(1, Math.round(n / 1024)) + ' KB';
    if (n < 1024 * 1024 * 1024) return (n / (1024 * 1024)).toFixed(1) + ' MB';
    return (n / (1024 * 1024 * 1024)).toFixed(1) + ' GB';
  }
  function displayUrl(url) {
    let text = String(url || '').replace(/^https?:\/\//i, '').replace(/^www\./i, '');
    return truncate(text, 34);
  }
  function hostOf(url) {
    try { return new URL(url).hostname.replace(/^www\./i, ''); } catch (e) { return ''; }
  }
  function newId() {
    return 'j' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }
  function stripSlash(url) {
    return String(url || '').replace(/\/+$/, '').toLowerCase();
  }

  /* ---------- DOM builders ---------- */

  function h(tag, props) {
    const node = document.createElement(tag);
    if (props) {
      Object.keys(props).forEach(function (key) {
        const value = props[key];
        if (value == null || value === false) return;
        if (key === 'class') node.className = value;
        else if (key === 'text') node.textContent = value;
        else if (key === 'style' && typeof value === 'object') Object.assign(node.style, value);
        else if (key.indexOf('on') === 0 && typeof value === 'function') node.addEventListener(key.slice(2), value);
        else node.setAttribute(key, value === true ? '' : String(value));
      });
    }
    for (let i = 2; i < arguments.length; i++) {
      appendChild(node, arguments[i]);
    }
    return node;
  }

  function appendChild(parent, child) {
    if (child == null || child === false) return;
    if (Array.isArray(child)) { child.forEach(function (c) { appendChild(parent, c); }); return; }
    parent.append(child.nodeType ? child : document.createTextNode(String(child)));
  }

  function icon(name, extraClass) {
    const span = document.createElement('span');
    span.className = 'icon' + (extraClass ? ' ' + extraClass : '');
    span.setAttribute('aria-hidden', 'true');
    span.innerHTML = '<svg viewBox="0 0 24 24" focusable="false"><use href="#i-' + name + '"></use></svg>';
    return span;
  }

  /* ---------- Toast ---------- */

  function hideToast() {
    clearTimeout(toastTimer);
    els.toast.classList.remove('is-visible');
    clearTimeout(toastCleanupTimer);
    toastCleanupTimer = setTimeout(function () {
      if (!els.toast.classList.contains('is-visible')) els.toast.textContent = '';
    }, 260);
  }

  function toast(message, options) {
    const opts = options || {};
    clearTimeout(toastTimer);
    clearTimeout(toastCleanupTimer);
    els.toast.textContent = '';
    els.toast.append(h('span', { class: 'toast__text', text: message }));
    if (opts.actionLabel && typeof opts.onAction === 'function') {
      els.toast.append(h('button', {
        type: 'button',
        class: 'toast__action',
        onclick: function () {
          clearTimeout(toastTimer);
          hideToast();
          opts.onAction();
        }
      }, icon('undo', 'icon--xs'), opts.actionLabel));
    }
    els.toast.classList.add('is-visible');
    toastTimer = setTimeout(hideToast, opts.duration || (opts.onAction ? 7000 : 3400));
  }

  /* ---------- Validation helpers ---------- */

  function normalizeLink(value) {
    const raw = String(value == null ? '' : value).trim();
    if (!raw) return { ok: true, value: '' };
    const candidate = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : 'https://' + raw;
    try {
      const u = new URL(candidate);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return { ok: false, value: '' };
      return { ok: true, value: u.href };
    } catch (e) {
      return { ok: false, value: '' };
    }
  }

  function duplicateKey(title, company, date) {
    return (singleLine(title) + '|' + singleLine(company) + '|' + date).toLowerCase();
  }

  function normalizeFile(f) {
    if (!f || typeof f !== 'object') return null;
    const name = cleanText(f.name, 180) || 'attachment';
    if (typeof Blob !== 'undefined' && f.blob instanceof Blob) {
      return {
        name: name,
        type: typeof f.type === 'string' && f.type ? f.type.slice(0, 120) : (f.blob.type || 'application/octet-stream'),
        size: f.blob.size || Number(f.size) || 0,
        blob: f.blob
      };
    }
    if (typeof f.data === 'string' && f.data.indexOf('data:') === 0) {
      if (f.data.length > Math.ceil(FALLBACK_MAX_FILE_BYTES * 1.4) + 2048) return null;
      return {
        name: name,
        type: typeof f.type === 'string' ? f.type.slice(0, 100) : '',
        size: Number(f.size) || 0,
        data: f.data
      };
    }
    return null;
  }

  function normalizeJob(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const title = cleanText(raw.title, 120);
    const company = cleanText(raw.company, 120);
    const date = typeof raw.date === 'string' && parseISO(raw.date) ? raw.date : '';
    if (!title || !company || !date) return null;
    const link = normalizeLink(raw.link || '');
    const resumeUrl = normalizeLink(raw.resumeUrl || '');
    const coverUrl = normalizeLink(raw.coverUrl || '');
    const createdAt = Number(raw.createdAt) || Date.now();
    return {
      id: typeof raw.id === 'string' && raw.id ? raw.id : newId(),
      title: title,
      company: company,
      date: date,
      status: STATUSES.indexOf(raw.status) >= 0 ? raw.status : 'Applied',
      link: link.ok ? link.value : '',
      resumeUrl: resumeUrl.ok ? resumeUrl.value : '',
      coverUrl: coverUrl.ok ? coverUrl.value : '',
      resumeFile: normalizeFile(raw.resumeFile),
      coverFile: normalizeFile(raw.coverFile),
      notes: cleanNotes(raw.notes || ''),
      createdAt: createdAt,
      updatedAt: Number(raw.updatedAt) || createdAt
    };
  }

  function cloneFile(f) {
    if (!f) return null;
    return f.blob
      ? { name: f.name, type: f.type, size: f.size, blob: f.blob }
      : { name: f.name, type: f.type, size: f.size, data: f.data };
  }

  /* ---------- Storage: IndexedDB, with a localStorage fallback ---------- */

  const storage = { mode: 'local', db: null };

  function initStorage() {
    return new Promise(function (resolve) {
      if (!('indexedDB' in window)) { storage.mode = 'local'; resolve(); return; }
      let req;
      try {
        req = window.indexedDB.open(DB_NAME, DB_VERSION);
      } catch (e) {
        storage.mode = 'local';
        resolve();
        return;
      }
      req.onupgradeneeded = function () {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      };
      req.onsuccess = function () {
        storage.db = req.result;
        storage.mode = 'idb';
        storage.db.onversionchange = function () { try { storage.db.close(); } catch (e) {} };
        resolve();
      };
      req.onerror = function () { storage.mode = 'local'; resolve(); };
      req.onblocked = function () { storage.mode = 'local'; resolve(); };
    });
  }

  function idbRun(mode, work) {
    return new Promise(function (resolve, reject) {
      let tx;
      try {
        tx = storage.db.transaction(STORE_NAME, mode);
      } catch (e) {
        reject(e);
        return;
      }
      let result;
      tx.oncomplete = function () { resolve(result); };
      tx.onerror = function () { reject(tx.error || new Error('Storage transaction failed')); };
      tx.onabort = function () { reject(tx.error || new Error('Storage transaction aborted')); };
      try {
        work(tx.objectStore(STORE_NAME), function (value) { result = value; });
      } catch (e) {
        try { tx.abort(); } catch (e2) {}
        reject(e);
      }
    });
  }

  function readLocalJobs() {
    try {
      const raw = window.localStorage.getItem(LEGACY_KEY);
      if (!raw) return [];
      const data = JSON.parse(raw);
      return Array.isArray(data) ? data : (data && Array.isArray(data.jobs) ? data.jobs : []);
    } catch (e) {
      return [];
    }
  }

  function writeLocalJobs() {
    try {
      window.localStorage.setItem(LEGACY_KEY, JSON.stringify({ version: 1, jobs: jobs }));
      return true;
    } catch (e) {
      return false;
    }
  }

  function dataUrlToBlob(dataUrl) {
    const comma = dataUrl.indexOf(',');
    if (comma < 0) return null;
    const head = dataUrl.slice(0, comma);
    const body = dataUrl.slice(comma + 1);
    const mimeMatch = /^data:([^;,]*)/i.exec(head);
    try {
      const text = head.indexOf(';base64') >= 0 ? atob(body) : decodeURIComponent(body);
      const bytes = new Uint8Array(text.length);
      for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i) & 0xff;
      return new Blob([bytes], { type: (mimeMatch && mimeMatch[1]) || 'application/octet-stream' });
    } catch (e) {
      return null;
    }
  }

  function fileToBlob(file) {
    if (!file) return null;
    if (file.blob) return file;
    if (!file.data) return null;
    const blob = dataUrlToBlob(file.data);
    if (!blob) return null;
    return { name: file.name, type: file.type || blob.type || '', size: blob.size || file.size || 0, blob: blob };
  }

  function normalizeJobList(list) {
    const seen = {};
    const out = [];
    (Array.isArray(list) ? list : []).forEach(function (item) {
      const job = normalizeJob(item);
      if (!job) return;
      if (seen[job.id]) job.id = newId();
      seen[job.id] = true;
      out.push(job);
    });
    return out;
  }

  async function migrateLegacyJobs(existingIds) {
    const raw = readLocalJobs();
    if (!raw.length) return [];
    const used = {};
    Object.keys(existingIds).forEach(function (id) { used[id] = true; });
    const moved = [];
    raw.forEach(function (item) {
      const job = normalizeJob(item);
      if (!job || existingIds[job.id]) return;
      if (used[job.id]) job.id = newId();
      used[job.id] = true;
      job.resumeFile = fileToBlob(job.resumeFile);
      job.coverFile = fileToBlob(job.coverFile);
      moved.push(job);
    });
    if (!moved.length) {
      try { window.localStorage.removeItem(LEGACY_KEY); } catch (e) {}
      return [];
    }
    try {
      await idbRun('readwrite', function (store) {
        moved.forEach(function (job) { store.put(job); });
      });
    } catch (e) {
      loadWarning = 'Could not move old jobs into the larger storage yet. They are shown for this session and stay in basic storage; reload to try again.';
      return moved;
    }
    try { window.localStorage.removeItem(LEGACY_KEY); } catch (e) {}
    return moved;
  }

  async function loadJobs() {
    if (storage.mode !== 'idb') return normalizeJobList(readLocalJobs());
    let stored = [];
    try {
      stored = await idbRun('readonly', function (store, setResult) {
        const req = store.getAll();
        req.onsuccess = function () { setResult(Array.isArray(req.result) ? req.result : []); };
      });
    } catch (e) {
      loadWarning = 'Saved jobs could not be loaded from browser storage.';
      stored = [];
    }
    const existing = {};
    stored.forEach(function (item) { if (item && typeof item.id === 'string') existing[item.id] = true; });
    const moved = await migrateLegacyJobs(existing);
    return normalizeJobList(stored.concat(moved));
  }

  async function storePut(job) {
    if (storage.mode !== 'idb') return writeLocalJobs();
    try {
      await idbRun('readwrite', function (store) { store.put(job); });
      return true;
    } catch (e) {
      return false;
    }
  }

  function removeLocalJob(id) {
    try {
      const raw = readLocalJobs();
      const next = raw.filter(function (item) { return !(item && item.id === id); });
      if (next.length === raw.length) return;
      window.localStorage.setItem(LEGACY_KEY, JSON.stringify({ version: 1, jobs: next }));
    } catch (e) {}
  }

  async function storeRemove(id) {
    if (storage.mode !== 'idb') return writeLocalJobs();
    try {
      await idbRun('readwrite', function (store) { store.delete(id); });
    } catch (e) {
      return false;
    }
    if (readLocalJobs().length) removeLocalJob(id);
    return true;
  }

  async function storeClear() {
    if (storage.mode !== 'idb') return writeLocalJobs();
    try {
      await idbRun('readwrite', function (store) { store.clear(); });
      return true;
    } catch (e) {
      return false;
    }
  }

  async function refreshStorageUsage() {
    if (els.formHint) {
      els.formHint.textContent = storage.mode === 'idb'
        ? 'Fields marked * are required. Uploaded files stay in this browser, with no fixed size limit.'
        : 'Fields marked * are required. Basic storage is active here, so uploaded files are limited to ' + formatBytes(FALLBACK_MAX_FILE_BYTES) + '; paste links for larger files.';
    }
    if (!els.storageUsage) return;
    if (storage.mode !== 'idb') {
      els.storageUsage.textContent = 'Basic browser storage is active here (about 5 MB total, 500 KB per file).';
      return;
    }
    if (navigator.storage && typeof navigator.storage.estimate === 'function') {
      try {
        const est = await navigator.storage.estimate();
        if (est && est.quota > 0 && typeof est.usage === 'number') {
          els.storageUsage.textContent = 'Storage used: ' + formatBytes(est.usage) + ' of about ' + formatBytes(est.quota) + ' available in this browser.';
          return;
        }
      } catch (e) {}
    }
    els.storageUsage.textContent = 'Stored in this browser with IndexedDB, limited only by your browser and device.';
  }

  /* ---------- Periods ---------- */

  function periodKeyForDay(dayN, view) {
    if (view === 'monthly') {
      const d = dateFromDayNum(dayN);
      return d.getFullYear() * 12 + d.getMonth();
    }
    const len = view === 'weekly' ? 7 : 14;
    return Math.floor((dayN - ANCHOR_DAY) / len);
  }

  function periodByKey(key, view) {
    if (view === 'monthly') {
      const year = Math.floor(key / 12);
      const month = ((key % 12) + 12) % 12;
      const start = new Date(year, month, 1);
      const end = new Date(year, month + 1, 0);
      return { key: key, startDay: dayNum(start), endDay: dayNum(end), start: start, end: end };
    }
    const len = view === 'weekly' ? 7 : 14;
    const startDay = ANCHOR_DAY + key * len;
    return {
      key: key,
      startDay: startDay,
      endDay: startDay + len - 1,
      start: dateFromDayNum(startDay),
      end: dateFromDayNum(startDay + len - 1)
    };
  }

  function periodRangeLabel(p) {
    const sameYear = p.start.getFullYear() === p.end.getFullYear();
    if (p.start.getMonth() === p.end.getMonth() && sameYear && p.start.getDate() === 1 && p.end.getDate() >= 28) {
      return fmtMonthYear.format(p.start);
    }
    if (sameYear) return fmtShort.format(p.start) + ' \u2013 ' + fmtShort.format(p.end) + ', ' + p.end.getFullYear();
    return fmtMedium.format(p.start) + ' \u2013 ' + fmtMedium.format(p.end);
  }

  /* ---------- Filtering & sorting ---------- */

  function sortedJobs(list) {
    return list.slice().sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      return (b.createdAt || 0) - (a.createdAt || 0);
    });
  }

  function anyFilterActive() {
    return !!(filters.query.trim() || filters.status !== 'all' || filters.from || filters.to);
  }

  function filteredJobs() {
    const q = filters.query.trim().toLowerCase();
    const fromN = filters.from ? isoDayNum(filters.from) : null;
    const toN = filters.to ? isoDayNum(filters.to) : null;
    const out = jobs.filter(function (job) {
      if (filters.status !== 'all' && job.status !== filters.status) return false;
      if (fromN != null || toN != null) {
        const n = isoDayNum(job.date);
        if (n == null) return false;
        if (fromN != null && n < fromN) return false;
        if (toN != null && n > toN) return false;
      }
      if (q) {
        const hay = (job.title + ' ' + job.company + ' ' + job.status).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
    return sortedJobs(out);
  }

  /* ---------- Rendering: dashboard ---------- */

  function renderStats() {
    const total = jobs.length;
    const counts = { Applied: 0, Interview: 0, Offer: 0, Rejected: 0 };
    jobs.forEach(function (job) { counts[job.status] += 1; });
    const pct = function (n) { return total ? Math.round((n / total) * 100) : 0; };

    els.statTotal.textContent = String(total);
    els.statTotalSub.textContent = total ? 'Applications in your log' : 'No applications logged yet';
    els.statInterviews.textContent = String(counts.Interview);
    els.statInterviewsSub.textContent = pct(counts.Interview) + '% of all applications';
    els.statOffers.textContent = String(counts.Offer);
    els.statOffersSub.textContent = pct(counts.Offer) + '% of all applications';
    els.statRejectRate.textContent = pct(counts.Rejected) + '%';
    els.statRejectSub.textContent = counts.Rejected + ' rejected of ' + total;

    const wrap = els.pipelineChart;
    wrap.textContent = '';
    STATUSES.forEach(function (status) {
      const n = counts[status];
      const share = total ? Math.round((n / total) * 100) : 0;
      const width = total && n ? Math.max(4, Math.round((n / total) * 100)) : 0;
      const cls = STATUS_CLASS[status];
      wrap.append(h('div', { class: 'pipe__row' },
        h('span', { class: 'pipe__label' }, h('span', { class: 'dot dot--' + cls, 'aria-hidden': 'true' }), status),
        h('div', { class: 'pipe__track', 'aria-hidden': 'true' },
          h('div', { class: 'pipe__fill pipe__fill--' + cls, style: width ? { width: width + '%' } : null })),
        h('span', { class: 'pipe__count' }, h('strong', { text: String(n) }), h('small', { text: share + '%' }))
      ));
    });
    if (!total) {
      wrap.append(h('p', { class: 'pipe__empty', text: 'Log your first job to see how your pipeline fills up.' }));
    }
  }

  function renderPeriod() {
    const today = todayDayNum();
    const view = periodView;
    const word = PERIOD_WORD[view];
    const curKey = periodKeyForDay(today, view);
    const cur = periodByKey(curKey, view);

    const counts = new Map();
    jobs.forEach(function (job) {
      const n = isoDayNum(job.date);
      if (n == null) return;
      const k = periodKeyForDay(n, view);
      counts.set(k, (counts.get(k) || 0) + 1);
    });

    const curCount = counts.get(curKey) || 0;
    els.periodCount.textContent = String(curCount);
    els.periodUnit.textContent = curCount === 1 ? 'application this ' + word : 'applications this ' + word;
    els.periodRange.textContent = 'This ' + word + ' \u00b7 ' + periodRangeLabel(cur);

    const endDay = Math.min(today, cur.endDay);
    const elapsedDays = Math.max(1, endDay - cur.startDay + 1);
    let workdays = 0;
    for (let d = cur.startDay; d <= endDay; d++) {
      const wd = dateFromDayNum(d).getDay();
      if (wd >= 1 && wd <= 5) workdays += 1;
    }
    els.periodPerDay.textContent = (curCount / elapsedDays).toFixed(1);
    els.periodPerWorkday.textContent = (curCount / Math.max(1, workdays)).toFixed(1);
    els.periodAllTime.textContent = String(jobs.length);

    const chart = els.periodChart;
    chart.textContent = '';
    const cols = [];
    let maxCount = 0;
    for (let i = CHART_PERIODS - 1; i >= 0; i--) {
      const key = curKey - i;
      const p = periodByKey(key, view);
      const count = counts.get(key) || 0;
      if (count > maxCount) maxCount = count;
      cols.push({ p: p, count: count, current: i === 0 });
    }
    const scaleMax = Math.max(1, maxCount);
    const spoken = [];
    cols.forEach(function (c) {
      const rangeText = periodRangeLabel(c.p);
      const labelLong = view === 'monthly' ? fmtMonth.format(c.p.start) : fmtShort.format(c.p.start);
      const labelShort = view === 'monthly' ? labelLong : pad2(c.p.start.getMonth() + 1) + '/' + c.p.start.getDate();
      const label = labelLong;
      const pct = c.count ? Math.max(6, Math.round((c.count / scaleMax) * 100)) : 0;
      const fill = h('div', {
        class: 'pbar__fill' + (c.current ? ' is-current' : '') + (c.count ? '' : ' is-zero'),
        style: pct ? { height: pct + '%' } : null
      });
      chart.append(h('div', {
        class: 'pbar' + (c.current ? ' is-current' : ''),
        title: rangeText + ': ' + c.count + (c.count === 1 ? ' application' : ' applications')
      },
        h('span', { class: 'pbar__val' + (c.count ? '' : ' is-zero'), text: String(c.count), 'aria-hidden': 'true' }),
        h('div', { class: 'pbar__track', 'aria-hidden': 'true' }, fill),
        h('span', { class: 'pbar__label', 'aria-hidden': 'true' },
          h('span', { class: 'pbar__label-long', text: labelLong }),
          h('span', { class: 'pbar__label-short', text: labelShort })
        )
      ));
      spoken.push(label + ': ' + c.count);
    });
    chart.setAttribute('aria-label', PERIOD_LABEL[view] + ' applications for the last ' + CHART_PERIODS + ' periods (oldest first): ' +
      spoken.join(', ') + '. Current ' + word + ': ' + curCount + '.');
  }

  /* ---------- Rendering: job list ---------- */

  function attachmentValue(file, url) {
    if (file && file.name) return file.name;
    if (url) return url;
    return '';
  }
  function attachmentLabel(file, url) {
    return attachmentValue(file, url) || 'None';
  }

  function fileHref(job, kind, file) {
    if (file.data) return file.data;
    const key = job.id + ':' + kind;
    let entry = blobUrls.get(key);
    if (!entry || entry.blob !== file.blob) {
      if (entry) URL.revokeObjectURL(entry.url);
      entry = { blob: file.blob, url: URL.createObjectURL(file.blob) };
      blobUrls.set(key, entry);
    }
    if (usedBlobKeys) usedBlobKeys.add(key);
    return entry.url;
  }

  function pruneBlobUrls() {
    blobUrls.forEach(function (entry, key) {
      if (!usedBlobKeys || !usedBlobKeys.has(key)) {
        URL.revokeObjectURL(entry.url);
        blobUrls.delete(key);
      }
    });
    usedBlobKeys = null;
  }

  function fileChip(label, href, name) {
    return h('a', {
      class: 'chip', href: href, download: name,
      title: 'Download ' + name + ' (' + label + ')'
    }, icon('clip', 'icon--xs'), h('span', { class: 'chip__sub', text: label }), h('span', { class: 'chip__strong', text: name }));
  }

  function urlChip(label, url) {
    return h('a', {
      class: 'chip', href: url, target: '_blank', rel: 'noopener noreferrer',
      title: label + ': ' + url
    }, icon('link', 'icon--xs'), h('span', { class: 'chip__sub', text: label }), h('span', { class: 'chip__strong', text: displayUrl(url) }));
  }

  function buildJobCard(job) {
    const cls = STATUS_CLASS[job.status] || 'applied';
    const chips = [];

    if (job.link) {
      const host = hostOf(job.link);
      chips.push(h('a', {
        class: 'chip', href: job.link, target: '_blank', rel: 'noopener noreferrer', title: job.link
      }, icon('external', 'icon--xs'), 'Job post', host ? h('span', { class: 'chip__sub', text: host }) : null));
    }
    if (job.resumeFile) {
      chips.push(fileChip('Resume', fileHref(job, 'resume', job.resumeFile), job.resumeFile.name));
    } else if (job.resumeUrl) {
      chips.push(urlChip('Resume', job.resumeUrl));
    }
    if (job.coverFile) {
      chips.push(fileChip('Cover letter', fileHref(job, 'cover', job.coverFile), job.coverFile.name));
    } else if (job.coverUrl) {
      chips.push(urlChip('Cover letter', job.coverUrl));
    }

    const actions = h('div', { class: 'job-card__actions' },
      h('button', {
        type: 'button', class: 'icon-btn', title: 'Edit job',
        'aria-label': 'Edit ' + job.title + ' at ' + job.company,
        onclick: function () { startEdit(job.id); }
      }, icon('pencil', 'icon--sm')),
      h('button', {
        type: 'button', class: 'icon-btn icon-btn--danger', title: 'Delete job',
        'aria-label': 'Delete ' + job.title + ' at ' + job.company,
        onclick: function () { deleteJob(job.id); }
      }, icon('trash', 'icon--sm'))
    );

    return h('article', { class: 'job-card job-card--' + cls, 'data-job-id': job.id },
      h('div', { class: 'job-card__bar', 'aria-hidden': 'true' }),
      h('div', { class: 'job-card__body' },
        h('div', { class: 'job-card__row' },
          h('span', { class: 'pill' }, h('span', { class: 'dot dot--' + cls, 'aria-hidden': 'true' }), job.status),
          h('time', { class: 'job-card__date', datetime: job.date, text: formatDate(job.date) }),
          actions
        ),
        h('h3', { class: 'job-card__title', text: job.title }),
        h('p', { class: 'job-card__company', text: job.company }),
        chips.length ? h('div', { class: 'job-card__chips' }, chips) : null,
        job.notes ? h('p', { class: 'job-card__notes', text: job.notes }) : null
      )
    );
  }

  function renderJobs() {
    const listEl = els.jobList;
    listEl.textContent = '';
    usedBlobKeys = new Set();
    const active = anyFilterActive();
    const filtered = filteredJobs();

    els.clearFiltersBtn.hidden = !active;
    if (active) {
      els.jobCountBadge.textContent = filtered.length + ' of ' + jobs.length + (jobs.length === 1 ? ' job' : ' jobs');
    } else {
      els.jobCountBadge.textContent = jobs.length + (jobs.length === 1 ? ' job' : ' jobs');
    }

    if (!filtered.length) {
      const reversed = filters.from && filters.to && filters.from > filters.to;
      let title = 'Your job log is empty';
      let text = 'Select Add Job to log an application. You can fill in details now or come back to them later.';
      if (jobs.length) {
        title = reversed ? 'The date range is reversed' : 'No jobs match these filters';
        text = reversed
          ? 'The From date is after the To date. Swap them or clear the filters to see your jobs.'
          : 'Try a different search, widen the date range, or clear the filters.';
      }
      const box = h('div', { class: 'empty' },
        h('span', { class: 'empty__icon' }, icon('inbox', 'icon--lg')),
        h('h3', { class: 'empty__title', text: title }),
        h('p', { class: 'empty__text', text: text })
      );
      if (jobs.length) {
        box.append(h('button', { type: 'button', class: 'btn btn--ghost btn--small', onclick: clearFilters }, 'Clear filters'));
      } else {
        box.append(h('button', { type: 'button', class: 'btn btn--primary', onclick: openFormForNew }, icon('plus', 'icon--sm'), 'Add Job'));
      }
      listEl.append(box);
      els.loadMoreBtn.hidden = true;
      pruneBlobUrls();
      return;
    }

    const slice = filtered.slice(0, visibleCount);
    const frag = document.createDocumentFragment();
    slice.forEach(function (job) { frag.append(buildJobCard(job)); });
    listEl.append(frag);
    pruneBlobUrls();

    const rest = filtered.length - slice.length;
    els.loadMoreBtn.hidden = rest <= 0;
    if (rest > 0) {
      els.loadMoreBtn.textContent = 'Show ' + Math.min(rest, PAGE_SIZE) + ' more (' + rest + ' remaining)';
    }
  }

  /* ---------- Form ---------- */

  function showFormError(message, field) {
    els.formError.textContent = message;
    els.formError.hidden = false;
    if (field) {
      field.setAttribute('aria-invalid', 'true');
      field.focus();
    }
  }
  function hideFormError() {
    els.formError.hidden = true;
    els.formError.textContent = '';
  }
  function clearInvalidMarks() {
    [els.jobTitle, els.companyName, els.dateApplied, els.jobLink, els.resumeUrl, els.coverUrl].forEach(function (f) {
      f.removeAttribute('aria-invalid');
    });
  }

  function setFormOpen(open) {
    els.formPanel.hidden = !open;
    els.addJobBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    els.addJobLabel.textContent = open ? 'Close form' : 'Add Job';
    const use = els.addJobBtn.querySelector('use');
    if (use) use.setAttribute('href', open ? '#i-x' : '#i-plus');
    els.addJobBtn.classList.toggle('btn--primary', !open);
    els.addJobBtn.classList.toggle('btn--ghost', open);
  }

  function setFormMode(isEdit) {
    els.formEyebrow.textContent = isEdit ? 'Editing entry' : 'New entry';
    els.formTitle.textContent = isEdit ? 'Update job application' : 'Log a job application';
    els.saveJobLabel.textContent = isEdit ? 'Save changes' : 'Save job';
    const use = els.saveJobBtn.querySelector('use');
    if (use) use.setAttribute('href', isEdit ? '#i-check' : '#i-plus');
  }

  function renderAttachMeta(kind) {
    const meta = kind === 'resume' ? els.resumeMeta : els.coverMeta;
    const file = formFiles[kind];
    meta.textContent = '';
    if (!file) {
      meta.append(h('span', { class: 'attach__hint', text: 'No file attached. Paste a link, or upload a file' + (storage.mode === 'idb' ? '.' : ' up to ' + formatBytes(FALLBACK_MAX_FILE_BYTES) + '.') }));
      return;
    }
    meta.append(h('span', { class: 'file-chip' },
      icon('clip', 'icon--xs'),
      h('span', { class: 'file-chip__name', text: file.name, title: file.name + ' \u00b7 ' + formatBytes(file.size) }),
      h('button', {
        type: 'button', class: 'file-chip__remove',
        'aria-label': 'Remove attached file ' + file.name, title: 'Remove file',
        onclick: function () { formFiles[kind] = null; renderAttachMeta(kind); }
      }, icon('x', 'icon--xs'))
    ));
  }

  function resetFormFields() {
    els.jobForm.reset();
    els.dateApplied.value = todayISO();
    els.statusSelect.value = 'Applied';
    formFiles.resume = null;
    formFiles.cover = null;
    renderAttachMeta('resume');
    renderAttachMeta('cover');
    clearInvalidMarks();
    hideFormError();
  }

  function openFormForNew() {
    editingId = null;
    resetFormFields();
    setFormMode(false);
    setFormOpen(true);
    els.formPanel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    els.jobTitle.focus({ preventScroll: true });
  }

  function closeForm(refocus) {
    const wasOpen = !els.formPanel.hidden;
    editingId = null;
    if (wasOpen) {
      setFormOpen(false);
      resetFormFields();
      setFormMode(false);
    } else {
      hideFormError();
    }
    if (refocus !== false) els.addJobBtn.focus();
  }

  function sameFile(a, b) {
    if (!a && !b) return true;
    if (!a || !b) return false;
    return a.name === b.name && a.size === b.size && a.blob === b.blob && a.data === b.data;
  }

  function formIsDirty() {
    if (editingId) {
      const job = jobs.find(function (j) { return j.id === editingId; });
      if (!job) return false;
      return (
        cleanText(els.jobTitle.value, 120) !== job.title ||
        cleanText(els.companyName.value, 120) !== job.company ||
        els.dateApplied.value !== job.date ||
        els.statusSelect.value !== job.status ||
        singleLine(els.jobLink.value) !== (job.link || '') ||
        singleLine(els.resumeUrl.value) !== (job.resumeUrl || '') ||
        singleLine(els.coverUrl.value) !== (job.coverUrl || '') ||
        cleanNotes(els.notes.value) !== job.notes ||
        !sameFile(formFiles.resume, job.resumeFile) ||
        !sameFile(formFiles.cover, job.coverFile)
      );
    }
    if (els.dateApplied.value !== todayISO()) return true;
    if (els.statusSelect.value !== 'Applied') return true;
    return !!(
      cleanText(els.jobTitle.value, 120) ||
      cleanText(els.companyName.value, 120) ||
      cleanText(els.jobLink.value) ||
      cleanText(els.resumeUrl.value) ||
      cleanText(els.coverUrl.value) ||
      cleanNotes(els.notes.value) ||
      formFiles.resume ||
      formFiles.cover
    );
  }

  function openDiscardDialog() {
    els.discardDialog.returnValue = '';
    if (typeof els.discardDialog.showModal === 'function') {
      els.discardDialog.showModal();
    } else if (window.confirm('Discard this unsaved job entry?')) {
      closeForm(true);
    }
  }

  function requestCloseForm() {
    if (saveInFlight || els.formPanel.hidden) return;
    if (!formIsDirty()) {
      closeForm(true);
      return;
    }
    openDiscardDialog();
  }

  function onDiscardDialogClose() {
    if (els.discardDialog.returnValue === 'discard') {
      closeForm(true);
      return;
    }
    setTimeout(function () {
      if (!els.formPanel.hidden && !els.formPanel.contains(document.activeElement)) {
        els.jobTitle.focus({ preventScroll: true });
      }
    }, 0);
  }

  function toggleAddForm() {
    if (!els.formPanel.hidden) requestCloseForm();
    else openFormForNew();
  }

  function startEdit(id) {
    const job = jobs.find(function (j) { return j.id === id; });
    if (!job) return;
    editingId = id;
    hideFormError();
    clearInvalidMarks();
    setFormMode(true);
    if (els.formPanel.hidden) setFormOpen(true);
    els.jobTitle.value = job.title;
    els.companyName.value = job.company;
    els.dateApplied.value = job.date;
    els.statusSelect.value = job.status;
    els.jobLink.value = job.link || '';
    els.resumeUrl.value = job.resumeUrl || '';
    els.coverUrl.value = job.coverUrl || '';
    els.notes.value = job.notes || '';
    formFiles.resume = cloneFile(job.resumeFile);
    formFiles.cover = cloneFile(job.coverFile);
    renderAttachMeta('resume');
    renderAttachMeta('cover');
    els.formPanel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    els.jobTitle.focus({ preventScroll: true });
  }

  function pickFile(kind) {
    const input = kind === 'resume' ? els.resumeFileInput : els.coverFileInput;
    input.value = '';
    input.click();
  }

  function handleFilePicked(kind, input) {
    const file = input.files && input.files[0];
    if (!file) return;
    if (file.size === 0) {
      toast('That file is empty. Pick another file.');
      input.value = '';
      return;
    }
    const name = truncate(singleLine(file.name), 160) || 'attachment';
    if (storage.mode === 'idb') {
      formFiles[kind] = { name: name, type: file.type || 'application/octet-stream', size: file.size, blob: file };
      renderAttachMeta(kind);
      toast('Attached "' + truncate(file.name, 40) + '" (' + formatBytes(file.size) + ').');
      input.value = '';
      return;
    }
    if (file.size > FALLBACK_MAX_FILE_BYTES) {
      toast('"' + truncate(file.name, 30) + '" is too large for basic storage (' + formatBytes(FALLBACK_MAX_FILE_BYTES) + ' max). Paste a link instead.', { duration: 5200 });
      input.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = function () {
      formFiles[kind] = {
        name: name,
        type: file.type || 'application/octet-stream',
        size: file.size,
        data: String(reader.result)
      };
      renderAttachMeta(kind);
      toast('Attached "' + truncate(file.name, 40) + '" (' + formatBytes(file.size) + ').');
    };
    reader.onerror = function () {
      toast('Could not read that file. Try again.');
    };
    reader.readAsDataURL(file);
    input.value = '';
  }

  function setSaving(on) {
    saveInFlight = !!on;
    const controls = els.jobForm.querySelectorAll('button, input, select, textarea');
    for (let i = 0; i < controls.length; i++) controls[i].disabled = !!on;
    els.addJobBtn.disabled = !!on;
    els.jobForm.setAttribute('aria-busy', on ? 'true' : 'false');
    els.saveJobLabel.textContent = on ? 'Saving\u2026' : (editingId ? 'Save changes' : 'Save job');
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (saveInFlight) return;
    hideFormError();
    clearInvalidMarks();

    const title = cleanText(els.jobTitle.value, 120);
    const company = cleanText(els.companyName.value, 120);
    const date = els.dateApplied.value;
    const status = STATUSES.indexOf(els.statusSelect.value) >= 0 ? els.statusSelect.value : 'Applied';
    const notes = cleanNotes(els.notes.value);
    const linkRes = normalizeLink(els.jobLink.value);
    const resumeRes = normalizeLink(els.resumeUrl.value);
    const coverRes = normalizeLink(els.coverUrl.value);

    if (!title) { showFormError('Enter a job title.', els.jobTitle); return; }
    if (!company) { showFormError('Enter the company name.', els.companyName); return; }
    if (!parseISO(date)) { showFormError('Enter a valid date applied (YYYY-MM-DD).', els.dateApplied); return; }
    if (!linkRes.ok) { showFormError('Job post link must be a valid web address (http or https).', els.jobLink); return; }
    if (!resumeRes.ok) { showFormError('Resume link must be a valid web address (http or https).', els.resumeUrl); return; }
    if (!coverRes.ok) { showFormError('Cover letter link must be a valid web address (http or https).', els.coverUrl); return; }

    const key = duplicateKey(title, company, date);
    let duplicate = null;
    let duplicateByLink = false;
    for (let i = 0; i < jobs.length; i++) {
      const j = jobs[i];
      if (j.id === editingId) continue;
      const sameKey = duplicateKey(j.title, j.company, j.date) === key;
      const sameLink = !!(linkRes.value && j.link && stripSlash(j.link) === stripSlash(linkRes.value));
      if (sameKey || sameLink) {
        duplicate = j;
        duplicateByLink = sameLink && !sameKey;
        break;
      }
    }
    if (duplicate) {
      showFormError(
        duplicateByLink
          ? 'A job with this post link is already logged.'
          : 'This job is already logged (same title, company, and date).',
        els.jobTitle
      );
      return;
    }

    const now = Date.now();
    const payload = {
      title: title,
      company: company,
      date: date,
      status: status,
      link: linkRes.value,
      resumeUrl: resumeRes.value,
      resumeFile: cloneFile(formFiles.resume),
      coverUrl: coverRes.value,
      coverFile: cloneFile(formFiles.cover),
      notes: notes,
      updatedAt: now
    };

    if (editingId) {
      const idx = jobs.findIndex(function (j) { return j.id === editingId; });
      if (idx >= 0) {
        const updated = Object.assign({}, jobs[idx], payload);
        jobs[idx] = updated;
        setSaving(true);
        const saved = await storePut(updated);
        setSaving(false);
        editingId = null;
        closeForm(false);
        renderAll();
        refreshStorageUsage();
        els.addJobBtn.focus();
        if (saved) {
          toast('Changes saved for "' + truncate(title, 36) + '".');
        } else {
          toast('Browser storage is full or blocked: your changes are kept in this view only and will be lost when the tab closes.', { duration: 7000 });
        }
        return;
      }
      editingId = null;
      setFormMode(false);
    }

    const job = Object.assign({ id: newId(), createdAt: now }, payload);
    jobs.push(job);
    setSaving(true);
    const saved = await storePut(job);
    setSaving(false);
    renderAll();
    refreshStorageUsage();
    resetFormFields();
    els.jobTitle.focus();
    if (saved) {
      toast('Saved "' + truncate(job.title, 36) + '" at ' + truncate(job.company, 26) + '. Add another or close the form.');
    } else {
      toast('Kept in this tab only: browser storage is full or blocked, so this job will be lost when the tab closes. Edit it to remove the attached file, or delete old jobs, then save again.', { duration: 8000 });
    }
  }

  /* ---------- Delete / clear ---------- */

  function focusAfterDelete(index) {
    const btns = els.jobList.querySelectorAll('.job-card button[title="Delete job"]');
    if (btns.length) {
      btns[Math.min(Math.max(index, 0), btns.length - 1)].focus();
      return;
    }
    const emptyBtn = els.jobList.querySelector('.empty button');
    if (emptyBtn) emptyBtn.focus();
    else els.addJobBtn.focus();
  }

  function focusCardAction(jobId, actionTitle) {
    const cards = els.jobList.querySelectorAll('.job-card');
    for (let i = 0; i < cards.length; i++) {
      if (cards[i].getAttribute('data-job-id') === jobId) {
        const btn = cards[i].querySelector('button[title="' + actionTitle + '"]');
        if (btn) { btn.focus(); return; }
      }
    }
    els.addJobBtn.focus();
  }

  async function deleteJob(id) {
    const idx = jobs.findIndex(function (j) { return j.id === id; });
    if (idx < 0) return;
    if (editingId === id) closeForm(false);
    const removed = jobs.splice(idx, 1)[0];
    const saved = await storeRemove(id);
    renderAll();
    refreshStorageUsage();
    focusAfterDelete(idx);
    const gen = opGeneration;
    const undo = async function () {
      if (gen !== opGeneration) return;
      jobs.splice(Math.min(idx, jobs.length), 0, removed);
      const ok = await storePut(removed);
      if (gen !== opGeneration) return;
      renderAll();
      refreshStorageUsage();
      focusCardAction(removed.id, 'Edit job');
      if (ok) toast('Restored "' + truncate(removed.title, 36) + '".');
      else toast('Restored in this view only: browser storage is full or blocked. It will be lost when the tab closes.', { duration: 6500 });
    };
    if (saved) {
      toast('Deleted "' + truncate(removed.title, 34) + '" at ' + truncate(removed.company, 22) + '.', {
        actionLabel: 'Undo', duration: 8000, onAction: undo
      });
    } else {
      toast('Removed from this view only: browser storage is full or blocked, so the job may return when you reload.', {
        actionLabel: 'Undo', duration: 8000, onAction: undo
      });
    }
  }

  function openClearDialog() {
    if (!jobs.length) {
      toast('There are no jobs to clear.');
      return;
    }
    els.clearDialogCount.textContent = jobs.length + (jobs.length === 1 ? ' job' : ' jobs');
    els.clearDialog.returnValue = '';
    if (typeof els.clearDialog.showModal === 'function') {
      els.clearDialog.showModal();
    } else if (window.confirm('Clear all ' + jobs.length + ' jobs from this browser? You cannot undo this.')) {
      confirmClearAll();
    }
  }

  function onClearDialogClose() {
    if (els.clearDialog.returnValue === 'confirm') confirmClearAll();
    else els.clearAllBtn.focus();
  }

  async function confirmClearAll() {
    if (!jobs.length) return;
    opGeneration += 1;
    hideToast();
    if (!els.formPanel.hidden) closeForm(false);
    editingId = null;
    jobs = [];
    visibleCount = PAGE_SIZE;
    const saved = await storeClear();
    renderAll();
    refreshStorageUsage();
    els.clearAllBtn.focus();
    if (saved) toast('All jobs cleared from this browser.');
    else toast('Browser storage is full or blocked: jobs are cleared in this view only and may come back when you reload.', { duration: 7000 });
  }

  /* ---------- Filters ---------- */

  function onFiltersChanged() {
    visibleCount = PAGE_SIZE;
    renderJobs();
    syncExport();
  }

  function onSearchInput() {
    filters.query = els.searchInput.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(onFiltersChanged, 110);
  }

  function clearFilters() {
    clearTimeout(searchTimer);
    filters.query = '';
    filters.status = 'all';
    filters.from = '';
    filters.to = '';
    els.searchInput.value = '';
    els.filterStatus.value = 'all';
    els.filterFrom.value = '';
    els.filterTo.value = '';
    onFiltersChanged();
    els.searchInput.focus();
  }

  function setPeriodView(view) {
    if (!PERIOD_WORD[view] || view === periodView) return;
    periodView = view;
    els.periodBtns.forEach(function (btn) {
      const active = btn.getAttribute('data-period') === view;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    renderPeriod();
  }

  /* ---------- Export builders ---------- */

  function buildText(list) {
    const blocks = list.map(function (job) {
      return [
        'Date: ' + job.date,
        'Company: ' + singleLine(job.company),
        'Job Title: ' + singleLine(job.title),
        'Status: ' + job.status,
        'Resume: ' + attachmentLabel(job.resumeFile, job.resumeUrl),
        'Cover Letter: ' + attachmentLabel(job.coverFile, job.coverUrl),
        'Notes: ' + (singleLine(job.notes) || 'None')
      ].join('\n');
    });
    return blocks.join('\n\n') + '\n\nGrand Total: ' + list.length + (list.length === 1 ? ' job' : ' jobs') + '\n';
  }

  function buildWhatsapp(list) {
    const lines = ['Job Applications:'];
    list.forEach(function (job) {
      lines.push('[' + job.date + '] - ' + singleLine(job.company) + ' - ' + singleLine(job.title) + ' - ' + job.status);
    });
    lines.push('');
    lines.push('Total: ' + list.length + (list.length === 1 ? ' job' : ' jobs'));
    return lines.join('\n');
  }

  function csvCell(value) {
    let s = value == null ? '' : String(value);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    if (/[",\r\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function buildCsv(list) {
    const rows = [['Date', 'Company', 'Job Title', 'Status', 'Job Post Link', 'Resume Used', 'Cover Letter Used', 'Notes']];
    list.forEach(function (job) {
      rows.push([
        job.date,
        singleLine(job.company),
        singleLine(job.title),
        job.status,
        job.link || '',
        attachmentValue(job.resumeFile, job.resumeUrl),
        attachmentValue(job.coverFile, job.coverUrl),
        job.notes || ''
      ]);
    });
    return '\uFEFF' + rows.map(function (row) { return row.map(csvCell).join(','); }).join('\r\n') + '\r\n';
  }

  function buildJson(list) {
    const data = list.map(function (job) {
      return {
        jobTitle: job.title,
        company: job.company,
        dateApplied: job.date,
        status: job.status,
        jobPostLink: job.link || '',
        resumeUsed: attachmentValue(job.resumeFile, job.resumeUrl),
        coverLetterUsed: attachmentValue(job.coverFile, job.coverUrl),
        notes: job.notes || ''
      };
    });
    return JSON.stringify(data, null, 2) + '\n';
  }

  /* ---------- Export selection ---------- */

  function exportJobs() {
    const scope = els.exportScope.value;
    const all = sortedJobs(jobs);
    if (scope === 'all') return all;
    if (scope === 'filtered') return filteredJobs();
    const today = todayDayNum();
    if (scope === '7' || scope === '30') {
      const days = Number(scope);
      const from = today - (days - 1);
      return all.filter(function (job) {
        const n = isoDayNum(job.date);
        return n != null && n >= from && n <= today;
      });
    }
    if (scope === 'week') {
      const p = periodByKey(periodKeyForDay(today, 'weekly'), 'weekly');
      return all.filter(function (job) {
        const n = isoDayNum(job.date);
        return n != null && n >= p.startDay && n <= p.endDay;
      });
    }
    if (scope === 'month') {
      const p = periodByKey(periodKeyForDay(today, 'monthly'), 'monthly');
      return all.filter(function (job) {
        const n = isoDayNum(job.date);
        return n != null && n >= p.startDay && n <= p.endDay;
      });
    }
    return all;
  }

  function syncExport() {
    const filteredCount = filteredJobs().length;
    const filteredOpt = els.exportScope.querySelector('option[value="filtered"]');
    if (filteredOpt) filteredOpt.textContent = 'Current search / filter (' + filteredCount + ')';

    const list = exportJobs();
    els.exportPreviewCount.textContent = list.length + (list.length === 1 ? ' job' : ' jobs');
    if (!list.length) {
      els.exportPreview.textContent = 'No jobs in this selection.\n\nLog a job or change the Include option to see a preview here.';
      return;
    }
    let text = buildText(list);
    if (text.length > PREVIEW_LIMIT) {
      text = text.slice(0, PREVIEW_LIMIT).replace(/\s+\S*$/, '') +
        '\n\n\u2026 preview shortened. The export includes all ' + list.length + ' jobs.';
    }
    els.exportPreview.textContent = text;
  }

  /* ---------- Export actions ---------- */

  function toastEmptyExport() {
    toast('No jobs in this selection. Change the Include option or log a job first.', { duration: 4600 });
  }

  function copyWithFallback(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).then(
        function () { return true; },
        function () { return legacyCopy(text); }
      );
    }
    return Promise.resolve(legacyCopy(text));
  }

  function legacyCopy(text) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-1000px';
      ta.style.left = '-1000px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      const active = document.activeElement;
      ta.select();
      ta.setSelectionRange(0, text.length);
      const ok = document.execCommand('copy');
      ta.remove();
      if (active && typeof active.focus === 'function') active.focus({ preventScroll: true });
      return !!ok;
    } catch (e) {
      return false;
    }
  }

  function copyPlain() {
    const list = exportJobs();
    if (!list.length) { toastEmptyExport(); return; }
    copyWithFallback(buildText(list)).then(function (ok) {
      if (ok) toast('Copied ' + list.length + (list.length === 1 ? ' job' : ' jobs') + ' to the clipboard.');
      else toast('Copy failed. Select the text in the preview and copy it manually.', { duration: 5200 });
    });
  }

  function copyWhatsapp() {
    const list = exportJobs();
    if (!list.length) { toastEmptyExport(); return; }
    copyWithFallback(buildWhatsapp(list)).then(function (ok) {
      if (ok) toast('WhatsApp text copied (' + list.length + (list.length === 1 ? ' job' : ' jobs') + '). Paste it into a chat.');
      else toast('Copy failed. Select the text in the preview and copy it manually.', { duration: 5200 });
    });
  }

  function download(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = h('a', { href: url, download: filename, style: { display: 'none' } });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
  }

  function downloadTxt() {
    const list = exportJobs();
    if (!list.length) { toastEmptyExport(); return; }
    download('job-applications-' + todayISO() + '.txt', buildText(list), 'text/plain;charset=utf-8');
    toast('Downloaded TXT file with ' + list.length + (list.length === 1 ? ' job' : ' jobs') + '.');
  }

  function downloadCsv() {
    const list = exportJobs();
    if (!list.length) { toastEmptyExport(); return; }
    download('job-applications-' + todayISO() + '.csv', buildCsv(list), 'text/csv;charset=utf-8');
    toast('Downloaded CSV file with ' + list.length + ' rows. Open it in Excel, Sheets, or Numbers.');
  }

  function downloadJson() {
    const list = exportJobs();
    if (!list.length) { toastEmptyExport(); return; }
    download('job-applications-' + todayISO() + '.json', buildJson(list), 'application/json;charset=utf-8');
    toast('Downloaded JSON backup with ' + list.length + (list.length === 1 ? ' job' : ' jobs') + '.');
  }

  /* ---------- Wiring ---------- */

  function renderAll() {
    renderStats();
    renderPeriod();
    renderJobs();
    syncExport();
  }

  function bindEvents() {
    els.addJobBtn.addEventListener('click', toggleAddForm);
    els.formCloseBtn.addEventListener('click', requestCloseForm);
    els.cancelFormBtn.addEventListener('click', requestCloseForm);
    els.jobForm.addEventListener('submit', handleSubmit);
    els.resumeUploadBtn.addEventListener('click', function () { pickFile('resume'); });
    els.coverUploadBtn.addEventListener('click', function () { pickFile('cover'); });
    els.resumeFileInput.addEventListener('change', function () { handleFilePicked('resume', els.resumeFileInput); });
    els.coverFileInput.addEventListener('change', function () { handleFilePicked('cover', els.coverFileInput); });
    els.formPanel.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        requestCloseForm();
      }
    });
    [els.jobTitle, els.companyName, els.dateApplied, els.jobLink, els.resumeUrl, els.coverUrl].forEach(function (f) {
      f.addEventListener('input', function () { f.removeAttribute('aria-invalid'); });
    });

    els.searchInput.addEventListener('input', onSearchInput);
    els.filterStatus.addEventListener('change', function () { filters.status = els.filterStatus.value; onFiltersChanged(); });
    els.filterFrom.addEventListener('change', function () { filters.from = els.filterFrom.value; onFiltersChanged(); });
    els.filterTo.addEventListener('change', function () { filters.to = els.filterTo.value; onFiltersChanged(); });
    els.clearFiltersBtn.addEventListener('click', clearFilters);
    els.loadMoreBtn.addEventListener('click', function () { visibleCount += PAGE_SIZE; renderJobs(); });

    els.periodBtns.forEach(function (btn) {
      btn.addEventListener('click', function () { setPeriodView(btn.getAttribute('data-period')); });
    });

    els.exportScope.addEventListener('change', syncExport);
    els.exportClipboard.addEventListener('click', copyPlain);
    els.exportWhatsapp.addEventListener('click', copyWhatsapp);
    els.exportTxt.addEventListener('click', downloadTxt);
    els.exportCsv.addEventListener('click', downloadCsv);
    els.exportJson.addEventListener('click', downloadJson);

    els.clearAllBtn.addEventListener('click', openClearDialog);
    els.clearDialog.addEventListener('close', onClearDialogClose);
    els.discardDialog.addEventListener('close', onDiscardDialogClose);
  }

  async function init() {
    els.todayLabel.textContent = fmtToday.format(todayDate());
    await initStorage();
    setFormOpen(false);
    resetFormFields();
    jobs = await loadJobs();
    bindEvents();
    renderAll();
    refreshStorageUsage();
    if (loadWarning) toast(loadWarning, { duration: 7000 });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
