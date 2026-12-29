// Kamera-Steuerung für Touch + Maus: Orbit um Ziel, Zoom, Schwenken,
// Drehen mit zwei Fingern, Höhengrenzen, sanftes Dämpfen (Trägheit).

import * as THREE from 'three';

export class MapControls {
  constructor(camera, dom, opts = {}) {
    this.camera = camera;
    this.dom = dom;
    this.target = new THREE.Vector3(0, 0, 0);
    this.spherical = { radius: 60, theta: 0.6, phi: 1.05 }; // phi: 0 = top, π/2 = horizontal
    this.minRadius = opts.minRadius ?? 10;
    this.maxRadius = opts.maxRadius ?? 220;
    this.minPhi = 0.25;
    this.maxPhi = 1.35;
    this.enabled = true;
    this.damping = 0.12;
    this._vel = { theta: 0, phi: 0, panX: 0, panZ: 0 };
    this._pointers = new Map();
    this._last = { x: 0, y: 0 };
    this._pinch = null;
    this._moved = 0;
    this.onTap = opts.onTap || null;
    this.onChange = null;

    this._bind();
    this.update(0);
  }

  _bind() {
    const d = this.dom;
    d.style.touchAction = 'none';
    d.addEventListener('pointerdown', (e) => this._down(e));
    d.addEventListener('pointermove', (e) => this._move(e));
    d.addEventListener('pointerup', (e) => this._up(e));
    d.addEventListener('pointercancel', (e) => this._up(e));
    d.addEventListener('wheel', (e) => this._wheel(e), { passive: false });
    d.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  _down(e) {
    if (!this.enabled) return;
    this.dom.setPointerCapture(e.pointerId);
    this._pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, button: e.button });
    this._last = { x: e.clientX, y: e.clientY };
    this._moved = 0;
    if (this._pointers.size === 2) {
      const [a, b] = [...this._pointers.values()];
      this._pinch = {
        dist: Math.hypot(a.x - b.x, a.y - b.y),
        angle: Math.atan2(b.y - a.y, b.x - a.x)
      };
    }
  }

  _move(e) {
    if (!this.enabled || !this._pointers.has(e.pointerId)) return;
    const p = this._pointers.get(e.pointerId);
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    this._moved += Math.abs(dx) + Math.abs(dy);

    if (this._pointers.size === 1) {
      const isMouse = e.pointerType === 'mouse';
      const wantPan = !isMouse || p.button === 2 || e.shiftKey;
      if (wantPan) this._pan(dx, dy);
      else { this._vel.theta -= dx * 0.006; this._vel.phi -= dy * 0.006; }
    } else if (this._pointers.size === 2 && this._pinch) {
      const [a, b] = [...this._pointers.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const angle = Math.atan2(b.y - a.y, b.x - a.x);
      const zoom = this._pinch.dist / Math.max(1, dist);
      this.spherical.radius = THREE.MathUtils.clamp(this.spherical.radius * zoom, this.minRadius, this.maxRadius);
      let dA = angle - this._pinch.angle;
      if (dA > Math.PI) dA -= Math.PI * 2; else if (dA < -Math.PI) dA += Math.PI * 2;
      this.spherical.theta += dA;
      this._pinch.dist = dist;
      this._pinch.angle = angle;
    }
    this.onChange && this.onChange();
  }

  _up(e) {
    const p = this._pointers.get(e.pointerId);
    const isMouse = e.pointerType === 'mouse';
    const wasTap = this._moved < (isMouse ? 5 : 10);
    const btn = p ? p.button : 0;
    this._pointers.delete(e.pointerId);
    if (this._pointers.size < 2) this._pinch = null;
    if (wasTap && btn === 0 && this.onTap) this.onTap(e.clientX, e.clientY);
  }

  _wheel(e) {
    if (!this.enabled) return;
    e.preventDefault();
    const k = Math.exp(e.deltaY * 0.0012);
    this.spherical.radius = THREE.MathUtils.clamp(this.spherical.radius * k, this.minRadius, this.maxRadius);
    this.onChange && this.onChange();
  }

  /** Bildschirm-Pan in Welt-XZ (abhängig von Kamera-Ausrichtung) */
  _pan(dx, dy) {
    const scale = this.spherical.radius * 0.0016;
    const sin = Math.sin(this.spherical.theta), cos = Math.cos(this.spherical.theta);
    // rechts-Vektor der Kamera in XZ
    const rx = cos, rz = -sin;
    // "vorwärts" (auf Karte projiziert)
    const fx = -sin, fz = -cos;
    this._vel.panX += (-dx * rx + dy * fx) * scale;
    this._vel.panZ += (-dx * rz + dy * fz) * scale;
  }

  /** Ziel auf Kartenbereich begrenzen */
  setBounds(halfX, halfZ) {
    this._bounds = { x: halfX, z: halfZ };
  }

  update(dt) {
    const s = this.spherical;
    // Trägheit
    s.theta += this._vel.theta;
    s.phi = THREE.MathUtils.clamp(s.phi + this._vel.phi, this.minPhi, this.maxPhi);
    this.target.x += this._vel.panX;
    this.target.z += this._vel.panZ;
    const damp = Math.pow(1 - this.damping, dt * 60);
    this._vel.theta *= damp; this._vel.phi *= damp;
    this._vel.panX *= damp; this._vel.panZ *= damp;

    if (this._bounds) {
      this.target.x = THREE.MathUtils.clamp(this.target.x, -this._bounds.x, this._bounds.x);
      this.target.z = THREE.MathUtils.clamp(this.target.z, -this._bounds.z, this._bounds.z);
    }

    const sp = Math.sin(s.phi), cp = Math.cos(s.phi);
    this.camera.position.set(
      this.target.x + s.radius * sp * Math.sin(s.theta),
      this.target.y + s.radius * cp,
      this.target.z + s.radius * sp * Math.cos(s.theta)
    );
    this.camera.lookAt(this.target);
  }

  dispose() {
    this.enabled = false;
  }
}
