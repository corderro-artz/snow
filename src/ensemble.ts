import * as T from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import {
  wornModules,
  moduleDyes,
  recolor,
  type Outfit,
  type Catalog,
} from "./wardrobe";
type Entry = { refs: number; object: Promise<T.Object3D>; used: number };
type Lease = { root: T.Object3D; drop: () => void };
export type Ensemble = { group: T.Group; dispose: () => void };
function materials(node: T.Object3D, f: (m: T.MeshStandardMaterial) => void) {
  node.traverse((x) => {
    if (x instanceof T.Mesh) {
      for (const m of Array.isArray(x.material) ? x.material : [x.material])
        f(m);
    }
  });
}
export function disposeModel(o: T.Object3D) {
  const geo = new Set<T.BufferGeometry>(),
    mat = new Set<T.MeshStandardMaterial>(),
    tex = new Set<T.Texture>();
  o.traverse((x) => {
    if (x instanceof T.Mesh) geo.add(x.geometry);
  });
  materials(o, (m) => {
    mat.add(m);
    for (const v of Object.values(m)) if (v instanceof T.Texture) tex.add(v);
  });
  for (const g of geo) g.dispose();
  for (const m of mat) m.dispose();
  for (const t of tex) {
    t.dispose();
    const image = t.image as ImageBitmap | undefined;
    image?.close?.();
  }
}
/** A source lease protects shared geometry/materials while visible or being staged. */
export class EnsembleLibrary {
  private sources = new Map<string, Entry>();
  private tick = 0;
  private stopped = false;
  private loader = new GLTFLoader();
  private async lease(path: string): Promise<Lease> {
    if (this.stopped) throw Error("Closed");
    let e = this.sources.get(path);
    if (!e) {
      const entry: Entry = {
        refs: 0,
        used: 0,
        object: this.loader
          .loadAsync(new URL(path, document.baseURI).href)
          .then((g) => g.scene),
      };
      e = entry;
      this.sources.set(path, entry);
    }
    e.refs++;
    e.used = ++this.tick;
    const entry = e;
    try {
      const root = await e.object;
      let released = false;
      return {
        root,
        drop: () => {
          if (released) return;
          released = true;
          entry.refs--;
          this.trim();
        },
      };
    } catch (err) {
      entry.refs--;
      if (this.sources.get(path) === entry) this.sources.delete(path);
      throw err;
    }
  }
  private trim() {
    const free = [...this.sources]
      .filter(([, v]) => !v.refs)
      .sort((a, b) => a[1].used - b[1].used);
    for (const [url, e] of free) {
      if (!this.stopped && this.sources.size <= 14) break;
      this.sources.delete(url);
      void e.object.then(disposeModel, () => {});
    }
  }
  async prepare(c: Catalog, o: Outfit): Promise<Ensemble> {
    const chosen = wornModules(c, o);
    const pending = await Promise.allSettled(
      chosen.map((s) => this.lease(s.part.model)),
    );
    const leases = pending.flatMap((x) =>
      x.status === "fulfilled" ? [x.value] : [],
    );
    const owned: T.Material[] = [],
      textures: T.Texture[] = [];
    const group = new T.Group();
    const dispose = () => {
      for (const m of owned) m.dispose();
      for (const t of textures) t.dispose();
      for (const r of leases) r.drop();
    };
    try {
      if (leases.length !== chosen.length || this.stopped)
        throw Error("Incomplete look");
      for (const [i, { key: k, part, rotationX }] of chosen.entries()) {
        const model = leases[i].root.clone(true);
        // The ankle has shared coplanar texels on a few shoe/cuff combinations. Assign
        // a stable semantic draw order; network completion must never pick the visible texel.
        const drawOrder =
          {
            bottom: 0,
            top: 1,
            onePiece: 1,
            shoe: 2,
            head: 3,
            hat: 4,
            glasses: 5,
          }[k] ?? 0;
        model.traverse((node) => {
          if (node instanceof T.Mesh) node.renderOrder = drawOrder;
        });
        model.name = k + ":" + part.id;
        // Rotate only the native assembly around its authored origin, before the public socket offset.
        const joint = new T.Group();
        joint.position.set(...part.translation);
        joint.rotation.x = rotationX ?? 0;
        joint.add(model);
        const isHair = k === "head";
        const pairs = moduleDyes(c, o, k);
        if (isHair || pairs.length) {
          // Hanging hair shares a few exterior voxel faces with collars and sleeves.
          // Favor those strands at equal depth from every viewing direction; do not move joints.
          const styled = new Map<
            T.MeshStandardMaterial,
            T.MeshStandardMaterial
          >();
          const finish = (m: T.MeshStandardMaterial) => {
            const existing = styled.get(m);
            if (existing) return existing;
            const result = m.clone();
            owned.push(result);
            styled.set(m, result);
            if (isHair) {
              result.polygonOffset = true;
              result.polygonOffsetFactor = 0;
              result.polygonOffsetUnits = -4;
            }
            if (!m.map || !pairs.length) return result;
            const src = m.map.image as HTMLImageElement | ImageBitmap;
            const cv = document.createElement("canvas");
            cv.width = src.width;
            cv.height = src.height;
            const ctx = cv.getContext("2d", { willReadFrequently: true })!;
            ctx.drawImage(src, 0, 0);
            const pixels = ctx.getImageData(0, 0, cv.width, cv.height);
            recolor(pixels.data, pairs);
            ctx.putImageData(pixels, 0, 0);
            const t = m.map.clone();
            t.source = new T.Source(cv);
            t.needsUpdate = true;
            textures.push(t);
            result.map = t;
            return result;
          };
          model.traverse((n) => {
            if (n instanceof T.Mesh)
              n.material = Array.isArray(n.material)
                ? n.material.map(finish)
                : finish(n.material);
          });
        }
        if (k === "glasses") {
          // Frames win true depth ties with the face; preserve the underlying eyes and head texture.
          model.traverse((n) => {
            if (n instanceof T.Mesh) {
              const frame = (m: T.MeshStandardMaterial) => {
                const v = m.clone();
                v.polygonOffset = true;
                v.polygonOffsetFactor = 0;
                v.polygonOffsetUnits = -8;
                owned.push(v);
                return v;
              };
              n.material = Array.isArray(n.material)
                ? n.material.map(frame)
                : frame(n.material);
            }
          });
        }
        group.add(joint);
      }
      return { group, dispose };
    } catch (e) {
      dispose();
      throw e;
    }
  }
  close() {
    this.stopped = true;
    this.trim();
  }
}
