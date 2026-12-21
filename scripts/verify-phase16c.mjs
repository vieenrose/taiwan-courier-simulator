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
  if (/wet-highway/.test(b.label)) check(`${b.label} budget <=255 draws / <=71 mats`, b.draws <= 255 && b.mats <= 71, `${b.draws}/${b.mats}`);
  else if (/p16\.2-/.test(b.label)) check(`${b.label} budget <=225 draws / <=69 mats`, b.draws <= 225 && b.mats <= 69, `${b.draws}/${b.mats}`);
}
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
roi=im[int(.14*h):int(.34*h),int(.64*w):int(.76*w)] if False else im[int(.64*h):int(.76*h),int(.14*w):int(.34*w)]
mean=float(roi.mean()); hi=float((roi>155).mean())
print("PASS" if 75.0<=mean<=105.0 and hi<0.005 else "FAIL", "chishang paddy ROI luma 75-105 & >155 <0.5%", round(mean,2), round(hi*100,3))
fail |= not (75.0<=mean<=105.0 and hi<0.005)
im=np.array(Image.open(os.path.join(root,"docs/screenshots","p16.2-yuchang-west-portal.jpg")).convert("RGB"),dtype=float)
r,g,b=im[...,0],im[...,1],im[...,2]; luma=.299*r+.587*g+.114*b
cy=float(((luma>135)&(b>r+18)).mean())
print("PASS" if cy<0.02 else "FAIL", "portal backdrop cyan/sky ratio <2%", round(cy*100,3))
fail |= (cy>=0.02)
im=np.array(Image.open(os.path.join(root,"docs/screenshots","p16.2-ta11-seawall-coast.jpg")).convert("RGB"),dtype=float)
r,g,b=im[...,0],im[...,1],im[...,2]; luma=.299*r+.587*g+.114*b
roi=(slice(int(0.50*luma.shape[0]),int(0.98*luma.shape[0])), slice(0,int(0.42*luma.shape[1])))
r2=r[roi]; g2=g[roi]; b2=b[roi]; l2=luma[roi]
blk=float(((r2<14)&(g2<14)&(b2<14)).mean()); cyan=float(((b2>150)&(g2>140)&(r2<110)&(b2>r2+50)).mean())
print("PASS" if blk<0.02 and l2.mean()>=26 and cyan<0.003 else "FAIL", "ta11 seaward ROI pixel gate", round(blk*100,3), round(float(l2.mean()),1), round(cyan*100,3))
fail |= not (blk<0.02 and l2.mean()>=26 and cyan<0.003)
sys.exit(fail)
` });
process.stdout.write(py.stdout || "");
if (py.status !== 0) failures++;
console.log(`WP16.2 verify failures=${failures}`);
process.exit(failures ? 1 : 0);
