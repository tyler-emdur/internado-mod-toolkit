// Absolute stylus for desktop.
//
// EmulatorJS drives the DS touchscreen from *relative* mouse motion, which means
// the stylus has to be dragged around like a trackball -- unusable for a
// point-and-click adventure. Its absolute path is the touch one, but it only binds
// those handlers when it believes the device has a touchscreen.
//
// So: tell it there is one, then turn real mouse input into real touch input.

/** Must run before EmulatorJS loads. */
export function claimTouchSupport() {
  if (navigator.maxTouchPoints > 0) return false;   // a genuine touch device: leave it be
  try {
    Object.defineProperty(navigator, 'maxTouchPoints', { value: 1, configurable: true });
    // Claiming touch support also makes EmulatorJS offer its on-screen gamepad, which
    // is meaningless on a machine with a real keyboard. Mark the document so the
    // stylesheet can hide it without hiding it on genuine touch devices.
    document.documentElement.classList.add('stylus-shim');
    return true;
  } catch {
    return false;
  }
}

/** Mirror mouse events on the canvas as touch events at the same point. */
export function attachStylus(root) {
  let canvas = null;
  let down = false;

  const touchFor = (e, target) => {
    const t = new Touch({
      identifier: 1,
      target,
      clientX: e.clientX, clientY: e.clientY,
      pageX: e.pageX, pageY: e.pageY,
      screenX: e.screenX, screenY: e.screenY,
      radiusX: 1, radiusY: 1, rotationAngle: 0, force: 1,
    });
    return t;
  };

  const send = (type, e, target) => {
    const t = touchFor(e, target);
    const live = type === 'touchend' ? [] : [t];
    target.dispatchEvent(new TouchEvent(type, {
      bubbles: true, cancelable: true, composed: true,
      touches: live, targetTouches: live, changedTouches: [t],
    }));
  };

  const onDown = (e) => {
    if (e.button !== 0 || !canvas) return;
    down = true;
    send('touchstart', e, canvas);
  };
  const onMove = (e) => { if (down && canvas) send('touchmove', e, canvas); };
  const onUp = (e) => {
    if (!down || !canvas) return;
    down = false;
    send('touchend', e, canvas);
  };

  const bind = (c) => {
    canvas = c;
    c.addEventListener('mousedown', onDown, true);
    window.addEventListener('mousemove', onMove, true);
    window.addEventListener('mouseup', onUp, true);
  };

  const existing = root.querySelector('canvas');
  if (existing) { bind(existing); return; }
  const obs = new MutationObserver(() => {
    const c = root.querySelector('canvas');
    if (c) { obs.disconnect(); bind(c); }
  });
  obs.observe(root, { childList: true, subtree: true });
}
