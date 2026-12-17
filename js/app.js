import { parseRom, readFile, fileCapacity, patchFileInPlace } from './nds.js';
import { parseLangDb, buildLangDb, measure, LANGUAGES } from './langdb.js';
import { putRom, getRom } from './romstore.js';

const EXPECTED_CODE = 'BOAP';
const STORE_KEY = 'internado-edits-v1';

const state = {
  bytes: null,     // Uint8Array of the loaded ROM (mutated only on download)
  rom: null,       // parsed header/fat/files
  romName: '',
  groups: [],      // [{ base, langs: { UK: path, ... } }]
  lang: 'UK',
  current: null,   // active group
  edits: load(),   // { "<path>": { "<hash>": "text" } }
};

const $ = (sel) => document.querySelector(sel);
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

function load() {
  try { return JSON.parse(localStorage.getItem(STORE_KEY)) ?? {}; } catch { return {}; }
}
function save() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(state.edits)); } catch { /* quota */ }
}

function editCount() {
  return Object.values(state.edits).reduce((n, m) => n + Object.keys(m).length, 0);
}

/* ---------------------------------------------------------------- loading */

function setStatus(msg, kind = '') {
  const n = $('#status');
  n.textContent = msg;
  n.className = `status ${kind}`;
}

// One ROM per device, shared with the player: a ROM dropped here is remembered for
// /play, and a ROM already remembered by /play loads here without asking again.
async function loadRom(file, { remember = true } = {}) {
  setStatus(`Reading ${file.name}\u2026`);
  try {
    const buf = new Uint8Array(await file.arrayBuffer());
    const rom = parseRom(buf);
    if (remember) putRom('original', file.name, buf).catch(() => {});

    const re = /_?Lang_DB\.([A-Z]{2})$/;
    const map = new Map();
    for (const path of rom.files.keys()) {
      const m = path.match(re);
      if (!m) continue;
      const base = path.replace(re, '').replace(/^.*\//, '') || 'Global';
      if (!map.has(base)) map.set(base, { base, langs: {} });
      map.get(base).langs[m[1]] = path;
    }
    if (map.size === 0) {
      throw new Error('No language tables found. Is this the right game?');
    }

    state.bytes = buf;
    state.rom = rom;
    state.romName = file.name;
    state.groups = [...map.values()].sort((a, b) => a.base.localeCompare(b.base));
    state.current = state.groups[0];

    const warn = rom.header.gameCode !== EXPECTED_CODE
      ? ` \u2014 heads up: game code is ${rom.header.gameCode}, expected ${EXPECTED_CODE}`
      : '';
    setStatus(
      `${rom.header.title.trim()} (${rom.header.gameCode}) \u00b7 ${rom.files.size} files \u00b7 ` +
      `${state.groups.length} text tables${warn}`,
      warn ? 'warn' : 'ok'
    );

    $('#workspace').hidden = false;
    $('#dropzone').classList.add('loaded');
    renderSidebar();
    renderTable();
  } catch (err) {
    setStatus(err.message, 'error');
  }
}

/* --------------------------------------------------------------- the view */

function renderSidebar() {
  const langSel = $('#lang');
  langSel.innerHTML = '';
  const available = new Set();
  for (const g of state.groups) for (const k of Object.keys(g.langs)) available.add(k);
  for (const [code, name] of Object.entries(LANGUAGES)) {
    if (!available.has(code)) continue;
    const o = el('option', null, name);
    o.value = code;
    langSel.append(o);
  }
  langSel.value = available.has(state.lang) ? state.lang : [...available][0];
  state.lang = langSel.value;

  const list = $('#files');
  list.innerHTML = '';
  for (const g of state.groups) {
    const path = g.langs[state.lang];
    if (!path) continue;
    const b = el('button', 'file');
    b.append(el('span', 'file-name', g.base));
    const n = Object.keys(state.edits[path] ?? {}).length;
    if (n) b.append(el('span', 'badge', String(n)));
    if (g === state.current) b.classList.add('active');
    b.onclick = () => { state.current = g; renderSidebar(); renderTable(); };
    list.append(b);
  }
  $('#editcount').textContent = editCount();
}

function renderTable() {
  const body = $('#rows');
  body.innerHTML = '';
  const path = state.current?.langs[state.lang];
  if (!path) {
    $('#tablewrap').hidden = true;
    return;
  }
  $('#tablewrap').hidden = false;
  $('#current-file').textContent = path.replace(/^.*\//, '');

  const raw = readFile(state.bytes, state.rom, path);
  const db = parseLangDb(raw);
  const mine = state.edits[path] ?? {};
  const filter = $('#search').value.trim().toLowerCase();

  for (const [i, entry] of db.entries.entries()) {
    const key = String(entry.hash);
    const edited = mine[key];
    const shown = edited ?? entry.text;
    if (filter && !shown.toLowerCase().includes(filter) && !entry.text.toLowerCase().includes(filter)) continue;

    const row = el('tr');
    if (edited !== undefined && edited !== entry.text) row.classList.add('changed');

    row.append(el('td', 'num', String(i)));
    const hashCell = el('td', 'hash', '0x' + entry.hash.toString(16).toUpperCase().padStart(8, '0'));
    hashCell.title = 'Key the game scripts use to find this line \u2014 never changes';
    row.append(hashCell);

    const tdOrig = el('td', 'orig');
    tdOrig.append(el('span', null, entry.text));
    row.append(tdOrig);

    const tdEdit = el('td', 'edit');
    const ta = el('textarea');
    ta.value = shown;
    ta.rows = 1;
    ta.spellcheck = false;
    const grow = () => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; };
    ta.addEventListener('input', () => {
      grow();
      if (ta.value === entry.text) delete (state.edits[path] ?? {})[key];
      else (state.edits[path] ??= {})[key] = ta.value;
      if (state.edits[path] && Object.keys(state.edits[path]).length === 0) delete state.edits[path];
      row.classList.toggle('changed', ta.value !== entry.text);
      save();
      updateBudget(db, path);
      $('#editcount').textContent = editCount();
    });
    requestAnimationFrame(grow);
    tdEdit.append(ta);
    row.append(tdEdit);
    body.append(row);
  }

  updateBudget(db, path);
}

function currentEntries(db, path) {
  const mine = state.edits[path] ?? {};
  return db.entries.map((e) => ({ hash: e.hash, text: mine[String(e.hash)] ?? e.text }));
}

function updateBudget(db, path) {
  const cap = fileCapacity(state.rom, path);
  const need = measure(currentEntries(db, path));
  const bar = $('#bar');
  const label = $('#budget');

  if (Number.isNaN(need)) {
    label.textContent = 'Contains a character the game cannot display (Latin-1 only).';
    label.className = 'budget error';
    bar.style.width = '100%';
    bar.className = 'bar over';
    return;
  }
  const pct = Math.min(100, (need / cap) * 100);
  bar.style.width = pct + '%';
  const over = need > cap;
  bar.className = over ? 'bar over' : pct > 85 ? 'bar tight' : 'bar';
  label.className = over ? 'budget error' : 'budget';
  label.textContent = over
    ? `${need - cap} bytes over \u2014 this file will not patch until you trim it.`
    : `${need.toLocaleString()} / ${cap.toLocaleString()} bytes used \u00b7 ${(cap - need).toLocaleString()} free`;
}

/* ------------------------------------------------------------- the output */

/** Apply every pending edit to a fresh copy. Returns null and reports on failure. */
function buildPatched() {
  if (!state.bytes) return null;
  const out = state.bytes.slice();           // never mutate the loaded copy
  const problems = [];
  let patched = 0;

  for (const [path, edits] of Object.entries(state.edits)) {
    if (!state.rom.files.has(path) || Object.keys(edits).length === 0) continue;
    try {
      const db = parseLangDb(readFile(state.bytes, state.rom, path));
      const rebuilt = buildLangDb(currentEntries(db, path), fileCapacity(state.rom, path));
      patchFileInPlace(out, state.rom, path, rebuilt);
      patched++;
    } catch (err) {
      problems.push(`${path.replace(/^.*\//, '')}: ${err.message}`);
    }
  }

  if (problems.length) {
    setStatus(`Could not build: ${problems.join(' | ')}`, 'error');
    return null;
  }
  if (patched === 0) {
    setStatus('No edits to apply yet.', 'warn');
    return null;
  }
  return { out, patched };
}

function download() {
  const built = buildPatched();
  if (!built) return;
  const { out, patched } = built;
  const name = state.romName.replace(/\.nds$/i, '') + ' (modded).nds';
  const url = URL.createObjectURL(new Blob([out], { type: 'application/octet-stream' }));
  const a = el('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  setStatus(`Patched ${patched} file${patched === 1 ? '' : 's'} \u2192 ${name}`, 'ok');
}

/** Stash the patched build and hand off to the player. */
async function playPatched() {
  const built = buildPatched();
  if (!built) return;
  setStatus('Handing your build to the emulator\u2026');
  try {
    await putRom('patched', state.romName.replace(/\.nds$/i, '') + ' (modded).nds', built.out);
    location.href = '/play?patched';
  } catch (err) {
    setStatus(`Could not hand it over: ${err.message}. Download it instead.`, 'error');
  }
}

function exportEdits() {
  const blob = new Blob([JSON.stringify(state.edits, null, 2)], { type: 'application/json' });
  const a = el('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'internado-edits.json';
  a.click();
}

async function importEdits(file) {
  try {
    state.edits = JSON.parse(await file.text());
    save();
    renderSidebar();
    renderTable();
    setStatus(`Loaded ${editCount()} edit(s) from ${file.name}`, 'ok');
  } catch (err) {
    setStatus(`Could not read that patch file: ${err.message}`, 'error');
  }
}

/* --------------------------------------------------------------- plumbing */

function init() {
  const drop = $('#dropzone');
  const picker = $('#romfile');

  drop.addEventListener('click', () => picker.click());
  drop.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); picker.click(); }
  });
  picker.addEventListener('change', () => picker.files[0] && loadRom(picker.files[0]));

  for (const ev of ['dragenter', 'dragover']) {
    drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); });
  }
  for (const ev of ['dragleave', 'drop']) {
    drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); });
  }
  drop.addEventListener('drop', (e) => {
    const f = e.dataTransfer?.files?.[0];
    if (f) loadRom(f);
  });

  $('#lang').addEventListener('change', (e) => { state.lang = e.target.value; renderSidebar(); renderTable(); });
  $('#search').addEventListener('input', renderTable);
  $('#download').addEventListener('click', download);
  $('#play').addEventListener('click', playPatched);
  $('#export').addEventListener('click', exportEdits);
  $('#import').addEventListener('click', () => $('#patchfile').click());
  $('#patchfile').addEventListener('change', (e) => e.target.files[0] && importEdits(e.target.files[0]));
  $('#reset').addEventListener('click', () => {
    if (!confirm('Discard every edit you have made?')) return;
    state.edits = {};
    save();
    renderSidebar();
    renderTable();
    setStatus('All edits discarded.', '');
  });

  if (editCount()) setStatus(`${editCount()} saved edit(s) restored \u2014 load a ROM to continue.`, 'ok');

  getRom('original')
    .then((rec) => rec && loadRom(new File([rec.bytes], rec.name), { remember: false }))
    .catch(() => {});
}

init();
