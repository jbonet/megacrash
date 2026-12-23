// Keyboard, touch and gamepad, merged into one state object.
const MAP = {
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
  ShiftLeft: 'boost', ShiftRight: 'boost', Space: 'breaker', KeyR: 'retry', Escape: 'menu', KeyM: 'mute', KeyQ: 'camLeft', KeyE: 'camRight', Enter: 'ok',
};

export class Input {
  constructor() {
    this.keys = {};
    this.touch = {};
    this.pad = {};
    this.press = {}; // one-shot presses, consumed by hit()
    this.lookX = this.lookY = 0; // camera motion since the last frame, in radians
    this.zoom = 1; // camera distance change since the last frame
    this.freeLook = false; // mouse moves the camera without holding a button
    this.isTouch = matchMedia('(pointer: coarse)').matches;
    addEventListener('keydown', (e) => {
      const k = MAP[e.code];
      if (!k) return;
      if (e.target instanceof HTMLButtonElement && (e.code === 'Enter' || e.code === 'Space')) return;
      e.preventDefault();
      if (!e.repeat) this.press[k] = true;
      this.keys[k] = true;
    });
    addEventListener('keyup', (e) => { const k = MAP[e.code]; if (k) this.keys[k] = false; });
    addEventListener('blur', () => { this.keys = {}; this.touch = {}; });
    // Drag (or just move the mouse in free look) to orbit, wheel or pinch to zoom.
    const held = new Map();
    const spread = () => { const [a, b] = [...held.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; };
    addEventListener('pointerdown', (e) => { if (e.target.id === 'view') { held.set(e.pointerId, { x: e.clientX, y: e.clientY }); this.press.tap = true; } });
    addEventListener('pointermove', (e) => {
      const p = held.get(e.pointerId);
      if (!p) {
        if (this.freeLook && e.pointerType === 'mouse') { this.lookX += e.movementX * 0.004; this.lookY += e.movementY * 0.003; }
        return;
      }
      const before = held.size === 2 ? spread() : 0;
      if (!before) { this.lookX += (e.clientX - p.x) * 0.007; this.lookY += (e.clientY - p.y) * 0.005; }
      p.x = e.clientX; p.y = e.clientY;
      if (before) this.zoom *= before / spread();
    });
    for (const ev of ['pointerup', 'pointercancel']) addEventListener(ev, (e) => held.delete(e.pointerId));
    addEventListener('wheel', (e) => { if (e.target.id === 'view') this.zoom *= Math.exp(Math.sign(e.deltaY) * 0.12); }, { passive: true });
    document.querySelectorAll('[data-hold]').forEach((b) => {
      const k = b.dataset.hold;
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); b.setPointerCapture(e.pointerId); this.touch[k] = true; this.press[k] = true; });
      for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(ev, () => { this.touch[k] = false; });
      b.addEventListener('contextmenu', (e) => e.preventDefault());
    });
  }

  poll() {
    const g = [...(navigator.getGamepads?.() || [])].find(Boolean);
    const was = this.pad;
    this.pad = {};
    if (!g) return;
    const b = (i) => !!g.buttons[i]?.pressed, x = Math.abs(g.axes[0]) > 0.18 ? g.axes[0] : 0, y = Math.abs(g.axes[1]) > 0.25 ? g.axes[1] : 0;
    const stick = (i) => (Math.abs(g.axes[i] || 0) > 0.15 ? g.axes[i] : 0);
    this.lookX -= stick(2) * 0.045; this.lookY += stick(3) * 0.03;
    this.pad = { x, y, up: b(7), down: b(6), boost: b(0) || b(5), breaker: b(2) || b(1), ok: b(0), retry: b(3), menu: b(9), left: b(14), right: b(15) };
    for (const k of ['breaker', 'ok', 'retry', 'menu', 'left', 'right', 'boost']) if (this.pad[k] && !was[k]) this.press[k] = true;
  }

  on(k) { return !!(this.keys[k] || this.touch[k] || this.pad[k]); }
  hit(k) { const v = this.press[k]; this.press[k] = false; return !!v; }
  clear() { this.press = {}; }
  get x() { return (this.on('right') ? 1 : 0) - (this.on('left') ? 1 : 0) || this.pad.x || 0; }
  get y() { return (this.on('up') ? 1 : 0) - (this.on('down') ? 1 : 0) || -(this.pad.y || 0); }
}
