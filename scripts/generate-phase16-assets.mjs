// Phase 16 WP16.1 deterministic GIS asset builder / verifier.
//
// Generates browser-shippable assets from the read-only verified GIS package:
//   - public/data/dtm_20m_u16.bin.gz : raw little-endian Uint16 MOI 20 m DTM
//       (36,000,000 B decompressed), gzip-compressed deterministically
//   - public/data/coastline_3826.json : OSM natural=coastline (EPSG:3826 local)
//   - src/geo/phase16GeneratedData.ts : asset hashes/sizes + OSM 台9 valley
//       axis X(Z) table (derived from roads_3826.geojson relation 4477904/4477919)
//
// Usage:
//   SHARP_PATH=/path/to/sharp node scripts/generate-phase16-assets.mjs
//   node scripts/generate-phase16-assets.mjs --verify
//
// The 16-bit PNG is decoded ONLY via scripts/decodeDtm.mjs
// (sharp(path).toColourspace('grey16').raw({depth:'ushort'}) + all asserts).
// Never decode via canvas/createImageBitmap/Image/texImage2D(HTMLImageElement).

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import zlib from "node:zlib";
import { loadDtmU16 } from "./decodeDtm.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const GIS_DIR = process.env.TTS_GIS_DIR || "/home/luigi/.orca/bots/gemini-web-task-bridge/answers/taiwan_gis_build";
const SRC_DTM_PNG = resolve(GIS_DIR, "dtm_20m_u16.png");
const SRC_COAST = resolve(GIS_DIR, "coastline_3826.json");
const SRC_ROADS = resolve(GIS_DIR, "roads_3826.geojson");
const OUT_GZ = resolve(ROOT, "public/data/dtm_20m_u16.bin.gz");
const OUT_COAST = resolve(ROOT, "public/data/coastline_3826.json");
const OUT_TS = resolve(ROOT, "src/geo/phase16GeneratedData.ts");

const EXPECTED_RAW_BYTES = 36_000_000;
const EXPECTED_WIDTH = 3000;
const EXPECTED_HEIGHT = 6000;
const EXPECTED_U16_MIN = 800;
const EXPECTED_U16_MAX = 36591;
const EXPECTED_SEA_PIXELS = 5_997_839;
const EXPECTED_LAND_PIXELS = 12_002_161;
const EXPECTED_COAST_SHA = "74dfa4ad4d2f78d2b4a4f83da3ace54b4d24f56e88949dd616f512e5fd72cddf";
// The raw u16 little-endian payload of the verified MOI DTM (fixed by Gate 1a).
const EXPECTED_RAW_SHA = "b8fe6ff2b6ca99dd3ce1d3a91c62be92d15ffb283bd23e61b9a403b342abeae5";

const verifyOnly = process.argv.includes("--verify");

