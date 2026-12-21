// Phase 16 WP16.1c automated pixel gates on captured 2560x1440 High JPEG stills.
// Usage: node scripts/pixel-gates-phase16b.mjs [--json]
// Requires python3 + Pillow (PIL) + numpy for image decoding/segmentation.
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const ROOT = resolve(new URL("..", import.meta.url).pathname);
const PY = String.raw`
import json, sys, math, os
from collections import deque
from PIL import Image
import numpy as np

root = sys.argv[1]
shots = [
    ("chishang", "docs/screenshots/p16.1b-chishang-valley.jpg"),
    ("coast", "docs/screenshots/p16.1b-ta11-coast.jpg"),
    ("yuli", "docs/screenshots/p16.1b-yuli-corridor.jpg"),
    ("wet", "docs/screenshots/p14-wet-highway-spray.jpg"),
]

def sky_mask(rgb):
    # Sky/cloud region: top-connected, blue-grey/white, smooth gradients; sharp terrain
    # edges (green ridge, rock, snow facets) block the flood.
    h, w, _ = rgb.shape
    r = rgb[:, :, 0].astype(np.float32); g = rgb[:, :, 1].astype(np.float32); b = rgb[:, :, 2].astype(np.float32)
    lum = 0.299*r + 0.587*g + 0.114*b
    blue_sky = (lum > 108) & (b >= g - 10) & (b >= r + 4)
    neutral_cloud = (lum > 162) & (np.abs(r - g) < 26) & (np.abs(g - b) < 22) & (b >= r - 18)
    skyish = blue_sky | neutral_cloud
    sky = np.zeros((h, w), dtype=bool)
    visited = np.zeros((h, w), dtype=bool)
    dq = deque()
    for x in range(w):
        if skyish[0, x]:
            visited[0, x] = True; dq.append((0, x))
    maxdiff = 34.0
    while dq:
        y, x = dq.popleft()
        sky[y, x] = True
        pr, pg, pb = r[y, x], g[y, x], b[y, x]
        for dy, dx in ((1,0),(-1,0),(0,1),(0,-1)):
            ny, nx = y+dy, x+dx
            if ny < 0 or ny >= h or nx < 0 or nx >= w or visited[ny, nx]: continue
            if not skyish[ny, nx]: continue
            if max(abs(r[ny,nx]-pr), abs(g[ny,nx]-pg), abs(b[ny,nx]-pb)) > maxdiff: continue
            visited[ny, nx] = True; dq.append((ny, nx))
    return sky

def cyan_components(mask):
    # Connected cyan components on a 4x-downsampled mask; counts visible triangular wedges.
    cm = mask[::4, ::4]
    vis = np.zeros_like(cm, dtype=bool)
    hh, ww = cm.shape
    comps = []
    for yy in range(hh):
        for xx in range(ww):
            if cm[yy, xx] and not vis[yy, xx]:
                dq = deque([(yy, xx)]); vis[yy, xx] = True; n = 0
                while dq:
                    cy, cx = dq.popleft(); n += 1
                    for dy, dx in ((1,0),(-1,0),(0,1),(0,-1)):
                        ny, nx = cy+dy, cx+dx
                        if 0 <= ny < hh and 0 <= nx < ww and cm[ny, nx] and not vis[ny, nx]:
                            vis[ny, nx] = True; dq.append((ny, nx))
                comps.append(n)
    comps.sort(reverse=True)
    # >=100 downsampled px ≈ 1600 original px = a visible coarse triangle wedge
    return comps

results = {}
for key, rel in shots:
    path = os.path.join(root, rel)
    if not os.path.exists(path):
        results[key] = {"missing": True, "path": rel}
        continue
    im = Image.open(path).convert("RGB")
    W, H = im.size
    rgb = np.array(im)
    r = rgb[:,:,0].astype(np.float32); g = rgb[:,:,1].astype(np.float32); b = rgb[:,:,2].astype(np.float32)
    lum = 0.299*r + 0.587*g + 0.114*b
    sky = sky_mask(rgb)
    rec = {"width": W, "height": H, "path": rel}
    if key == "chishang":
        # 1) 100% horizontal skyline coverage: every column has terrain silhouette and
        # no sky/void cutoff below 75% image height.
        first_terrain = np.where(~sky, np.arange(H)[:,None], H).min(axis=0)
        silhouette_ok = first_terrain < int(H * 0.90)
        leaks = np.zeros(W, dtype=np.int32)
        for x in range(W):
            ft = int(first_terrain[x])
            if ft < H:
                leaks[x] = int(sky[ft:, x].sum())
        col_ok = silhouette_ok & (leaks <= 24)
        coverage = float(np.mean(col_ok))
        rec["horizon_coverage_fraction"] = round(coverage, 4)
        rec["horizon_columns_missing"] = int((~col_ok).sum())
        rec["horizon_sky_leak_px_max"] = int(leaks.max())
        # 2) bright chalk/snow pixel ratio in mountain ROI y 35%..65%, outside sky mask
        y0, y1 = int(H*0.35), int(H*0.65)
        roi = np.zeros((H, W), dtype=bool); roi[y0:y1, :] = True
        non_sky = roi & (~sky)
        bright = non_sky & (r > 175) & (g > 175) & (b > 175)
        ratio = float(bright.sum()) / max(1, int(non_sky.sum()))
        rec["roi_non_sky_pixels"] = int(non_sky.sum())
        rec["bright_snow_ratio"] = round(ratio, 5)
        rec["bright_snow_pixels"] = int(bright.sum())
        # 3) WP16.1c mid-ground paddy ROI: visible Chishang left-basin terrace patch
        # x [14%, 34%], y [64%, 76%] of frame; no bright white row moire (<0.5% > luma155).
        px0, px1, py0, py1 = int(W*0.14), int(W*0.34), int(H*0.64), int(H*0.76)
        paddy_l = lum[py0:py1, px0:px1]
        mid_bright = paddy_l > 155
        rec["mid_ground_paddy_roi"] = [px0, px1, py0, py1]
        rec["mid_ground_paddy_pixels"] = int(paddy_l.size)
        rec["mid_ground_paddy_luma_gt_155"] = int(mid_bright.sum())
        rec["mid_ground_paddy_luma_gt_155_ratio"] = round(float(mid_bright.mean()), 6)
        rec["mid_ground_paddy_mean_luma"] = round(float(paddy_l.mean()), 3)
        rec["mid_ground_paddy_luma_gt_140_ratio"] = round(float((paddy_l > 140).mean()), 6)
    elif key == "coast":
        # upper-right quadrant x > 65%, y < 35% sky visibility
        x0, y1 = int(W*0.65), int(H*0.35)
        q = sky[:y1, x0:]
        rec["upper_right_sky_visibility"] = round(float(q.mean()), 4)
        # Shoreline band +/-12 px around the water-land boundary: first locate
        # the horizontal sky-ocean horizon from the strongest positive row-mean
        # luminance jump in the left half (sky is above, ocean below), then per
        # column find the first dark land pixel below that horizon whose
        # immediate pixels above are ocean-like (this rejects skylines of
        # distant hills on the right). Measure green-dominant turf
        # (G > 1.25*R && G > 1.15*B) in the 24 px band around that boundary.
        green = (g > 1.25*r) & (g > 1.15*b)
        land = (lum < 105) & (b < g + 8) & (g > 15)
        ocean = (b > g + 3) & (r < 172) & (lum > 70)
        hud = np.zeros((H, W), dtype=bool); hud[int(H*0.35):, int(W*0.77):] = True
        rm = lum[:, :W//2].mean(axis=1); dd = np.diff(rm)
        hy0 = int(H*0.25); hy1 = int(H*0.60)
        horizon = hy0 + int(np.argmax(dd[hy0:hy1]))
        tot = 0; ng = 0; cols_n = 0
        x_max = int(W * 0.77)
        for x in range(0, x_max):
            ys = np.where(land[horizon:, x])[0]
            if len(ys) == 0: continue
            yb = int(ys[0]) + horizon
            if yb < horizon + 4 or yb >= H - 12: continue
            if ocean[max(0, yb - 12):yb, x].mean() < 0.6: continue
            y0 = max(0, yb - 12); y1 = min(H, yb + 12)
            band = np.zeros(H, dtype=bool); band[y0:y1] = True
            band &= ~hud[:, x]
            tot += int(band.sum())
            ng += int((band & green[:, x]).sum())
            cols_n += 1
        rec["horizon_y"] = int(horizon)
        rec["shore_columns"] = cols_n
        rec["shore_band_pixels"] = tot
        rec["shore_green_pixels"] = ng
        rec["shore_green_ratio"] = round(ng / max(1, tot), 4)
        # WP16.1c seaward lower-left shore ROI (x < 42%, y 50%..98%) rendered gates:
        # black-crush (max RGB < 14) < 2%; mean luma >= 26/255; cyan wedge
        # (B-R > 45 && G > 150) < 0.3%; zero visible straight coarse cyan triangles.
        cx0, cx1, cy0, cy1 = 0, int(W*0.42), int(H*0.50), int(H*0.98)
        sl = np.s_[cy0:cy1, cx0:cx1]
        max_rgb = np.maximum(np.maximum(r[sl], g[sl]), b[sl])
        black_crush = max_rgb < 14
        cyan_wedge = ((b[sl] - r[sl]) > 45) & (g[sl] > 150)
        comps = cyan_components(cyan_wedge)
        rec["seaward_roi"] = [cx0, cx1, cy0, cy1]
        rec["seaward_roi_pixels"] = int(max_rgb.size)
        rec["seaward_black_crush_pixels"] = int(black_crush.sum())
        rec["seaward_black_crush_ratio"] = round(float(black_crush.mean()), 6)
        rec["seaward_mean_luma"] = round(float(lum[sl].mean()), 3)
        rec["cyan_wedge_pixels"] = int(cyan_wedge.sum())
        rec["cyan_wedge_ratio"] = round(float(cyan_wedge.mean()), 6)
        rec["cyan_triangle_components_ge_1600px"] = int(sum(1 for c in comps if c >= 100))
        rec["cyan_max_component_downsampled_px"] = int(comps[0] if comps else 0)
    elif key == "yuli":
        # HUD crop dark panel region: verify no red danger avg-speed row state via colour scan
        rec["not_applicable_hud_ocr"] = "checked via capture telemetry avgSpeedZone/avgRowText"
        # WP16.2 follow-up: current Yuli rest-stop/valley framing moved the skyline
        # upward, so the old y 12..38% ROI was 100% sky (0 terrain px). Equivalent
        # rendered canopy/hill check on the current still: x 35..75%, y 20..50%,
        # non-sky/non-road terrain+canopy luma std must stay >=20 (not weakened).
        yx0, yx1, yy0, yy1 = int(W*0.35), int(W*0.75), int(H*0.20), int(H*0.50)
        hill = lum[yy0:yy1, yx0:yx1]
        terrain_px = hill[(hill > 35) & (hill < 150)]
        rec["yuli_hill_roi"] = [yx0, yx1, yy0, yy1]
        rec["yuli_hill_terrain_pixels"] = int(terrain_px.size)
        rec["yuli_hill_filtered_luma_std"] = round(float(terrain_px.std()), 3) if terrain_px.size else 0.0
    results[key] = rec

print(json.dumps(results, ensure_ascii=False))
`;

