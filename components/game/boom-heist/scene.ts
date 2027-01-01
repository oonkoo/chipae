import * as THREE from "three";
import { BOARD_WIDTH, CELL_COUNT } from "@/lib/game/data/boom-heist";
import type { BoomView, TurnLog } from "@/lib/game/boom-heist/rules";

// The Boom Heist diorama (ADR-0006). Plain Three.js behind a small class: the
// React side hands it a view and asks which tile was tapped, and never touches
// a mesh. It knows no rules — it draws a view, or plays back a turn's log.
//
// Only ever loaded with `import()` from table.tsx, so Three.js stays out of
// every other page's bundle.

const STEP_MS = 250;
const PAUSE_MS = 220;
const BLAST_MS = 650;
const HALF = (BOARD_WIDTH - 1) / 2;
/** Camera height above the horizon, in radians, and its starting turn. */
const TILT = 0.98;
const START_YAW = 0.5;
/** Movement in px before a tap counts as turning the board. */
const DRAG_PX = 8;

export type MarkKind = "reach" | "path" | "danger";
export type Mark = { cell: number; kind: MarkKind; scale?: number };

type Kind = "P" | "c" | "w" | "loot" | "bomb";
type Thief = { root: THREE.Group; body: THREE.Group; sack: THREE.Mesh };
type Vec = [number, number, number];

/** Resolve any CSS colour (tokens may be oklch) to one Three.js can read. */
function cssColors(el: HTMLElement): (token: string) => string {
  const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
  const styles = getComputedStyle(el);
  const cache = new Map<string, string>();
  return (token) => {
    let value = cache.get(token);
    if (!value) {
      ctx.fillStyle = styles.getPropertyValue(token).trim();
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
      value = `rgb(${r}, ${g}, ${b})`;
      cache.set(token, value);
    }
    return value;
  };
}

const cellX = (cell: number) => (cell % BOARD_WIDTH) - HALF;
const cellZ = (cell: number) => Math.floor(cell / BOARD_WIDTH) - HALF;