function sha256(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

function rawFromU16(data) {
  const out = Buffer.allocUnsafe(EXPECTED_RAW_BYTES);
  const little = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
  if (little) {
    Buffer.from(data.buffer, data.byteOffset, EXPECTED_RAW_BYTES).copy(out);
  } else {
    for (let i = 0; i < data.length; i++) out.writeUInt16LE(data[i], i * 2);
  }
  return out;
}

function statsU16(data) {
  let u16Min = 0xffff, u16Max = 0, seaPixels = 0, landPixels = 0;
  for (let i = 0; i < data.length; i++) {
    const v = data[i];
    if (v < u16Min) u16Min = v;
    if (v > u16Max) u16Max = v;
    if (v === 800) seaPixels++;
    else if (v > 800) landPixels++;
  }
  return { u16Min, u16Max, seaPixels, landPixels };
}

function assertPayload(raw) {
  if (raw.byteLength !== EXPECTED_RAW_BYTES) {
    throw new Error(`DTM raw byte size mismatch: expected ${EXPECTED_RAW_BYTES}, got ${raw.byteLength}`);
  }
  const h = sha256(raw);
  if (h !== EXPECTED_RAW_SHA) {
    throw new Error(`DTM raw payload SHA-256 mismatch: expected ${EXPECTED_RAW_SHA}, got ${h}`);
  }
  const data = new Uint16Array(raw.buffer, raw.byteOffset, EXPECTED_WIDTH * EXPECTED_HEIGHT);
  const st = statsU16(data);
  if (st.u16Min !== EXPECTED_U16_MIN || st.u16Max !== EXPECTED_U16_MAX) {
    throw new Error(`DTM u16 range assertion failed: min=${st.u16Min} max=${st.u16Max}`);
  }
  if (st.seaPixels !== EXPECTED_SEA_PIXELS || st.landPixels !== EXPECTED_LAND_PIXELS) {
    throw new Error(`DTM sea/land pixel count assertion failed: sea=${st.seaPixels} land=${st.landPixels}`);
  }
  return { data, stats: st };
}

function buildValleyTable() {
  // Parse the 台9 directional relations (4477904 / 4477919) from the read-only GIS payload.
  const geo = JSON.parse(readFileSync(SRC_ROADS, "utf8"));
  const pts = [];
  for (const f of geo.features ?? []) {
    const p = f?.properties ?? {};
    if (p.kind === "route_relation" && p.ref === "9") {
      const g = f.geometry;
      const lines = g.type === "LineString" ? [g.coordinates] : g.coordinates;
      for (const line of lines) for (const xyz of line) pts.push([xyz[0], xyz[1]]);
    }
  }
  if (pts.length < 500) throw new Error(`台9 relation geometry incomplete: ${pts.length} vertices`);
  pts.sort((a, b) => a[1] - b[1]);
  const zs = pts.map((p) => p[1]);
  const xs = pts.map((p) => p[0]);
  const grid = [];
  const table = [];
  for (let Z = -60000; Z <= 60000; Z += 500) {
    grid.push(Z);
    const near = [];
    for (let i = 0; i < pts.length; i++) {
      if (Math.abs(zs[i] - Z) <= 300) near.push(xs[i]);
    }
    if (near.length > 0) {
      near.sort((a, b) => a - b);
      table.push(+near[near.length >> 1].toFixed(1));
    } else {
      let bi = 0, bd = Infinity;
      for (let i = 0; i < pts.length; i++) {
        const d = Math.abs(zs[i] - Z);
        if (d < bd) { bd = d; bi = i; }
      }
      table.push(+xs[bi].toFixed(1));
    }
  }
  return { gridStartZ: -60000, gridStepZ: 500, table };
}

function buildValleyCenterTable(u16Data, valleyTable) {
  // Derive the real Rift Valley alluvial floor centre X(Z) from the 16-bit DTM:
  // for each 500 m northing, search ±6.5 km around the 台9 axis for the lowest
  // 220 m-smoothed land elevation and take the midpoint of its contiguous flat
  // floor component (<= min + 20 m). This keeps the game valley floor/paddies
  // registered onto the real flat alluvial floor, not the hillside 台9 shoulder.
  const cols = EXPECTED_WIDTH;
  const out = [];
  const win = 11;
  for (let gi = 0; gi < valleyTable.length; gi++) {
    const Z = -60000 + gi * 500;
    const row = Math.max(0, Math.min(EXPECTED_HEIGHT - 1, Math.round((59990 - Z) / 20)));
    const x9 = valleyTable[gi];
    const xLo = Math.max(-29990, x9 - 6500);
    const xHi = Math.min(29990, x9 + 6500);
    const c0 = Math.max(0, Math.ceil((xLo + 29990) / 20));
    const c1 = Math.min(cols - 1, Math.floor((xHi + 29990) / 20));
    const n = c1 - c0 + 1;
    const h = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const u = u16Data[row * cols + c0 + i];
      h[i] = u > 800 ? u * 0.1 - 100 : 9999;
    }
    const sm = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 5), b = Math.min(n - 1, i + 5);
      let sum = 0;
      for (let k = a; k <= b; k++) sum += h[k];
      sm[i] = sum / (b - a + 1);
    }
    let imin = 0;
    for (let i = 1; i < n; i++) if (sm[i] < sm[imin]) imin = i;
    const hmin = sm[imin];
    let lo = imin, hi = imin;
    while (lo > 0 && sm[lo - 1] < hmin + 20) lo--;
    while (hi < n - 1 && sm[hi + 1] < hmin + 20) hi++;
    const cCenter = c0 + (lo + hi) / 2;
    out.push(+(-29990 + 20 * cCenter).toFixed(1));
  }
  // Light 3-tap smoothing keeps the re-projection smooth (no step discontinuities).
  const sm2 = out.map((v, i) => {
    const a = out[Math.max(0, i - 1)], b = out[Math.min(out.length - 1, i + 1)];
    return +((a + v * 2 + b) / 4).toFixed(1);
  });
  return sm2;
}

