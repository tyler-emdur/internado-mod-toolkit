// Keyboard -> DS buttons.
//
// We drive the core ourselves through EmulatorJS's simulateInput rather than its
// own key table, for three reasons:
//   * one key can map to one button with several aliases (WASD *and* arrows);
//   * game keys never scroll or otherwise reach the page;
//   * a press is held for at least MIN_HOLD ms. The core reads input once per
//     emulated frame, so a very quick tap could otherwise start and end between
//     two reads and be lost.

// libretro joypad ids
const B = 0, Y = 1, SELECT = 2, START = 3, UP = 4, DOWN = 5, LEFT = 6, RIGHT = 7,
      A = 8, X = 9, L = 10, R = 11;

export const BINDINGS = {
  KeyW: UP,    ArrowUp: UP,
  KeyS: DOWN,  ArrowDown: DOWN,
  KeyA: LEFT,  ArrowLeft: LEFT,
  KeyD: RIGHT, ArrowRight: RIGHT,
  KeyE: A,     Space: A,
  KeyQ: B,     Backspace: B,
  KeyR: X,
  KeyF: Y,
  Enter: START,
  Tab: SELECT,
  KeyZ: L,
  KeyC: R,   // the number keys belong to the sandbox item bar (js/chaos.js)
};

const MIN_HOLD = 70;

export function attachKeys({ onFirstInput } = {}) {
  const down = new Map();          // code -> time pressed
  let announced = false;

  const emu = () => window.EJS_emulator;
  const send = (id, v) => {
    const e = emu();
    if (e && e.started && e.gameManager) e.gameManager.simulateInput(0, id, v);
  };
  const typing = (t) => t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

  window.addEventListener('keydown', (ev) => {
    const id = BINDINGS[ev.code];
    if (id === undefined || typing(ev.target) || ev.metaKey || ev.ctrlKey || ev.altKey) return;
    if (!emu()?.started) return;
    ev.preventDefault();
    ev.stopImmediatePropagation();          // keep EmulatorJS's own key table out of it
    if (ev.repeat || down.has(ev.code)) return;
    down.set(ev.code, performance.now());
    send(id, 1);
    if (!announced) { announced = true; onFirstInput?.(); }
  }, true);

  window.addEventListener('keyup', (ev) => {
    const id = BINDINGS[ev.code];
    if (id === undefined || !down.has(ev.code)) return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    const held = performance.now() - down.get(ev.code);
    down.delete(ev.code);
    setTimeout(() => send(id, 0), Math.max(0, MIN_HOLD - held));
  }, true);

  // Alt-tabbing away mid-press would otherwise leave a button stuck down.
  window.addEventListener('blur', () => {
    for (const code of down.keys()) send(BINDINGS[code], 0);
    down.clear();
  });
}

// EmulatorJS still has its default table (arrows, X, Z...). Blank it so a key is
// only ever handled once, by us.
export function silenceDefaultKeys() {
  const e = window.EJS_emulator;
  if (!e?.controls) return false;
  for (const player of Object.values(e.controls)) {
    for (const btn of Object.values(player || {})) if (btn) btn.value = 0;
  }
  return true;
}
