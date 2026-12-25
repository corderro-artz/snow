import * as T from "three";
import { fittingFrame } from "./fitting-frame";
import type { Goodie, GoodieId } from "./goodies";
import { EnsembleLibrary, disposeModel, type Ensemble } from "./ensemble";
import type { Catalog, Outfit } from "./wardrobe";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { GlobeSim, clamp, DEFAULT_FLAKES, MAX_FLAKES } from "./physics";
import { type Preferences, snowColors } from "./preferences";
import type { State } from "./config";
const rand = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};
const base = new URL(".", document.baseURI);
export class GlobeView {
  readonly sim: GlobeSim;
  private renderer: T.WebGLRenderer;
  private scene = new T.Scene();
  private camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 30);
  private hero = new T.Group();
  private props = new Map<GoodieId, T.Group>();
  private propSources = new Map<GoodieId, Promise<T.Object3D>>();
  private forest = new T.Group();
  private layer: T.InstancedMesh;
  private glitter: T.InstancedMesh;
  private model: T.Object3D | undefined;
  private restBasis: { center: T.Vector3; size: number } | undefined;
  private cache = new Map<string, Promise<T.Object3D>>();
  private wardrobe = new EnsembleLibrary();
  private wearing?: Ensemble;
  private loader = new GLTFLoader();
  private swap = 0;
  private o = new T.Object3D();
  private req = 0;
  private clock = 0;
  private ro: ResizeObserver;
  private slow = 0;
  private scale = 1;
  private screenRatio = 1;
  private ray = new T.Raycaster();
  private fittingPanel: DOMRect | null = null;
  private fittingWardrobe = false;
  private fit: ReturnType<typeof fittingFrame> = null;
  private quietFit: {
    x: number;
    y: number;
    width: number;
    height: number;
  } | null = null;
  private updateFitting() {
    const panel = this.fittingPanel,
      c = this.canvas.getBoundingClientRect();
    this.fit =
      panel && this.fittingWardrobe
        ? fittingFrame(c.width, c.height, {
            left: panel.left - c.left,
            top: panel.top - c.top,
          })
        : null;
    this.quietFit = null;
    // Quiet objects cannot drift out of the way of controls. Fit the entire
    // chamber display into the uncovered area without changing simulation.
    if (panel && !this.fittingWardrobe && c.width && c.height) {
      const left = panel.left - c.left,
        top = panel.top - c.top;
      const sheet = left < c.width * 0.2 && top > c.height * 0.22;
      const areaW = sheet ? c.width : left;
      // Leave room for the three top controls in the portrait sheet.
      const inset = sheet ? 65 : 0;
      const areaH = sheet ? top - inset : c.height;
      if (areaW > 48 && areaH > 60) {
        this.quietFit = {
          x: (areaW - c.width) / c.height,
          y: 1 - (areaH + 2 * inset) / c.height,
          width: (1.88 * areaW) / c.height,
          height: (1.88 * areaH) / c.height,
        };
      }
    }
  }
  setFittingPanel(panel: DOMRect | null, wardrobe = true) {
    this.fittingPanel = panel;
    this.fittingWardrobe = wardrobe;
    this.updateFitting();
    if (this.running) this.paint();
  }
  private glow: T.Sprite;
  private trees: T.Mesh[] = [];
  private stars: T.Points;
  running = true;
  constructor(
    private canvas: HTMLCanvasElement,
    quiet: boolean,
  ) {
    this.renderer = new T.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      powerPreference: "low-power",
    });
    this.updateGoodieList();
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = T.SRGBColorSpace;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.65));
    this.renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
    this.camera.position.z = 8;
    this.camera.updateMatrixWorld();
    this.scene.add(this.hero, this.forest);
    this.scene.add(new T.HemisphereLight(0xfff5e9, 0xb5cbd3, 1.85));
    const key = new T.DirectionalLight(0xffedda, 1.4);
    key.position.set(-3, 5, 8);
    this.scene.add(key);
    const rim = new T.DirectionalLight(0xc5e6e5, 0.78);
    rim.position.set(4, 2, -4);
    this.scene.add(rim);
    this.sim = new GlobeSim(DEFAULT_FLAKES, rand(73625));
    this.sim.quiet = quiet;
    const plane = new T.PlaneGeometry(1, 1);
    const snowmat = new T.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.94,
      depthWrite: false,
      side: T.DoubleSide,
    });
    const glittermat = new T.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
      side: T.DoubleSide,
    });
    this.layer = new T.InstancedMesh(
      plane,
      snowmat,
      MAX_FLAKES - Math.ceil(MAX_FLAKES / 4),
    );
    this.glitter = new T.InstancedMesh(
      plane,
      glittermat,
      Math.ceil(MAX_FLAKES / 4),
    );
    for (const m of [this.layer, this.glitter]) {
      m.instanceMatrix.setUsage(T.DynamicDrawUsage);
      m.frustumCulled = false;
      this.scene.add(m);
    }
    const glowCanvas = document.createElement("canvas");
    glowCanvas.width = 64;
    glowCanvas.height = 64;
    const ctx = glowCanvas.getContext("2d")!;
    const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, "rgba(255,223,169,.29)");
    grad.addColorStop(0.4, "rgba(255,217,156,.10)");
    grad.addColorStop(1, "rgba(255,219,166,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
    this.glow = new T.Sprite(
      new T.SpriteMaterial({
        map: new T.CanvasTexture(glowCanvas),
        transparent: true,
        depthWrite: false,
      }),
    );
    this.glow.scale.set(1, 1, 1);
    this.scene.add(this.glow);
    const r = rand(231);
    let xy = [];
    for (let i = 0; i < 135; i++) xy.push(2 * r() - 1, 2 * r() - 1, -2.1);
    const geom = new T.BufferGeometry();
    geom.setAttribute("position", new T.Float32BufferAttribute(xy, 3));
    this.stars = new T.Points(
      geom,
      new T.PointsMaterial({
        color: 0xd1d8ca,
        size: 0.0035,
        transparent: true,
        opacity: 0.4,
      }),
    );
    this.scene.add(this.stars);
    this.makeForest();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);
    this.resize();
    if (!this.sim.quiet) this.req = requestAnimationFrame(this.frame);
    document.addEventListener("visibilitychange", this.visibility);
  }
  private makeForest() {
    const r = rand(1251);
    // Layered fir silhouettes, cut into stepped boughs rather than stretching square blocks.
    const shape = new T.Shape();
    const outline = [
      [0, 1],
      [0.1, 0.78],
      [0.06, 0.78],
      [0.17, 0.56],
      [0.1, 0.56],
      [0.25, 0.29],
      [0.15, 0.29],
      [0.31, 0.08],
      [0.055, 0.08],
      [0.055, 0],
      [-0.055, 0],
      [-0.055, 0.08],
      [-0.31, 0.08],
      [-0.15, 0.29],
      [-0.25, 0.29],
      [-0.1, 0.56],
      [-0.17, 0.56],
      [-0.06, 0.78],
      [-0.1, 0.78],
    ];
    outline.forEach(([x, y], i) =>
      i ? shape.lineTo(x, y) : shape.moveTo(x, y),
    );
    shape.closePath();
    const geo = new T.ShapeGeometry(shape);
    const treeCount = 46;
    const mesh = new T.InstancedMesh(
      geo,
      new T.MeshBasicMaterial({ side: T.DoubleSide }),
      treeCount,
    );
    for (let i = 0; i < treeCount; i++) {
      const row = i >= 23 ? 1 : 0;
      const x = -1.09 + (2.18 * (i % 23)) / 22 + (r() - 0.5) * 0.047,
        h = (0.14 + r() * 0.22) * (row ? 0.94 : 1),
        y = -0.9 + 0.036 * Math.cos(x * 4 + row * 2) - row * 0.03;
      this.o.position.set(x, y, -1.5 + row * 0.33);
      this.o.rotation.set(0, 0, 0);
      this.o.scale.set(h * 0.85, h, 1);
      this.o.updateMatrix();
      mesh.setMatrixAt(i, this.o.matrix);
      mesh.setColorAt(i, new T.Color(row ? "#204952" : "#315b64"));
    }
    this.forest.add(mesh);
    for (let row = 0; row < 2; row++) {
      const sh = new T.Shape();
      sh.moveTo(-1.15, -1.06);
      for (let i = 0; i <= 140; i++) {
        const x = -1.15 + (2.3 * i) / 140;
        sh.lineTo(
          x,
          -0.86 -
            0.07 * row +
            0.045 * Math.sin(x * 3.8 + row * 1.9) +
            0.008 * Math.sin(x * 10),
        );
      }
      sh.lineTo(1.15, -1.06);
      sh.closePath();
      const bank = new T.Mesh(
        new T.ShapeGeometry(sh),
        new T.MeshBasicMaterial({ color: row ? 0x739598 : 0x557b81 }),
      );
      bank.position.z = -0.94 + row * 0.04;
      this.forest.add(bank);
      this.trees.push(bank);
    }
  }
  private resize() {
    let w = this.canvas.clientWidth,
      h = this.canvas.clientHeight;
    if (!w || !h) return;
    this.screenRatio = w / h;
    this.renderer.setSize(w, h, false);
    this.camera.left = -w / h;
    this.camera.right = w / h;
    this.camera.updateProjectionMatrix();
    this.forest.scale.x = w / h;
    this.stars.scale.x = w / h;
    this.sim.resize(w / h);
    this.scale = this.sim.heroSize();
    this.paint();
  }
  private visibility = () => {
    cancelAnimationFrame(this.req);
    this.clock = 0;
    if (!document.hidden && this.running && !this.sim.quiet)
      this.req = requestAnimationFrame(this.frame);
  };
  private frame = (now: number) => {
    if (!this.running || document.hidden || this.sim.quiet) return;
    const dt = this.clock ? (now - this.clock) / 1000 : 0;
    this.clock = now;
    if (dt > 0.029 && dt < 0.2) this.slow += dt;
    else this.slow = Math.max(0, this.slow - dt * 0.18);
    if (this.slow > 3 && this.renderer.getPixelRatio() > 1) {
      this.renderer.setPixelRatio(1);
      this.resize();
      this.slow = 0;
    }
    this.sim.advance(dt);
    this.paint();
    this.req = requestAnimationFrame(this.frame);
  };
  private paint() {
    const sim = this.sim,
      o = this.o,
      p = sim.displayPosition(),
      t = sim.t;
    this.scale = sim.heroSize();
    this.hero.position.set(p.x, p.y, p.z);
    this.hero.scale.setScalar(this.scale);
    if (sim.quiet) this.hero.rotation.set(0.015, -0.1, 0);
    else this.hero.quaternion.copy(sim.roll.q);
    this.canvas.dataset.rotation = this.hero.quaternion
      .toArray()
      .map((v) => v.toFixed(5))
      .join(",");
    this.canvas.dataset.rollResting = String(sim.roll.resting);
    const format = (v: { x: number; y: number; z: number }) =>
      [v.x, v.y, v.z].map((n) => n.toFixed(4)).join(",");
    this.canvas.dataset.bodyPosition = format(sim.body.p);
    this.canvas.dataset.bodyVelocity = format(sim.body.v);
    this.canvas.dataset.bodyBounds = format(sim.heroBounds());
    this.canvas.dataset.floatMode = sim.floatMode;
    this.canvas.dataset.floatPhase =
      sim.floatMode === "center" ? "center" : sim.floatPhase;
    this.canvas.dataset.rollVelocity = sim.roll.omega.length().toFixed(4);
    const fit = this.fit,
      aperture = sim.quiet ? this.quietFit : null;
    let quietFit: { x: number; y: number; scale: number } | null = null;
    if (aperture) {
      // Exact still poses are centered in their free area; do not shrink to
      // fit empty space elsewhere in a very wide chamber.
      const hx = ((sim.shape.x + 0.15 * sim.shape.z) * this.scale) / 2,
        hy = ((sim.shape.y + 0.04 * sim.shape.z) * this.scale) / 2;
      let left = p.x - hx,
        right = p.x + hx,
        bottom = p.y - hy,
        top = p.y + hy;
      for (const b of sim.goodies.bodies) {
        left = Math.min(left, b.p.x - b.extent.x);
        right = Math.max(right, b.p.x + b.extent.x);
        bottom = Math.min(bottom, b.p.y - b.extent.y);
        top = Math.max(top, b.p.y + b.extent.y);
      }
      const scale = Math.min(
        1,
        aperture.width / Math.max(0.01, right - left),
        aperture.height / Math.max(0.01, top - bottom),
      );
      quietFit = {
        x: aperture.x - ((left + right) * scale) / 2,
        y: aperture.y - ((top + bottom) * scale) / 2,
        scale,
      };
    }
    if (fit) {
      this.hero.position.set(fit.x, fit.y, p.z);
      // A crown or pom can rise beyond the unadorned head. Fit the actual
      // current native bounds above/beside the menu, not just a bare mannequin.
      const extent = Math.max(
        1,
        sim.shape.y + Math.abs(sim.shape.z) * 0.025,
        (sim.shape.x + 0.19 * sim.shape.z) / 0.62,
      );
      this.hero.scale.setScalar(fit.scale / extent);
      this.hero.rotation.set(0.025, -0.19, 0);
    } else if (quietFit) {
      this.hero.position.set(
        p.x * quietFit.scale + quietFit.x,
        p.y * quietFit.scale + quietFit.y,
        p.z,
      );
      this.hero.scale.setScalar(this.scale * quietFit.scale);
    }
    for (const b of sim.goodies.bodies) {
      const obj = this.props.get(b.id);
      if (!obj) continue;
      obj.visible = !fit;
      obj.position.copy(b.p);
      obj.quaternion.copy(b.q);
      obj.scale.setScalar(b.scale);
      if (quietFit) {
        obj.position.x = b.p.x * quietFit.scale + quietFit.x;
        obj.position.y = b.p.y * quietFit.scale + quietFit.y;
        obj.scale.multiplyScalar(quietFit.scale);
      }
    }
    this.glow.position.copy(this.hero.position);
    this.glow.position.z -= 0.48;
    this.glow.scale.setScalar(this.hero.scale.x * 1.6);
    let n = 0,
      g = 0;
    for (const f of sim.flakes) {
      let s = (f.glitter ? 0.0085 : 0.0065) * (1 + 0.5 * Math.sin(f.seed));
      o.position.set(f.p.x, f.p.y, f.p.z);
      if (f.glitter) {
        o.rotation.set(0, 0, Math.PI / 4 + t * 0.24 + f.seed);
        o.scale.set(
          s * (0.28 + 0.72 * Math.abs(Math.cos(t * 0.97 + f.seed))),
          s,
          1,
        );
      } else if (f.settled) {
        // Packed snow lies still in soft clumps rather than rotating in place.
        o.rotation.set(0, 0, 0.2 * Math.sin(f.seed));
        o.scale.set(0.014 + s * 1.3, 0.006 + s * 0.75, 1);
      } else {
        o.rotation.set(0, 0, f.seed + t * 0.1);
        o.scale.set(s, s, 1);
      }
      o.updateMatrix();
      if (f.glitter) this.glitter.setMatrixAt(g++, o.matrix);
      else this.layer.setMatrixAt(n++, o.matrix);
    }
    this.layer.count = n;
    this.glitter.count = g;
    const snow = String(sim.flakes.length),
      settled = String(sim.settledCount);
    if (this.canvas.dataset.snowCount !== snow)
      this.canvas.dataset.snowCount = snow;
    if (this.canvas.dataset.groundCount !== settled)
      this.canvas.dataset.groundCount = settled;
    // Only transfer matrices that are drawn. The doubled cap need not double
    // per-frame GPU uploads for existing saved or fresh default densities.
    for (const mesh of [this.layer, this.glitter]) {
      if (!mesh.count) continue;
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceMatrix.addUpdateRange(0, mesh.count * 16);
      mesh.instanceMatrix.needsUpdate = true;
    }
    this.renderer.render(this.scene, this.camera);
  }
  async outfit(c: Catalog, o: Outfit, valid: () => boolean) {
    const ticket = ++this.swap;
    const next = await this.wardrobe.prepare(c, o);
    if (!this.running || ticket !== this.swap || !valid()) {
      next.dispose();
      return false;
    }
    // All modules use NFTY's common minimum pivot. Keep framing fixed across hair and footwear.
    const h = 124 * 0.0125;
    const pivot = new T.Group();
    pivot.position.y = -h / 2;
    pivot.add(next.group);
    const group = new T.Group();
    group.add(pivot);
    group.scale.setScalar(1 / h);
    // Use native mesh bounds, centered on the same shared pivot used by all choices.
    const box = new T.Box3().setFromObject(group);
    this.sim.shape = {
      x: 2 * Math.max(Math.abs(box.min.x), Math.abs(box.max.x)),
      y: 2 * Math.max(Math.abs(box.min.y), Math.abs(box.max.y)),
      z: 2 * Math.max(Math.abs(box.min.z), Math.abs(box.max.z)),
    };
    this.sim.resize(this.screenRatio);
    this.scale = this.sim.heroSize();
    if (this.model) this.hero.remove(this.model);
    this.wearing?.dispose();
    this.wearing = next;
    this.model = group;
    this.hero.add(group);
    this.paint();
    return true;
  }
  async state(s: State) {
    const ticket = ++this.swap;
    let ref = this.cache.get(s.model);
    if (!ref) {
      ref = this.loader
        .loadAsync(new URL(s.model, base).href)
        .then((g) => g.scene);
      this.cache.set(s.model, ref);
    }
    let next: T.Object3D;
    try {
      next = await ref;
    } catch (e) {
      this.cache.delete(s.model);
      throw e;
    }
    if (ticket !== this.swap || !this.running) return false;
    if (!this.restBasis) {
      const box = new T.Box3().setFromObject(next);
      const size = box.getSize(new T.Vector3());
      const max = Math.max(size.x, size.y, size.z);
      if (!Number.isFinite(max) || max <= 0) throw Error("Empty model");
      this.restBasis = { center: box.getCenter(new T.Vector3()), size: max };
      this.sim.shape = {
        x: Math.max(0.1, size.x / max),
        y: Math.max(0.1, size.y / max),
        z: Math.max(0.1, size.z / max),
      };
      this.sim.resize(this.screenRatio);
      this.scale = this.sim.heroSize();
    }
    if (this.model) this.hero.remove(this.model);
    const group = new T.Group();
    const pivot = new T.Group();
    pivot.add(next);
    pivot.position.copy(this.restBasis.center).multiplyScalar(-1);
    group.add(pivot);
    group.scale.setScalar(1 / this.restBasis.size);
    this.hero.add(group);
    this.model = group;
    this.paint();
    return true;
  }
  async placeGoodie(item: Goodie, valid: () => boolean) {
    let source = this.propSources.get(item.id);
    if (!source) {
      source = this.loader
        .loadAsync(new URL(item.model, base).href)
        .then((g) => g.scene);
      this.propSources.set(item.id, source);
    }
    let model: T.Object3D;
    try {
      model = await source;
    } catch (e) {
      if (this.propSources.get(item.id) === source)
        this.propSources.delete(item.id);
      throw e;
    }
    if (!this.running || !valid()) return false;
    if (this.props.has(item.id)) return true;
    // The native export uses a centered pivot and world-unit size; verify both
    // to keep rendered skins and collision hulls registered even on unusual poses.
    const bbox = new T.Box3().setFromObject(model),
      size = bbox.getSize(new T.Vector3());
    if (item.size.some((v, i) => Math.abs(v - size.getComponent(i)) > 0.002))
      throw Error("Goodie dimensions do not match");
    const mesh = model.clone(true),
      node = new T.Group();
    mesh.position.sub(bbox.getCenter(new T.Vector3()));
    node.add(mesh);
    node.userData.goodie = item.id;
    this.sim.goodies.add(item.id, size.multiplyScalar(0.5), this.screenRatio);
    this.scene.add(node);
    this.props.set(item.id, node);
    this.updateGoodieList();
    this.paint();
    return true;
  }
  removeGoodie(id: GoodieId) {
    const node = this.props.get(id);
    if (!node) return;
    this.scene.remove(node);
    this.props.delete(id);
    this.sim.goodies.remove(id);
    this.updateGoodieList();
    if (this.running) this.paint();
  }
  private updateGoodieList() {
    this.canvas.dataset.goodies = [...this.props.keys()].sort().join(",");
  }
  hitTarget(x: number, y: number): GoodieId | "figure" | undefined {
    const b = this.canvas.getBoundingClientRect();
    this.ray.setFromCamera(
      new T.Vector2(
        ((x - b.left) / b.width) * 2 - 1,
        1 - ((y - b.top) / b.height) * 2,
      ),
      this.camera,
    );
    const nodes: T.Object3D[] = [...this.props.values()].filter(
      (p) => p.visible,
    );
    if (this.model) nodes.push(this.model);
    let obj: T.Object3D | null =
      this.ray.intersectObjects(nodes, true)[0]?.object ?? null;
    while (obj) {
      if (obj.userData.goodie) return obj.userData.goodie as GoodieId;
      if (obj === this.model) return "figure";
      obj = obj.parent;
    }
    return undefined;
  }
  applyPreferences(p: Preferences) {
    this.sim.freeRoll = p.freeRoll;
    this.sim.setMotion(p.floatMode, p.response);
    this.sim.setSnowCount(p.snow);
    this.sim.setGroundLimit(p.ground);
    const colors = snowColors(p);
    const c = new T.Color();
    for (const m of [this.layer, this.glitter]) {
      const capacity = m.instanceMatrix.count;
      for (let i = 0; i < capacity; i++)
        m.setColorAt(i, c.set(colors[i % colors.length]));
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
    this.forest.visible =
      p.wallpaper === "aurora" || p.wallpaper === "evergreen";
    this.stars.visible = p.wallpaper !== "frost" && p.wallpaper !== "bokeh";
    this.paint();
  }
  setQuiet(quiet: boolean) {
    if (this.sim.quiet === quiet) return;
    this.sim.quiet = quiet;
    if (quiet) {
      this.sim.roll.reset();
      this.sim.body.v.x = 0;
      this.sim.body.v.y = 0;
      this.sim.body.v.z = 0;
      this.sim.setTilt({ x: 0, y: -0.72, z: -0.65 });
      this.sim.resize(this.screenRatio);
    }
    cancelAnimationFrame(this.req);
    this.clock = 0;
    this.paint();
    if (!quiet && this.running && !document.hidden)
      this.req = requestAnimationFrame(this.frame);
  }
  get aspect() {
    return this.screenRatio;
  }
  dispose() {
    this.running = false;
    ++this.swap;
    cancelAnimationFrame(this.req);
    this.ro.disconnect();
    document.removeEventListener("visibilitychange", this.visibility);
    this.wearing?.dispose();
    this.wardrobe.close();
    this.props.clear();
    this.sim.goodies.clear();
    for (const src of this.propSources.values())
      void src.then(disposeModel, () => {});
    this.propSources.clear();
    this.renderer.dispose();
  }
}