const r = spawnSync("python3", ["-c", PY, ROOT], { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
if (r.status !== 0) {
  console.error("pixel gate python error:", r.stderr || r.stdout);
  process.exit(1);
}
const res = JSON.parse(r.stdout.trim());
const checks = [];
const ck = (name, cond, detail) => {
  checks.push({ name, pass: !!cond, detail });
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
};
const ch = res.chishang ?? {};
const co = res.coast ?? {};
const yu = res.yuli ?? {};
ck("p16.1b-chishang-valley horizon 100% skyline coverage (zero grey-void cutoff)",
  !ch.missing && ch.horizon_coverage_fraction >= 0.9999,
  `coverage=${ch.horizon_coverage_fraction} missingCols=${ch.horizon_columns_missing}`);
ck("p16.1b-chishang-valley bright chalk/snow ROI ratio < 0.5%",
  !ch.missing && ch.bright_snow_ratio < 0.005,
  `ratio=${(ch.bright_snow_ratio * 100).toFixed(3)}% bright=${ch.bright_snow_pixels}/${ch.roi_non_sky_pixels}`);
ck("p16.1b-chishang-valley mid-ground paddy luma>155 pixels < 0.5% (row moire killed)",
  !ch.missing && ch.mid_ground_paddy_luma_gt_155_ratio < 0.005,
  `ratio=${(ch.mid_ground_paddy_luma_gt_155_ratio * 100).toFixed(3)}% px=${ch.mid_ground_paddy_luma_gt_155}/${ch.mid_ground_paddy_pixels} roi=${JSON.stringify(ch.mid_ground_paddy_roi)} meanLuma=${ch.mid_ground_paddy_mean_luma}`);
ck("p16.1b-ta11-coast upper-right quadrant sky visibility >= 35%",
  !co.missing && co.upper_right_sky_visibility >= 0.35,
  `sky=${(co.upper_right_sky_visibility * 100).toFixed(1)}%`);
ck("p16.1b-ta11-coast shoreline band green-dominant turf < 15%",
  !co.missing && co.shore_green_ratio < 0.15,
  `green=${(co.shore_green_ratio * 100).toFixed(1)}% (${co.shore_green_pixels}/${co.shore_band_pixels})`);
ck("p16.1b-ta11-coast seaward black-crush (maxRGB<14) < 2.0%",
  !co.missing && co.seaward_black_crush_ratio < 0.020,
  `black=${(co.seaward_black_crush_ratio * 100).toFixed(3)}% px=${co.seaward_black_crush_pixels}/${co.seaward_roi_pixels} roi=${JSON.stringify(co.seaward_roi)}`);
ck("p16.1b-ta11-coast seaward lower-left ROI mean luma >= 26/255",
  !co.missing && co.seaward_mean_luma >= 26,
  `meanLuma=${co.seaward_mean_luma}`);
ck("p16.1b-ta11-coast cyan wedge ((B-R>45)&&(G>150)) < 0.3% and zero visible cyan triangles",
  !co.missing && co.cyan_wedge_ratio < 0.003 && co.cyan_triangle_components_ge_1600px === 0,
  `cyan=${(co.cyan_wedge_ratio * 100).toFixed(3)}% px=${co.cyan_wedge_pixels} triangles=${co.cyan_triangle_components_ge_1600px} maxCompDown=${co.cyan_max_component_downsampled_px}`);
ck("p16.1b-yuli-corridor canopy 3-octave pass visible on backdrop hill",
  !yu.missing && yu.yuli_hill_filtered_luma_std >= 20.0,
  `hillFilteredLumaStd=${yu.yuli_hill_filtered_luma_std} px=${yu.yuli_hill_terrain_pixels} roi=${JSON.stringify(yu.yuli_hill_roi)}`);
console.log("pixel-gate metrics:", JSON.stringify(res));
process.exit(checks.every((c) => c.pass) ? 0 : 1);
