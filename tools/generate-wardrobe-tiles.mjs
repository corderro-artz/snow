// Rebuild every wardrobe preview from its exact runtime GLB, preserving the public atlas grid.
// npm ci && npx playwright install chromium
// node tools/generate-wardrobe-tiles.mjs
// Optional: --project <checkout> --out <path.webp> --evidence <directory> --channel <browser>
// The renderer uses the true 1.6:1 ortho camera and one common projection scale for both axes.
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs/promises";
import http from "node:http";
import assert from "node:assert/strict";
const opts = {};
for (let i = 2; i < process.argv.length; i += 2) {
  const k = process.argv[i],
    v = process.argv[i + 1];
  assert(
    ["--project", "--out", "--evidence", "--channel"].includes(k) && v,
    "Unknown or missing argument " + k,
  );
  opts[k.slice(2)] = v;
}
const project = path.resolve(
  opts.project ?? path.join(path.dirname(fileURLToPath(import.meta.url)), ".."),
);
const publicDir = path.join(project, "public");
const manifest = JSON.parse(
  await fs.readFile(path.join(publicDir, "wardrobe.json"), "utf8"),
);
const output = path.resolve(
  opts.out ?? path.join(publicDir, manifest.tiles.file),
);
const evidence = opts.evidence && path.resolve(opts.evidence);
const { chromium } = createRequire(path.join(project, "package.json"))(
  "@playwright/test",
);
const three = path.join(project, "node_modules", "three");
const W = 160,
  H = 100,
  { columns: cols, rows } = manifest.tiles;
assert(cols === 8 && rows === 9, "Unexpected wardrobe atlas grid");
const items = [];
for (const slot of ["heads", "tops", "bottoms", "shoes", "outfits"]) {
  for (const item of manifest[slot] ?? []) items.push({ ...item, slot });
}
for (const [slot, id, idx] of [
  ["headwear", "santa", 69],
  ["headwear", "crown", 70],
  ["accessories", "glasses", 71],
]) {
  const item = manifest[slot]?.find((item) => item.id === id);
  assert(item, "Missing " + id);
  items.push({ ...item, slot, tile: item.tile ?? idx });
}
const byTile = new Set();
for (const item of items) {
  assert(
    Number.isInteger(item.tile) &&
      item.tile >= 0 &&
      item.tile < cols * rows &&
      !byTile.has(item.tile),
    "Invalid/duplicate tile: " + item.id,
  );
  byTile.add(item.tile);
  assert(
    /^models\/wardrobe\/[a-z0-9][a-z0-9-]*\.glb$/.test(item.model),
    "Unexpected model " + item.model,
  );
}
const models = new Map(
  items.map((i) => ["/model/" + i.tile, path.join(publicDir, i.model)]),
);
const html =
  "<!doctype html><meta charset=utf-8><script type=importmap>" +
  JSON.stringify({
    imports: {
      three: "/three/build/three.module.js",
      "three/addons/": "/three/examples/jsm/",
    },
  }) +
  '</script><script type=module src="/render.js"></script>';
