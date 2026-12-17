import { putRom, getRom, delRom } from './romstore.js';
import { claimTouchSupport, attachStylus } from './stylus.js';
import { attachKeys, silenceDefaultKeys } from './keys.js';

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
  $('#playing').textContent = name.replace(/\.nds$/i, '');
  $('#forget').hidden = false;
  $('#fullscreen').hidden = false;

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

  // Core options have to be set before the core boots. DeSmuME reads
  // desmume_pointer_type at init, so patching it in afterwards leaves the stylus
  // on the relative-mouse path it started with.
  //   touch  -> the stylus goes exactly where you click (absolute)
  //   mouse  -> the stylus is nudged by relative motion, like a trackball
  // The absolute path is only fed by real touch events, which stylus.js synthesises
  // from the mouse.
  window.EJS_defaultOptions = {
    desmume_screens_layout: 'top/bottom',
    desmume_pointer_type: 'touch',
    desmume_pointer_mouse: 'enabled',
    desmume_internal_resolution: '256x192',
  };

  // One way to do each thing. Fullscreen lives in our own header button, so both of
  // EmulatorJS's routes to it -- its menu-bar button and its right-click menu -- are
  // turned off rather than left as duplicates.
  window.EJS_Buttons = {
    enterFullscreen: false,
    exitFullscreen: false,
    contextMenu: false,
    rightClick: false,
    netplay: false,
    cheat: false,
    diskButton: false,
    screenRecord: false,
    screenshot: false,
    cacheManager: false,
    exitEmulation: false,
    playPause: true,
    restart: true,
    volume: true,
    mute: true,
    settings: true,
    saveState: true,
    loadState: true,
    saveSavFiles: true,
    loadSavFiles: true,
    gamepad: true,
  };

  // "Lock Mouse" is EmulatorJS's default and is right for relative pointing: it
  // captures the cursor and feeds the core mouse deltas. With the absolute stylus
  // that is exactly wrong -- the first real click would grab the pointer and the
  // tap coordinates would stop meaning anything.
  onceStarted(() => {
    const e = window.EJS_emulator;
    try { e.changeSettingOption('lockMouse', 'disabled', true); } catch {}
    silenceDefaultKeys();
    showHint();
  });

  // Must happen before the loader runs: it decides then whether to bind touch.
  claimTouchSupport();
  attachStylus(document.querySelector('#game'));

  const s = document.createElement('script');
  s.src = 'https://cdn.emulatorjs.org/stable/data/loader.js';
  s.onerror = () => setStatus('Could not reach the emulator files. Check your connection.', 'error');
  document.body.appendChild(s);
}

// EmulatorJS's own ready callbacks fire before its settings exist, so poll for
// the moment the core is actually running instead.
function onceStarted(fn) {
  const tick = () => (window.EJS_emulator?.started ? fn() : setTimeout(tick, 300));
  tick();
}

let hintTimer;
function showHint() {
  const h = $('#hint');
  h.hidden = false;
  requestAnimationFrame(() => h.classList.add('in'));
}
function fadeHint() {
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => $('#hint').classList.remove('in'), 6000);
}

function wireChrome() {
  attachKeys({ onFirstInput: fadeHint });

  const fs = $('#fullscreen');
  const stage = $('#stage');
  const isFull = () => !!(document.fullscreenElement || document.webkitFullscreenElement);

  fs.addEventListener('click', () => {
    const e = window.EJS_emulator;
    if (e && typeof e.toggleFullscreen === 'function') e.toggleFullscreen(!isFull());
    else if (!isFull()) stage.requestFullscreen?.();
    else document.exitFullscreen?.();
  });
  for (const ev of ['fullscreenchange', 'webkitfullscreenchange']) {
    document.addEventListener(ev, () => {
      fs.setAttribute('title', isFull() ? 'Leave fullscreen' : 'Fullscreen');
      document.body.classList.toggle('is-full', isFull());
    });
  }

  const help = $('#help');
  const panel = $('#controls');
  help.addEventListener('click', () => {
    const open = panel.hidden;
    panel.hidden = !open;
    help.setAttribute('aria-pressed', String(open));
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !panel.hidden) { panel.hidden = true; help.setAttribute('aria-pressed', 'false'); }
  });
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
  wireChrome();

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
