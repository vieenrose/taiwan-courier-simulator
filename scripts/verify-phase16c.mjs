// Phase 16 WP16.2 verification: package/protected hashes, data route/prism/terrain gates,
// capture budgets, 5 WP16.2 gate stills geometry & pixel gates.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
const ROOT = resolve(new URL("..", import.meta.url).pathname);
let failures = 0;
const results = [];
const check = (name, cond, detail = "") => { results.push({ name, pass: !!cond, detail }); console.log(`${cond ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`); if (!cond) failures++; };
const sha = (rel) => createHash("sha256").update(readFileSync(resolve(ROOT, rel))).digest("hex");
const H = [
  ["src/geo/osmHighwayCompiler.ts", "2ea392374b2deada53e19534d3e68bf55b848ba5824484d7e502e95ac8de3fc1"],
  ["src/geo/corridorProfileSolver.ts", "bd56f5d0a935f4113bb62a19a1623cbdb25f494f4df070061807e192ead6f70b"],
  ["src/world/roadPrismBuilder.ts", "22c3e126a08099f8560f76dc427b2778ab4de78d4ccb2271efa44f510a3d4c9c"],
  ["src/geo/dtmSampler.ts", "ee60f2eb052172c4eb59836c5abc7bc4cd6a1f92c0c72c5c84c79be81562922e"],
  ["src/geo/dtmMipPyramid.ts", "b400439e0f943685abd15316ac51f0b2e0d33d065e502fa8d273c93a7c8002f6"],
  ["src/geo/anamorphicRelief.ts", "8f770a37417622c571430145f1a775ceb5dda003b77a5b74356ce886affb2eb0"],
  ["src/world/paddyTerraceSolver.ts", "69dc5cf839212581c41036da9ff447604dfb55c418d202f2859583a6df9cb75e"],
];
for (const [rel, exp] of H) check(`sha256 byte-identical ${rel}`, sha(rel) === exp, sha(rel).slice(0, 16));
check("roads_3826.geojson real data sha256", sha("public/data/roads_3826.geojson") === "e376b6b19e04c3404ae859f76c88d350b24567dfb0705c3ae4a830dca1f3f990");
check("waterways_3826.geojson real data sha256", sha("public/data/waterways_3826.geojson") === "a6e752d111f5ed598617193790f9eb1a2979bbef929500e7a4c000f5f33fde0f");
const diffR = spawnSync("git", ["diff", "--", "README.md"], { cwd: ROOT, encoding: "utf8" });
check("README.md untouched", diffR.status === 0 && diffR.stdout.trim() === "");
const core = spawnSync("npx", ["tsx", "scripts/verify-phase16cCore.ts"], { cwd: ROOT, encoding: "utf8", timeout: 240000 });
process.stdout.write(core.stdout || "");
if (core.status !== 0) { failures++; console.log("CORE CHECKS FAILED"); }
const CJ = "/tmp/tts-p16b-capture.json";
check("capture telemetry JSON exists (capture-phase16 run)", existsSync(CJ));
const cap = existsSync(CJ) ? JSON.parse(readFileSync(CJ, "utf8")) : { budgets: [], pageErrors: [], http404s: [] };
check("capture 0 pageErrors / 0 http404s", (cap.pageErrors?.length ?? 0) === 0 && (cap.http404s?.length ?? 0) === 0, `pageErrors=${cap.pageErrors?.length} 404=${cap.http404s?.length}`);
for (const b of cap.budgets ?? []) {
  if (/wet-highway/.test(b.label)) check(`${b.label} budget <=250 draws / <=69 mats`, b.draws <= 250 && b.mats <= 69, `${b.draws}/${b.mats}`);
  else if (/p16\.2-/.test(b.label)) check(`${b.label} budget <=225 draws / <=69 mats`, b.draws <= 225 && b.mats <= 69, `${b.draws}/${b.mats}`);
}
// Caller prism mesh merge (2 shared materials, 2 merged meshes) in captured telemetry when present.
{
  const pr = (cap.budgets ?? []).map((b) => b.prisms).find(Boolean);
  if (pr) check("caller p16Prism merged meshes === 2 (from 8 package chunks), materials 2", pr.meshCount === 2 && pr.materialCount === 2, `meshCount=${pr.meshCount} mats=${pr.materialCount}`);
}
// Mandatory headless portal ray + 3D aperture OBB gate (real browser audit)
const portalRun = spawnSync(process.execPath, ["scripts/verify-phase16-portal.mjs"], { cwd: ROOT, encoding: "utf8", timeout: 240000 });
process.stdout.write(portalRun.stdout || "");
if (portalRun.stderr) process.stderr.write(portalRun.stderr);
if (portalRun.status !== 0) { failures++; console.log("PORTAL AUDIT FAILED"); }
const PA = "/tmp/tts-p16-portal-audit.json";
if (existsSync(PA)) {
  const a = JSON.parse(readFileSync(PA, "utf8"));
  const rays = a.rayHits ?? [];
  const bad = rays.filter((h) => !(h.hitDistance != null && h.beyondPortalBy > 8 && ((/^tunnelBarrel_/.test(h.hitMesh || "")) || /road/i.test(h.hitMesh || ""))) || /^terrainChunk_|^ringTerrain_|^tree_|foliage/i.test(h.hitMesh || ""));
  check("portal audit file: 9 rays barrel/interior beyondPortalBy>8m, 0 terrain/ring/tree hits", rays.length === 9 && bad.length === 0, bad.length ? JSON.stringify(bad.slice(0, 2)) : `rays=${rays.length}`);
  check("portal audit file: terrain triangles intersecting aperture OBB === 0", a.terrainTrianglesIntersectingOBB === 0, `count=${a.terrainTrianglesIntersectingOBB} scanned=${a.terrainTrianglesScanned}`);
  check("portal audit file: 0 sightline trees, speed limit 50, hood/barrel/berm present", a.portalSightlineTreeInstances === 0 && a.speedLimitTunnelApproach === 50 && (a.archMeshes || []).includes("tunnelBarrel_west") && (a.archMeshes || []).includes("tunnelHood_west") && (a.archMeshes || []).includes("tunnelBerm_west"), JSON.stringify({ trees: a.portalSightlineTreeInstances, speed: a.speedLimitTunnelApproach, arch: a.archMeshes }));
} else { failures++; console.log("FAIL missing portal audit JSON"); }
const py = spawnSync("python3", ["-", ROOT], { encoding: "utf8", input: `
import sys, os, numpy as np
from PIL import Image
root=sys.argv[1]
gone=["p16.2-ta11-seawall-coast.jpg","p16.2-chishang-valley.jpg","p16.2-yuli-ta30-approach.jpg","p16.2-yuchang-west-portal.jpg","p16.2-wet-highway-canary.jpg"]
fail=0
for f in gone:
 p=os.path.join(root,"docs/screenshots",f)
 if not os.path.exists(p): print("FAIL missing",f); fail=1; continue
 im=Image.open(p); ok=im.size==(2560,1440); print("PASS" if ok else "FAIL", f, im.size); fail |= (not ok)
im=np.array(Image.open(os.path.join(root,"docs/screenshots","p16.2-chishang-valley.jpg")).convert("L"),dtype=float); h,w=im.shape
roi=im[int(.64*h):int(.76*h),int(.14*w):int(.34*w)]
mean=float(roi.mean()); hi=float((roi>155).mean())
ok=78.0<=mean<=88.0 and hi<0.005
print("PASS" if ok else "FAIL", "chishang paddy ROI luma 78-88 & >155 <0.5%", round(mean,2), round(hi*100,3))
fail |= not ok
# Portal exact backdrop ROI: cyan/sky ratio 0.0% AND high-pass polka-dot outlier <0.5%
im=np.array(Image.open(os.path.join(root,"docs/screenshots","p16.2-yuchang-west-portal.jpg")).convert("RGB"),dtype=float)
H,W,_=im.shape
y0,y1,x0,x1=int(.18*H),int(.75*H),int(.15*W),int(.85*W)
sub=im[y0:y1,x0:x1]; r,g,b=sub[...,0],sub[...,1],sub[...,2]; luma=.299*r+.587*g+.114*b
cyan=float(((b>r+18)&(luma>135)).mean())
gray=sub.mean(2); blur=(gray[1:-1,1:-1]*4+gray[:-2,1:-1]+gray[2:,1:-1]+gray[1:-1,:-2]+gray[1:-1,2:])/8
speck=float(((gray[1:-1,1:-1]-blur)>28).mean())
okp=cyan==0.0 and speck<0.005
print("PASS" if okp else "FAIL", "portal backdrop ROI cyan/sky ratio == 0.0% & polka-dot outlier <0.5%", round(cyan*100,4), round(speck*100,3))
fail |= not okp
# TA11 coastal full pixel gates
im=np.array(Image.open(os.path.join(root,"docs/screenshots","p16.2-ta11-seawall-coast.jpg")).convert("RGB"),dtype=float)
r,g,b=im[...,0],im[...,1],im[...,2]; luma=.299*r+.587*g+.114*b; H,W,_=im.shape
# sky visibility upper-right quadrant via top-connected sky/cloud flood (matches pixel-gates-phase16b)
from collections import deque
skyish=((luma>108)&(b>=g-10)&(b>=r+4))|((luma>162)&(abs(r-g)<26)&(abs(g-b)<22)&(b>=r-18))
skymask=np.zeros((H,W),bool); vis=np.zeros((H,W),bool); dq=deque()
for x in range(W):
    if skyish[0,x]: vis[0,x]=True; dq.append((0,x))
while dq:
    yy,xx=dq.popleft(); skymask[yy,xx]=True
    pr,pg,pb=r[yy,xx],g[yy,xx],b[yy,xx]
    for dy,dx in ((1,0),(-1,0),(0,1),(0,-1)):
        ny,nx=yy+dy,xx+dx
        if 0<=ny<H and 0<=nx<W and not vis[ny,nx] and skyish[ny,nx] and max(abs(r[ny,nx]-pr),abs(g[ny,nx]-pg),abs(b[ny,nx]-pb))<=34:
            vis[ny,nx]=True; dq.append((ny,nx))
sky=float(skymask[:int(.35*H), int(.65*W):].mean())
y0,y1,x0,x1=int(.50*H),int(.98*H),0,int(.42*W)
sub=im[y0:y1,x0:x1]; r2,g2,b2=sub[...,0],sub[...,1],sub[...,2]; l2=.299*r2+.587*g2+.114*b2
mx=np.maximum(np.maximum(r2,g2),b2)
blk=float((mx<14).mean()); cyan=float((((b2-r2)>45)&(g2>150)).mean())
# green-dominant turf in seaward ROI (coast flank gate)
turf=float(((g2>1.25*r2)&(g2>1.15*b2)).mean())
okc=blk<0.02 and l2.mean()>=26 and cyan<0.003 and sky>=0.35 and turf<0.15
print("PASS" if okc else "FAIL", "ta11 full coastal pixel gates", round(blk*100,3), round(float(l2.mean()),1), round(cyan*100,3), round(sky*100,1), round(turf*100,2))
fail |= not okc
sys.exit(fail)
` });
process.stdout.write(py.stdout || "");
if (py.status !== 0) failures++;
console.log(`WP16.2 verify failures=${failures}`);
process.exit(failures ? 1 : 0);