function writeGeneratedTs(info) {
  const lines = [];
  lines.push("/**");
  lines.push(" * AUTO-GENERATED by scripts/generate-phase16-assets.mjs — do not hand-edit.");
  lines.push(" * Deterministic Phase 16 WP16.1 DTM asset contract + OSM 台9 valley axis.");
  lines.push(" * DTM provenance: MOI Dept. of Land Administration 2026 20 m DTM (Open Government");
  lines.push(" * Data License v1.0); OSM data © OpenStreetMap contributors (ODbL 1.0).");
  lines.push(" */");
  lines.push("");
  lines.push(`export const DTM_ASSET_RAW_BYTES = ${EXPECTED_RAW_BYTES};`);
  lines.push(`export const DTM_ASSET_WIDTH = ${EXPECTED_WIDTH};`);
  lines.push(`export const DTM_ASSET_HEIGHT = ${EXPECTED_HEIGHT};`);
  lines.push(`export const DTM_ASSET_U16_MIN = ${EXPECTED_U16_MIN};`);
  lines.push(`export const DTM_ASSET_U16_MAX = ${EXPECTED_U16_MAX};`);
  lines.push(`export const DTM_ASSET_SEA_PIXELS = ${EXPECTED_SEA_PIXELS};`);
  lines.push(`export const DTM_ASSET_LAND_PIXELS = ${EXPECTED_LAND_PIXELS};`);
  lines.push(`export const DTM_RAW_SHA256 = "${info.rawSha}";`);
  lines.push(`export const DTM_GZ_BYTES = ${info.gzBytes};`);
  lines.push(`export const DTM_GZ_SHA256 = "${info.gzSha}";`);
  lines.push(`export const COASTLINE_ASSET_BYTES = ${info.coastBytes};`);
  lines.push(`export const COASTLINE_ASSET_SHA256 = "${info.coastSha}";`);
  lines.push("");
  lines.push("export const OSM_TAIWAN9_VALLEY_GRID_START_Z = -60000;");
  lines.push("export const OSM_TAIWAN9_VALLEY_GRID_STEP_Z = 500;");
  lines.push("export const OSM_TAIWAN9_VALLEY_X_TABLE: readonly number[] = Object.freeze([");
  const tbl = info.valley.table;
  for (let i = 0; i < tbl.length; i += 12) {
    lines.push("  " + tbl.slice(i, i + 12).join(", ") + ",");
  }
  lines.push("]);");
  lines.push("");
  lines.push("export const OSM_VALLEY_CENTER_GRID_START_Z = -60000;");
  lines.push("export const OSM_VALLEY_CENTER_GRID_STEP_Z = 500;");
  lines.push("export const OSM_VALLEY_CENTER_X_TABLE: readonly number[] = Object.freeze([");
  const ctbl = info.valleyCenter;
  for (let i = 0; i < ctbl.length; i += 12) {
    lines.push("  " + ctbl.slice(i, i + 12).join(", ") + ",");
  }
  lines.push("]);");
  lines.push("");
  writeFileSync(OUT_TS, lines.join("\n"));
}

