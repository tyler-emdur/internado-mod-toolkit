import { putRom, getRom, delRom } from './romstore.js';
import { claimTouchSupport, attachStylus } from './stylus.js';

const $ = (s) => document.querySelector(s);
// DeSmuME boots this game from a high-level BIOS. melonDS is more accurate but
// EmulatorJS's build of it wants real bios7/bios9/firmware dumps, which we cannot
// ship, so it renders a white screen without them. ?core= overrides for testing.
const CORE = new URLSearchParams(location.search).get('core') || 'desmume';

function setStatus(msg, kind = '') {
  $('#status').textContent = msg;
  $('#status').className = `status ${kind}`;
}

function boot(name, bytes) {
  $('#picker').hidden = true;
  $('#stage').hidden = false;
  $('#playing').textContent = name;
  $('#forget').hidden = false;

  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
  window.EJS_player = '#game';
  window.EJS_core = CORE;
  window.EJS_gameUrl = url;
  window.EJS_gameName = name;   // keep .nds: the core sniffs the format from it
  window.EJS_pathtodata = 'https://cdn.emulatorjs.org/stable/data/';
  window.EJS_color = '#c8a349';
  // Browsers refuse to start audio (and with it the core's main loop) until a real
  // user gesture. EmulatorJS's own start button supplies one; starting automatically
  // leaves the game frozen on a white screen.
  window.EJS_startOnLoaded = false;
  // Touch control on desktop: the DS stylus is driven by *relative* mouse motion,
  // so the browser has to lock the pointer for it to track properly. Leaving
  // EmulatorJS's "Lock Mouse" default alone is what makes the stylus follow the
  // mouse; disabling it strands the stylus in the top-left corner.
  window.EJS_defaultOptions = {
    desmume_screens_layout: 'top/bottom',
  };

  // Must happen before the loader runs: it decides then whether to bind touch.
  claimTouchSupport();
  attachStylus(document.querySelector('#game'));

  const s = document.createElement('script');
  s.src = 'https://cdn.emulatorjs.org/stable/data/loader.js';
  s.onerror = () => setStatus('Could not reach the emulator files. Check your connection.', 'error');
  document.body.appendChild(s);
}

async function accept(file) {
  if (!/\.nds$/i.test(file.name)) {
    setStatus('That is not a .nds file.', 'error');
    return;
  }
  setStatus(`Reading ${file.name}\u2026`);
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length < 0x200) {
    setStatus('That file is too small to be a DS ROM.', 'error');
    return;
  }
  try {
    await putRom('original', file.name, bytes);
  } catch {
    setStatus('Could not save it for next time, but the game will still run.', 'warn');
  }
  boot(file.name, bytes);
}

async function init() {
  const drop = $('#dropzone');
  const picker = $('#romfile');

  drop.addEventListener('click', () => picker.click());
  drop.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); picker.click(); }
  });
  picker.addEventListener('change', () => picker.files[0] && accept(picker.files[0]));
  for (const ev of ['dragenter', 'dragover']) {
    drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); });
  }
  for (const ev of ['dragleave', 'drop']) {
    drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); });
  }
  drop.addEventListener('drop', (e) => e.dataTransfer?.files?.[0] && accept(e.dataTransfer.files[0]));

  $('#forget').addEventListener('click', async () => {
    if (!confirm('Remove the stored ROM from this browser?')) return;
    await delRom('original');
    await delRom('patched');
    location.href = '/play';
  });

  // A build sent over from the editor wins; otherwise fall back to the stored copy.
  const wantPatched = new URLSearchParams(location.search).has('patched');
  try {
    const rec = (wantPatched && await getRom('patched')) || await getRom('original');
    if (rec) { boot(rec.name, rec.bytes); return; }
  } catch { /* fall through to the picker */ }

  setStatus('Waiting for a ROM.');
}

init();