export class BoomScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(28, 1, 1, 120);
  private readonly props = new THREE.Group();
  private readonly marks = new THREE.Group();
  private readonly effects = new THREE.Group();
  private readonly geo = {
    box: new THREE.BoxGeometry(1, 1, 1),
    ball: new THREE.SphereGeometry(0.5, 24, 16),
    /** The top of a ball: the thieves' caps. */
    cap: new THREE.SphereGeometry(0.5, 24, 10, 0, Math.PI * 2, 0, Math.PI * 0.42),
    cylinder: new THREE.CylinderGeometry(0.5, 0.5, 1, 24),
    gem: new THREE.OctahedronGeometry(0.5),
    tile: new THREE.PlaneGeometry(0.86, 0.86).rotateX(-Math.PI / 2),
  };
  private readonly materials = new Map<string, THREE.Material>();
  private readonly color: (token: string) => string;
  private readonly calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  private readonly observer: ResizeObserver;

  private items = new Map<string, { group: THREE.Group; kind: Kind }>();
  private thieves = new Map<string, Thief>();
  private view: BoomView | null = null;
  /** The newest view handed over, which may still be waiting its turn. */
  private newest: BoomView | null = null;
  private queue: Promise<void> = Promise.resolve();

  private tweens: { start: number; ms: number; run: (t: number) => void; done: () => void }[] = [];
  private bits: { mesh: THREE.Mesh; age: number; life: number; velocity?: THREE.Vector3 }[] = [];
  private shake = 0;
  private yaw = START_YAW;
  private drag: { x: number; y: number; yaw: number; moved: boolean } | null = null;
  private frame = 0;
  private lastTime = 0;
  private disposed = false;

  constructor(
    private readonly host: HTMLElement,
    /** Lobby seat per member, for the table colours. */
    private readonly seatOf: (memberId: string) => number
  ) {
    this.color = cssColors(host);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    const canvas = this.renderer.domElement;
    canvas.style.cssText = "display:block;position:absolute;inset:0;width:100%;height:100%";
    host.appendChild(canvas);

    this.scene.add(this.props, this.marks, this.effects);
    this.scene.add(new THREE.HemisphereLight(this.color("--bh-light"), this.color("--bh-bounce"), 2.1));
    const sun = new THREE.DirectionalLight(this.color("--bh-light"), 2.1);
    sun.position.set(-7, 14, 6);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0006;
    Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9 });
    this.scene.add(sun);
    this.buildFloor();

    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(host);
    this.resize();
    this.frame = requestAnimationFrame(this.tick);
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    this.observer.disconnect();
    // Let anything awaiting playback finish instead of hanging forever.
    for (const tween of this.tweens) tween.done();
    this.tweens = [];
    for (const geometry of Object.values(this.geo)) geometry.dispose();
    for (const material of this.materials.values()) material.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }

  /**
   * Show a view. If it is the turn right after the one on screen, play that
   * turn out first. Resolves once the board matches the view.
   */
  show(view: BoomView): Promise<void> {
    this.newest = view;
    this.queue = this.queue.then(async () => {
      if (this.disposed) return;
      const seen = this.view?.last?.turn ?? 0;
      const log = view.last;
      // Fallen behind (a background tab): jump to the newest instead.
      if (this.view && log && log.turn === seen + 1 && this.newest!.last === log) {
        await this.play(log);
      }
      if (!this.disposed) this.sync(view);
    });
    return this.queue;
  }

  setMarks(marks: Mark[]): void {
    this.marks.clear();
    const opacity: Record<MarkKind, number> = { reach: 0.45, path: 0.95, danger: 0.55 };
    for (const { cell, kind, scale = 1 } of marks) {
      const mesh = new THREE.Mesh(this.geo.tile, this.glow(`--bh-${kind}`, opacity[kind]));
      mesh.scale.set(scale, 1, scale);
      mesh.position.set(cellX(cell), kind === "path" ? 0.035 : kind === "reach" ? 0.028 : 0.02, cellZ(cell));
      this.marks.add(mesh);
    }
  }

  // ── Pointer: drag turns the board, a tap picks a tile ─────────────────────

  pointerDown(x: number, y: number): void {
    this.drag = { x, y, yaw: this.yaw, moved: false };
  }

  pointerMove(x: number, y: number): void {
    if (!this.drag) return;
    if (Math.hypot(x - this.drag.x, y - this.drag.y) > DRAG_PX) this.drag.moved = true;
    if (this.drag.moved) this.yaw = this.drag.yaw - (x - this.drag.x) * 0.008;
  }

  pointerCancel(): void {
    this.drag = null;
  }

  /** The tapped cell, or null if this was a drag or missed the board. */
  pointerUp(x: number, y: number): number | null {
    const drag = this.drag;
    this.drag = null;
    if (!drag || drag.moved) return null;
    const rect = this.host.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(
      new THREE.Vector2(
        ((x - rect.left) / rect.width) * 2 - 1,
        1 - ((y - rect.top) / rect.height) * 2
      ),
      this.camera
    );
    const hit = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
    if (!hit) return null;
    const col = Math.round(hit.x + HALF);
    const row = Math.round(hit.z + HALF);
    const inside = col >= 0 && row >= 0 && col < BOARD_WIDTH && row < BOARD_WIDTH;
    return inside ? row * BOARD_WIDTH + col : null;
  }

  /** A screen direction as a board step, however the board is turned. */
  screenStep(right: number, down: number): { dx: number; dy: number } {
    const quarter = Math.round(this.yaw / (Math.PI / 2)) * (Math.PI / 2);
    const cos = Math.round(Math.cos(quarter));
    const sin = Math.round(Math.sin(quarter));
    return { dx: right * cos + down * sin, dy: down * cos - right * sin };
  }

  // ── Building blocks ───────────────────────────────────────────────────────

  private paint(token: string): THREE.Material {
    let material = this.materials.get(token);
    if (!material) {
      material = new THREE.MeshLambertMaterial({ color: this.color(token) });
      this.materials.set(token, material);
    }
    return material;
  }

  private glow(token: string, opacity: number): THREE.Material {
    const key = `${token}@${opacity}`;
    let material = this.materials.get(key);
    if (!material) {
      material = new THREE.MeshBasicMaterial({
        color: this.color(token), transparent: true, opacity, depthWrite: false,
      });
      this.materials.set(key, material);
    }
    return material;
  }

  private part(
    parent: THREE.Object3D, geometry: THREE.BufferGeometry, token: string,
    scale: Vec, position: Vec, rotation?: Vec
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(geometry, this.paint(token));
    mesh.scale.set(...scale);
    mesh.position.set(...position);
    if (rotation) mesh.rotation.set(...rotation);
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  private buildFloor(): void {
    const { box } = this.geo;
    this.part(this.scene, box, "--bh-base", [BOARD_WIDTH + 1, 0.5, BOARD_WIDTH + 1], [0, -0.33, 0]);
    for (let cell = 0; cell < CELL_COUNT; cell++) {
      const inVault = Math.abs(cellX(cell)) < 2 && Math.abs(cellZ(cell)) < 2;
      const token = `--bh-${inVault ? "carpet" : "tile"}-${cell % 2 ? "a" : "b"}`;
      this.part(this.scene, box, token, [0.97, 0.12, 0.97], [cellX(cell), -0.06, cellZ(cell)]).castShadow = false;
    }
  }

  private item(id: string, kind: Kind, cell: number, value = 0): void {
    this.removeItem(id);
    const g = new THREE.Group();
    const { box, ball, cylinder, gem } = this.geo;
    if (kind === "P") {
      this.part(g, box, "--bh-pillar", [0.94, 0.16, 0.94], [0, 0.08, 0]);
      this.part(g, cylinder, "--bh-stone", [0.62, 0.5, 0.62], [0, 0.36, 0]);
      this.part(g, box, "--bh-pillar", [0.8, 0.14, 0.8], [0, 0.66, 0]);
    } else if (kind === "c") {
      this.part(g, box, "--bh-crate", [0.8, 0.72, 0.8], [0, 0.37, 0]);
      for (const z of [-0.37, 0.37]) {
        for (const y of [0.08, 0.68]) this.part(g, box, "--bh-crate-trim", [0.86, 0.11, 0.1], [0, y, z]);
      }
      for (const x of [-0.37, 0.37]) this.part(g, box, "--bh-crate-trim", [0.1, 0.7, 0.1], [x, 0.38, 0.37]);
    } else if (kind === "w") {
      this.part(g, box, "--bh-steel", [1, 1, 1], [0, 0.5, 0]);
      for (const y of [0.1, 1]) this.part(g, box, "--bh-steel-trim", [1.02, 0.14, 1.02], [0, y, 0]);
      for (const x of [-0.3, 0.3]) this.part(g, ball, "--bh-stone", [0.13, 0.13, 0.13], [x, 0.55, 0.5]);
    } else if (kind === "bomb") {
      this.part(g, ball, "--bh-bomb", [0.62, 0.62, 0.62], [0, 0.34, 0]);
      this.part(g, cylinder, "--bh-steel", [0.2, 0.12, 0.2], [0, 0.66, 0]);
      this.part(g, ball, "--bh-fire-cool", [0.16, 0.16, 0.16], [0.08, 0.8, 0]);
    } else if (value >= 8) {
      this.part(g, gem, "--bh-gem", [0.62, 0.75, 0.62], [0, 0.5, 0]);
    } else if (value >= 3) {
      const bars: Vec[] = [[-0.16, 0.1, 0], [0.16, 0.1, 0], [0, 0.28, 0]];
      for (const at of bars) this.part(g, box, "--bh-gold", [0.28, 0.16, 0.52], at);
    } else {
      for (let i = 0; i < 3; i++) {
        this.part(g, cylinder, "--bh-gold", [0.36, 0.07, 0.36], [i * 0.05, 0.05 + i * 0.08, 0]);
      }
    }
    g.position.set(cellX(cell), 0, cellZ(cell));
    this.props.add(g);
    this.items.set(id, { group: g, kind });
  }

  private removeItem(id: string): void {
    const item = this.items.get(id);
    if (!item) return;
    this.props.remove(item.group);
    this.items.delete(id);
  }

  /**
   * A thief: a smooth, blank head under a beanie in the seat's colour. No face,
   * on purpose (design/gdd/boom-heist-core.md > Visual) — and nothing that can
   * be mistaken for one from above, which is why there are no ears or buttons.
   * The sack on the back says which way it's going.
   */
  private thief(memberId: string): Thief {
    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);
    root.scale.setScalar(1.3);
    const seat = `--chart-${this.seatOf(memberId)}`;
    const { ball, cap, cylinder } = this.geo;
    this.part(body, cylinder, seat, [0.5, 0.34, 0.44], [0, 0.32, 0]);
    this.part(body, ball, seat, [0.5, 0.4, 0.44], [0, 0.49, 0]);
    for (const side of [-1, 1]) {
      this.part(body, ball, "--bh-boots", [0.2, 0.15, 0.28], [side * 0.13, 0.08, 0.04]);
      this.part(body, ball, seat, [0.15, 0.3, 0.16], [side * 0.27, 0.4, 0.06], [0, 0, side * 0.35]);
    }
    this.part(body, ball, "--bh-skin", [0.58, 0.58, 0.56], [0, 0.86, 0]);
    this.part(body, cap, seat, [0.64, 0.68, 0.62], [0, 0.87, 0]);
    this.part(body, cylinder, seat, [0.65, 0.09, 0.63], [0, 0.95, 0]);
    const sack = this.part(body, ball, "--bh-sack", [0.1, 0.1, 0.1], [-0.16, 0.5, -0.27]);
    this.props.add(root);
    return { root, body, sack };
  }

  private van(memberId: string, home: number): THREE.Group {
    const g = new THREE.Group();
    const seat = `--chart-${this.seatOf(memberId)}`;
    const { box, cylinder } = this.geo;
    this.part(g, box, seat, [0.97, 0.14, 0.97], [0, -0.06, 0]);
    g.position.set(cellX(home), 0, cellZ(home));
    const van = new THREE.Group();
    this.part(van, box, seat, [1, 0.6, 1.5], [0, 0.5, 0]);
    this.part(van, box, seat, [0.96, 0.35, 0.5], [0, 0.32, 0.9]);
    this.part(van, box, "--bh-bomb", [0.86, 0.28, 0.06], [0, 0.6, 0.76]);
    this.part(van, box, "--bh-stone", [1.02, 0.12, 1.52], [0, 0.5, 0]);
    for (const x of [-0.45, 0.45]) {
      for (const z of [-0.45, 0.75]) {
        this.part(van, cylinder, "--bh-bomb", [0.36, 0.14, 0.36], [x, 0.18, z], [0, 0, Math.PI / 2]);
      }
    }
    van.position.set(Math.sign(cellX(home)) * 1.35, -0.3, -Math.sign(cellZ(home)) * 0.2);
    van.rotation.y = cellZ(home) < 0 ? 0 : Math.PI;
    g.add(van);
    return g;
  }

  private setBag(memberId: string, bag: number): void {
    const size = Math.min(0.2 + bag * 0.04, 0.72);
    this.thieves.get(memberId)?.sack.scale.set(size, size * 1.1, size);
  }

  // ── Showing a view ────────────────────────────────────────────────────────

  private sync(view: BoomView): void {
    if (!this.view) {
      for (const seat of view.seats) {
        this.scene.add(this.van(seat.memberId, seat.home));
        const thief = this.thief(seat.memberId);
        thief.root.rotation.y = cellZ(seat.home) > 0 ? Math.PI : 0;
        this.thieves.set(seat.memberId, thief);
      }
    }
    for (const id of [...this.items.keys()]) this.removeItem(id);
    view.terrain.forEach((t, cell) => {
      if (t !== ".") this.item(`t${cell}`, t, cell);
    });
    for (const { cell, value } of view.loot) this.item(`l${cell}`, "loot", cell, value);
    for (const { cell } of view.bombs) this.item(`b${cell}`, "bomb", cell);
    for (const seat of view.seats) {
      const thief = this.thieves.get(seat.memberId)!;
      thief.root.visible = !seat.quit;
      // Thieves sharing a tile stand around it instead of inside each other.
      const group = view.seats.filter((s) => !s.quit && s.cell === seat.cell);
      const angle = (group.indexOf(seat) / group.length) * Math.PI * 2;
      const radius = group.length > 1 ? 0.28 : 0;
      thief.root.position.set(
        cellX(seat.cell) + Math.cos(angle) * radius, 0,
        cellZ(seat.cell) + Math.sin(angle) * radius
      );
      thief.body.rotation.z = seat.stunned ? Math.PI / 2.3 : 0;
      this.setBag(seat.memberId, seat.bag);
    }
    this.view = view;
  }

  /** Act out one turn, starting from the view on screen. */
  private async play(log: TurnLog): Promise<void> {
    const bags = new Map(this.view!.seats.map((s) => [s.memberId, s.bag]));
    const change = (id: string, by: number) => {
      bags.set(id, (bags.get(id) ?? 0) + by);
      this.setBag(id, bags.get(id)!);
    };
    const arrive = (step: number) => {
      for (const grab of log.grabs.filter((g) => g.step === step)) {
        this.removeItem(`l${grab.cell}`);
        change(grab.id, grab.value);
      }
      for (const bank of log.banks.filter((b) => b.step === step)) change(bank.id, -bank.value);
    };

    for (const { cell } of log.bombs) this.item(`b${cell}`, "bomb", cell);
    arrive(0);
    const steps = Math.max(0, ...log.walks.map((w) => w.path.length));
    for (let i = 0; i < steps; i++) {
      const walkers = log.walks.flatMap(({ id, path }) => {
        const thief = this.thieves.get(id);
        if (path[i] === undefined || !thief) return [];
        const from = thief.root.position.clone();
        const to = new THREE.Vector3(cellX(path[i]), 0, cellZ(path[i]));
        thief.root.rotation.y = Math.atan2(to.x - from.x, to.z - from.z);
        return [{ thief, from, to }];
      });
      await this.tween(STEP_MS, (t) => {
        for (const { thief, from, to } of walkers) {
          thief.root.position.lerpVectors(from, to, t);
          if (!this.calm) thief.root.position.y = Math.sin(t * Math.PI) * 0.28;
        }
      });
      if (this.disposed) return;
      arrive(i + 1);
    }
    for (const { id, fromId, value } of log.pickpockets) {
      change(id, value);
      change(fromId, -value);
    }
    if (log.blast.length === 0) return;

    await this.tween(PAUSE_MS, () => {});
    if (this.disposed) return;
    for (const cell of log.blast) {
      this.removeItem(`b${cell}`);
      this.explode(cell);
    }
    if (!this.calm) this.shake = 0.35;
    for (const { cell } of log.broken) this.removeItem(`t${cell}`);
    for (const { id, dropped } of log.hits) {
      const thief = this.thieves.get(id);
      if (thief) thief.body.rotation.z = Math.PI / 2.3;
      change(id, -dropped);
    }
    await this.tween(BLAST_MS, () => {});
  }

  private explode(cell: number): void {
    const fire = new THREE.Mesh(
      this.geo.ball,
      new THREE.MeshBasicMaterial({ color: this.color("--bh-fire-hot"), transparent: true })
    );
    fire.position.set(cellX(cell), 0.4, cellZ(cell));
    this.effects.add(fire);
    this.bits.push({ mesh: fire, age: 0, life: 0.5 });
    if (this.calm) return;
    const debris = ["--bh-fire-cool", "--bh-crate-trim", "--bh-stone"];
    for (let i = 0; i < 5; i++) {
      const size = 0.08 + Math.random() * 0.12;
      const mesh = this.part(this.effects, this.geo.box, debris[i % 3], [size, size, size], [cellX(cell), 0.5, cellZ(cell)]);
      const velocity = new THREE.Vector3((Math.random() - 0.5) * 5, 3 + Math.random() * 4, (Math.random() - 0.5) * 5);
      this.bits.push({ mesh, age: 0, life: 0.9, velocity });
    }
  }

  // ── Frame ─────────────────────────────────────────────────────────────────

  private tween(ms: number, run: (t: number) => void): Promise<void> {
    return new Promise((done) => {
      this.tweens.push({ start: performance.now(), ms, run, done });
    });
  }

  private resize(): void {
    const { clientWidth: width, clientHeight: height } = this.host;
    if (width === 0 || height === 0) return;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  private tick = (now: number): void => {
    this.frame = requestAnimationFrame(this.tick);
    const dt = Math.min((now - this.lastTime) / 1000, 0.05);
    this.lastTime = now;

    const running = this.tweens;
    this.tweens = [];
    for (const tween of running) {
      const t = Math.min(1, Math.max(0, (performance.now() - tween.start) / tween.ms));
      tween.run(t);
      if (t < 1) this.tweens.push(tween);
      else tween.done();
    }

    this.bits = this.bits.filter((bit) => {
      bit.age += dt;
      const t = bit.age / bit.life;
      if (t >= 1) {
        this.effects.remove(bit.mesh);
        // Fire fades, so each one owns its material; debris shares painted ones.
        if (!bit.velocity) (bit.mesh.material as THREE.Material).dispose();
        return false;
      }
      if (bit.velocity) {
        bit.velocity.y -= 14 * dt;
        bit.mesh.position.addScaledVector(bit.velocity, dt);
        bit.mesh.position.y = Math.max(0.05, bit.mesh.position.y);
        bit.mesh.rotation.x += dt * 8;
      } else {
        const fire = bit.mesh.material as THREE.MeshBasicMaterial;
        bit.mesh.scale.setScalar(0.5 + Math.sin(t * Math.PI) * 0.95);
        fire.opacity = 1 - t * t;
        fire.color.set(this.color(t < 0.3 ? "--bh-fire-hot" : t < 0.6 ? "--bh-fire" : "--bh-fire-cool"));
      }
      return true;
    });

    if (!this.calm) {
      const s = now / 1000;
      for (const { group, kind } of this.items.values()) {
        if (kind === "loot") group.rotation.y = s * 1.2;
        if (kind === "bomb") group.scale.setScalar(1 + Math.sin(s * 12) * 0.05);
      }
      let i = 0;
      for (const { body } of this.thieves.values()) body.scale.y = 1 + Math.sin(s * 4 + i++) * 0.025;
    }
    this.shake = Math.max(0, this.shake - dt);

    // Far enough back to fit the board and its vans at any shape of screen.
    const reach = Math.max(7.9, 9.1 / this.camera.aspect) / Math.tan((Math.PI * 14) / 180);
    this.camera.position.set(
      Math.sin(this.yaw) * Math.cos(TILT) * reach + Math.sin(now) * this.shake * 0.5,
      Math.sin(TILT) * reach,
      Math.cos(this.yaw) * Math.cos(TILT) * reach
    );
    this.camera.lookAt(0, 0, 0.2);
    this.renderer.render(this.scene, this.camera);
  };
}