const script = `import * as T from 'three';import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
const W=${W},H=${H},cols=${cols},rows=${rows},SS=2;
const items=await(await fetch("/items")).json();
const renderer=new T.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:true});
renderer.setPixelRatio(1);renderer.setSize(W*SS,H*SS,false);renderer.setClearColor(0x000000,0);
renderer.outputColorSpace=T.SRGBColorSpace;renderer.autoClear=true;
const scene=new T.Scene();
scene.add(new T.HemisphereLight(0xfff6e9,0xaebfd1,1.55));
const key=new T.DirectionalLight(0xffefdd,1.35);key.position.set(-3,5,5);scene.add(key);
const fill=new T.DirectionalLight(0xe6f0ff,.85);fill.position.set(4,1,-3);scene.add(fill);
const camera=new T.OrthographicCamera(-1,1,1,-1,.001,16);const loader=new GLTFLoader();
const atlas=document.createElement("canvas");atlas.width=W*cols;atlas.height=H*rows;
const ctx=atlas.getContext("2d");ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality="high";
const groups=[];
const data=[];
for (const item of items) {
 const model=(await loader.loadAsync("/model/"+item.tile)).scene;
 const root=new T.Group();root.add(model);root.rotation.x=item.rotationX??0;scene.add(root);
 root.updateMatrixWorld(true);const box=new T.Box3().setFromObject(root,true);const center=box.getCenter(new T.Vector3());const extent=box.getSize(new T.Vector3());if(extent.length()<=0)throw Error("Empty model "+item.id);
 // Original head/face, top and bottom previews front-facing; toes/hat shells gain a little elevation to reveal depth.
 let [yaw,pitch]=item.slot==="shoes"?[24,22]:item.slot==="headwear"?[15,16]:item.slot==="accessories"?[12,6]:[8,2];
 if(item.slot==="outfits"||item.slot==="bottoms")yaw=5;
 const rad=Math.PI/180;const dir=new T.Vector3(Math.sin(yaw*rad)*Math.cos(pitch*rad),Math.sin(pitch*rad),Math.cos(yaw*rad)*Math.cos(pitch*rad));
 camera.position.copy(center).addScaledVector(dir,5);camera.lookAt(center);camera.updateMatrixWorld(true);
 // Fit the world AABB projected into camera space; use a single isotropic scale. No independent X/Y stretch.
 const cmin=new T.Vector3(Infinity,Infinity,Infinity),cmax=new T.Vector3(-Infinity,-Infinity,-Infinity);
 for(const x of [box.min.x,box.max.x])for(const y of [box.min.y,box.max.y])for(const z of [box.min.z,box.max.z]){const p=new T.Vector3(x,y,z).applyMatrix4(camera.matrixWorldInverse);cmin.min(p);cmax.max(p)}
 const dx=cmax.x-cmin.x,dy=cmax.y-cmin.y,pad=item.slot==="shoes"?8:6;
 const scale=Math.min((W-2*pad)/dx,(H-2*pad)/dy);
 const hw=W/(2*scale),hh=H/(2*scale);const cx=(cmin.x+cmax.x)/2,cy=(cmin.y+cmax.y)/2;
 camera.left=cx-hw;camera.right=cx+hw;camera.top=cy+hh;camera.bottom=cy-hh;camera.updateProjectionMatrix();
 renderer.setViewport(0,0,W*SS,H*SS);renderer.setScissorTest(false);renderer.clear(true,true,true);renderer.render(scene,camera);
 const cell=document.createElement("canvas");cell.width=W;cell.height=H;const cellctx=cell.getContext("2d");cellctx.imageSmoothingEnabled=true;cellctx.imageSmoothingQuality="high";
 cellctx.clearRect(0,0,W,H);cellctx.drawImage(renderer.domElement,0,0,W,H);
 const pixels=cellctx.getImageData(0,0,W,H).data;const bounds=[W,H,-1,-1];let opaque=0;
 for(let y=0;y<H;y++)for(let x=0;x<W;x++)if(pixels[(y*W+x)*4+3]>30){opaque++;bounds[0]=Math.min(bounds[0],x);bounds[1]=Math.min(bounds[1],y);bounds[2]=Math.max(bounds[2],x);bounds[3]=Math.max(bounds[3],y)}
 if(opaque<100||bounds[0]<2||bounds[1]<2||bounds[2]>W-3||bounds[3]>H-3)throw Error("Clipped or empty cell "+item.id+" "+bounds);
 const left=item.tile%cols*W,top=Math.floor(item.tile/cols)*H;
 ctx.clearRect(left,top,W,H);ctx.drawImage(cell,left,top);groups.push({item,png:cell.toDataURL("image/png")});
 data.push({tile:item.tile,id:item.id,slot:item.slot,model:item.model,worldExtent:extent.toArray(),bounds,opaque,scale,yaw,pitch});
 scene.remove(root);root.traverse(o=>{if(o.isMesh){o.geometry?.dispose();const mats=Array.isArray(o.material)?o.material:[o.material];for(const mat of mats){mat.map?.dispose();mat.dispose()}}});
}
const all=atlas.toDataURL("image/webp",1);if(!all.startsWith("data:image/webp"))throw Error("WebP unavailable");
window.result={atlas:all,groups,data};renderer.dispose();
`;
const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, "http://127.0.0.1").pathname;
    if (u === "/") {
      res.setHeader("Content-Type", "text/html");
      res.end(html);
    } else if (u === "/items") {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(items));
    } else if (u === "/render.js") {
      res.setHeader("Content-Type", "text/javascript");
      res.end(script);
    } else if (models.has(u)) {
      res.setHeader("Content-Type", "model/gltf-binary");
      res.end(await fs.readFile(models.get(u)));
    } else if (u.startsWith("/three/") && u.endsWith(".js")) {
      const f = path.resolve(three, u.slice(7));
      if (!f.startsWith(three + path.sep)) throw Error("Invalid import");
      res.setHeader("Content-Type", "text/javascript");
      res.end(await fs.readFile(f));
    } else {
      res.statusCode = 404;
      res.end();
    }
  } catch (e) {
    res.statusCode = 500;
    res.end(String(e));
  }
});
// Private loopback, serves only modules, validated native GLBs and an in-memory render page.
await new Promise((r) => server.listen(0, "127.0.0.1", r));
let browser;
try {
  browser = await chromium.launch({
    headless: true,
    channel:
      opts.channel ?? (process.platform === "win32" ? "msedge" : undefined),
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  const page = await browser.newPage({
    viewport: { width: 340, height: 220 },
    deviceScaleFactor: 1,
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto("http://127.0.0.1:" + server.address().port);
  await page.waitForFunction(
    () => window.result !== undefined,
    {},
    { timeout: 120000 },
  );
  const result = await page.evaluate(() => window.result);
  assert(!errors.length, errors.join("\n"));
  assert(result.groups.length === items.length);
  const decode = (s) => Buffer.from(s.split(",")[1], "base64");
  await fs.mkdir(path.dirname(output), { recursive: true });
  await fs.writeFile(output, decode(result.atlas));
  if (evidence) {
    await fs.mkdir(evidence, { recursive: true });
    for (const { item, png } of result.groups)
      await fs.writeFile(
        path.join(
          evidence,
          String(item.tile).padStart(2, "0") + "-" + item.id + ".png",
        ),
        decode(png),
      );
    await fs.writeFile(
      path.join(evidence, "atlas-audit.json"),
      JSON.stringify(
        {
          width: cols * W,
          height: rows * H,
          cells: result.data,
          blankTiles: Array.from({ length: cols * rows }, (_, i) => i).filter(
            (i) => !byTile.has(i),
          ),
        },
        null,
        2,
      ),
    );
  }
  console.log(
    "Generated " +
      items.length +
      " proportional native thumbnails at " +
      cols * W +
      "x" +
      rows * H +
      " in " +
      output,
  );
} finally {
  await browser?.close();
  await new Promise((r) => server.close(r));
}
