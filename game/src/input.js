// Keyboard + mouse input. Hold the mouse button and move to fly the stick;
// the wheel works the throttle. Everything is local, no network.
export const input = {
  keys: new Set(), mouseDown: false, mouseX: 0.5, mouseY: 0.5,
  wheel: 0, pressed: new Set(), anyKey: false,
};

export function attachInput(canvas, onFirstGesture) {
  let gestured = false;
  const gesture = () => { if (!gestured) { gestured = true; onFirstGesture && onFirstGesture(); } };
  addEventListener('keydown', (e) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    if (!e.repeat) input.pressed.add(e.code);
    input.keys.add(e.code); input.anyKey = true; gesture();
  });
  addEventListener('keyup', (e) => input.keys.delete(e.code));
  addEventListener('blur', () => { input.keys.clear(); input.mouseDown = false; });
  canvas.addEventListener('pointerdown', (e) => {
    input.mouseDown = true; setMouse(e); input.pressed.add('Mouse'); gesture();
    canvas.setPointerCapture && canvas.setPointerCapture(e.pointerId);
  });
  addEventListener('pointerup', () => input.mouseDown = false);
  addEventListener('pointermove', setMouse);
  addEventListener('wheel', (e) => { input.wheel += Math.sign(e.deltaY); gesture(); }, { passive: true });
  function setMouse(e) {
    input.mouseX = e.clientX / Math.max(1, innerWidth);
    input.mouseY = e.clientY / Math.max(1, innerHeight);
  }
}
export const down = (...codes) => codes.some((c) => input.keys.has(c));
export function consumePressed(code) {
  if (input.pressed.has(code)) { input.pressed.delete(code); return true; }
  return false;
}
export function endFrame() { input.pressed.clear(); input.wheel = 0; }