function verifyExisting() {
  if (!existsSync(OUT_GZ)) throw new Error("Missing public/data/dtm_20m_u16.bin.gz — run generator first");
  if (!existsSync(OUT_COAST)) throw new Error("Missing public/data/coastline_3826.json");
  const gz = readFileSync(OUT_GZ);
  const raw = zlib.gunzipSync(gz);
  const { data } = assertPayload(raw);
  const valley = buildValleyTable();
  const info = {
    rawSha: sha256(raw),
    gzBytes: gz.byteLength,
    gzSha: sha256(gz),
    coastBytes: readFileSync(OUT_COAST).byteLength,
    coastSha: sha256(readFileSync(OUT_COAST)),
    valley,
    valleyCenter: buildValleyCenterTable(data, valley.table),
  };
  if (info.coastSha !== EXPECTED_COAST_SHA) throw new Error(`coastline sha mismatch ${info.coastSha}`);
  return { info, raw };
}

if (verifyOnly) {
  const { info } = verifyExisting();
  console.log(JSON.stringify({
    verified: true,
    rawBytes: EXPECTED_RAW_BYTES,
    rawSha256: info.rawSha,
    gzBytes: info.gzBytes,
    gzSha256: info.gzSha,
    coastBytes: info.coastBytes,
    coastSha256: info.coastSha,
    u16Min: EXPECTED_U16_MIN,
    u16Max: EXPECTED_U16_MAX,
  }));
  process.exit(0);
}

// ---- Generate ----------------------------------------------------------
if (!existsSync(SRC_DTM_PNG)) throw new Error(`Source DTM PNG missing: ${SRC_DTM_PNG}`);
if (!existsSync(SRC_COAST)) throw new Error(`Source coastline missing: ${SRC_COAST}`);
if (!existsSync(SRC_ROADS)) throw new Error(`Source roads missing: ${SRC_ROADS}`);

console.log("Decoding 16-bit MOI DTM via sharp grey16/ushort …");
const loaded = await loadDtmU16(SRC_DTM_PNG);
const raw = rawFromU16(loaded.data);
const { stats } = assertPayload(raw);
console.log(`  width=${loaded.width} height=${loaded.height} rawBytes=${raw.byteLength} u16=${stats.u16Min}..${stats.u16Max} sea=${stats.seaPixels} land=${stats.landPixels}`);

// Deterministic gzip (Node zlib omits mtime by default -> byte-stable).
const gz = zlib.gzipSync(raw, { level: 9 });
mkdirSync(dirname(OUT_GZ), { recursive: true });
writeFileSync(OUT_GZ, gz);
writeFileSync(OUT_COAST, readFileSync(SRC_COAST));
const coastBytes = readFileSync(OUT_COAST);
if (sha256(coastBytes) !== EXPECTED_COAST_SHA) throw new Error("Coastline source hash mismatch");

const valley = buildValleyTable();
const info = {
  rawSha: sha256(raw),
  gzBytes: gz.byteLength,
  gzSha: sha256(gz),
  coastBytes: coastBytes.byteLength,
  coastSha: sha256(coastBytes),
  valley,
  valleyCenter: buildValleyCenterTable(loaded.data, valley.table),
};
writeGeneratedTs(info);
console.log(JSON.stringify({
  generated: true,
  gzPath: "public/data/dtm_20m_u16.bin.gz",
  gzBytes: info.gzBytes,
  gzSha256: info.gzSha,
  rawSha256: info.rawSha,
  coastBytes: info.coastBytes,
  coastSha256: info.coastSha,
  valleyEntries: valley.table.length,
}));
