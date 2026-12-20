/**
 * Phase 16 WP16.1 browser-safe DTM + OSM coastline asset loader.
 *
 * Browser path: fetch public/data/dtm_20m_u16.bin.gz -> DecompressionStream('gzip')
 * -> assert exactly 36,000,000 bytes, SHA-256 raw payload, 3000x6000, u16Min=800,
 * u16Max=36591, sea/land pixel counts -> decodeDtmU16().
 *
 * NEVER decodes dtm_20m_u16.png via canvas/createImageBitmap/Image/texImage2D.
 * Node test path (tsx/node --test): synchronous fallback via process.getBuiltinModule
 * so pure TerrainField tests work without an async boot. Browser code always loads
 * the async fetch path in main.ts before World construction.
 */
import { DTM_WIDTH, DTM_HEIGHT, DTM_PIXEL_COUNT, DTM_RAW_BYTES, decodeDtmU16, validateDtmRaster, type DtmRaster, type DtmStats } from "./dtmSampler";
import {
  DTM_ASSET_HEIGHT,
  DTM_ASSET_LAND_PIXELS,
  DTM_ASSET_RAW_BYTES,
  DTM_ASSET_SEA_PIXELS,
  DTM_ASSET_U16_MAX,
  DTM_ASSET_U16_MIN,
  DTM_ASSET_WIDTH,
  DTM_GZ_BYTES,
  DTM_GZ_SHA256,
  DTM_RAW_SHA256,
  COASTLINE_ASSET_BYTES,
  COASTLINE_ASSET_SHA256,
} from "./phase16GeneratedData";
import { resolveAssetUrl } from "../engine/assetManager";

export const DTM_GZ_PATH = "data/dtm_20m_u16.bin.gz";
export const COASTLINE_PATH = "data/coastline_3826.json";

export interface CoastlineRingPolygon {
  readonly type?: string;
  readonly polygon: readonly (readonly [number, number])[];
}

export interface OsmCoastlineData {
  readonly crs: string;
  readonly origin: readonly [number, number];
  readonly surf_polyline: readonly [number, number][];
  readonly land_polygons: readonly (readonly (readonly [number, number])[])[];
  readonly surf_loops: readonly (readonly [number, number][])[];
  readonly stats?: Record<string, unknown>;
}

export interface DtmAssetTelemetry {
  source: "MOI 20m DTM (16-bit)";
  rawBytes: number;
  gzBytes: number;
  gzSha256: string;
  rawSha256: string;
  width: number;
  height: number;
  u16Min: number;
  u16Max: number;
  seaPixels: number;
  landPixels: number;
  assetUrl: string;
  loadMs: number;
  loader: "fetch-gzip" | "fetch-raw-http-decoded" | "bytes";
}

let cachedRaster: DtmRaster | null = null;
let cachedTelemetry: DtmAssetTelemetry | null = null;
let cachedCoastline: OsmCoastlineData | null = null;

type NodeBuiltin = { getBuiltinModule?: (id: string) => unknown } | undefined;
function nodeModule<T>(id: string): T | null {
  const proc = (globalThis as unknown as { process?: NodeBuiltin }).process;
  const mod = proc?.getBuiltinModule?.(id);
  return (mod as T) ?? null;
}

function isGzip(bytes: Uint8Array): boolean {
  return bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

function hostIsLittleEndian(): boolean {
  return new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
}

function decodeRawPayload(raw: Uint8Array, loader: DtmAssetTelemetry["loader"], loadMs: number, gzLen = DTM_GZ_BYTES): DtmRaster {
  if (raw.byteLength !== DTM_ASSET_RAW_BYTES) {
    throw new Error(`DTM asset byte assertion failed: expected ${DTM_ASSET_RAW_BYTES}, got ${raw.byteLength}`);
  }
  if (!hostIsLittleEndian()) {
    throw new Error("DTM raw u16 payload requires a little-endian host");
  }
  // Copy into a 2-byte aligned ArrayBuffer view (byteOffset of fetch buffers can be arbitrary).
  const aligned = new ArrayBuffer(raw.byteLength);
  new Uint8Array(aligned).set(raw);
  const u16 = new Uint16Array(aligned);
  if (u16.length !== DTM_PIXEL_COUNT) {
    throw new Error(`DTM asset Uint16 length assertion failed: expected ${DTM_PIXEL_COUNT}, got ${u16.length}`);
  }
  const raster = decodeDtmU16(u16, DTM_ASSET_WIDTH, DTM_ASSET_HEIGHT, { strict: true });
  validateDtmRaster(raster, { strict: true });
  if (raster.width !== DTM_WIDTH || raster.height !== DTM_HEIGHT || raster.data.length !== DTM_PIXEL_COUNT) {
    throw new Error("DTM raster dimensions assertion failed");
  }
  // Full statistics pass: strict validation already scanned min/max; recompute sea/land counts.
  let seaPixels = 0;
  let landPixels = 0;
  const data = raster.data;
  for (let i = 0; i < data.length; i++) {
    const v = data[i];
    if (v === DTM_ASSET_U16_MIN) seaPixels++;
    else if (v > DTM_ASSET_U16_MIN) landPixels++;
  }
  if (seaPixels !== DTM_ASSET_SEA_PIXELS || landPixels !== DTM_ASSET_LAND_PIXELS) {
    throw new Error(`DTM asset sea/land count assertion failed: sea=${seaPixels} land=${landPixels}`);
  }
  cachedRaster = raster;
  cachedTelemetry = {
    source: "MOI 20m DTM (16-bit)",
    rawBytes: raw.byteLength,
    gzBytes: gzLen,
    gzSha256: DTM_GZ_SHA256,
    rawSha256: DTM_RAW_SHA256,
    width: raster.width,
    height: raster.height,
    u16Min: DTM_ASSET_U16_MIN,
    u16Max: DTM_ASSET_U16_MAX,
    seaPixels,
    landPixels,
    assetUrl: resolveAssetUrl(DTM_GZ_PATH),
    loadMs: +loadMs.toFixed(1),
    loader,
  };
  return raster;
}

async function sha256Hex(bytes: Uint8Array): Promise<string | null> {
  const sub = (globalThis as unknown as { crypto?: { subtle?: SubtleCrypto } }).crypto?.subtle;
  if (!sub) return null;
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const digest = await sub.digest("SHA-256", buf);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Async browser loader: fetch gzip raw u16 DTM, decompress, hard-assert everything before use. */
export async function loadDtmAsset(options?: { fetchImpl?: typeof fetch }): Promise<DtmRaster> {
  if (cachedRaster) return cachedRaster;
  const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
  const fetchImpl = options?.fetchImpl ?? fetch;
  const url = resolveAssetUrl(DTM_GZ_PATH);
  const res = await fetchImpl(url);
  if (!res.ok) throw new Error(`DTM asset fetch failed: ${res.status} ${url}`);
  const fetched = new Uint8Array(await res.arrayBuffer());
  let raw: Uint8Array;
  let loader: DtmAssetTelemetry["loader"] = "fetch-gzip";
  if (fetched.byteLength === DTM_GZ_BYTES && isGzip(fetched)) {
    const gzHash = await sha256Hex(fetched);
    if (gzHash !== null && gzHash !== DTM_GZ_SHA256) {
      throw new Error(`DTM gzip SHA-256 mismatch: expected ${DTM_GZ_SHA256}, got ${gzHash}`);
    }
    if (typeof DecompressionStream === "undefined") {
      throw new Error("DecompressionStream('gzip') unavailable for DTM asset");
    }
    const stream = new Blob([fetched]).stream().pipeThrough(new DecompressionStream("gzip"));
    raw = new Uint8Array(await new Response(stream).arrayBuffer());
  } else if (fetched.byteLength === DTM_ASSET_RAW_BYTES && !isGzip(fetched)) {
    // Some static servers (e.g. vite preview) transparently honour gzip Content-Encoding
    // for *.gz paths, so fetch() already yields the 36,000,000-byte raw u16 payload.
    raw = fetched;
    loader = "fetch-raw-http-decoded";
  } else {
    throw new Error(`DTM asset byte assertion failed: expected ${DTM_GZ_BYTES} gzip or ${DTM_ASSET_RAW_BYTES} raw bytes, got ${fetched.byteLength}`);
  }
  if (raw.byteLength !== DTM_ASSET_RAW_BYTES) {
    throw new Error(`DTM decompressed size assertion failed: expected ${DTM_ASSET_RAW_BYTES}, got ${raw.byteLength}`);
  }
  const rawHash = await sha256Hex(raw);
  if (rawHash !== null && rawHash !== DTM_RAW_SHA256) {
    throw new Error(`DTM raw SHA-256 mismatch: expected ${DTM_RAW_SHA256}, got ${rawHash}`);
  }
  const dt = typeof performance !== "undefined" ? performance.now() - t0 : Date.now() - t0;
  return decodeRawPayload(raw, loader, dt, DTM_GZ_BYTES);
}

/** Synchronous Node/test loader (reads committed public/data asset; same asserts). */
function loadDtmAssetSyncNode(): DtmRaster {
  if (cachedRaster) return cachedRaster;
  const fs = nodeModule<{ readFileSync: (p: string) => Uint8Array }>("node:fs");
  const zlib = nodeModule<{ gunzipSync: (b: Uint8Array) => Uint8Array }>("node:zlib");
  const crypto = nodeModule<{ createHash: (alg: string) => { update: (b: Uint8Array) => { digest: (hex: string) => string } } }>("node:crypto");
  if (!fs || !zlib) {
    throw new Error("DTM asset not loaded: call await loadDtmAsset() before using TerrainField in the browser");
  }
  const t0 = Date.now();
  const root = (globalThis as unknown as { process?: { cwd: () => string } }).process?.cwd?.() ?? ".";
  const gzPath = `${root}/public/data/dtm_20m_u16.bin.gz`;
  const gz = fs.readFileSync(gzPath);
  if (gz.byteLength !== DTM_GZ_BYTES) {
    throw new Error(`DTM gzip byte assertion failed: expected ${DTM_GZ_BYTES}, got ${gz.byteLength}`);
  }
  if (crypto) {
    const h = crypto.createHash("sha256").update(gz).digest("hex");
    if (h !== DTM_GZ_SHA256) throw new Error(`DTM gzip SHA-256 mismatch: ${h}`);
  }
  const raw = zlib.gunzipSync(gz);
  if (raw.byteLength !== DTM_ASSET_RAW_BYTES) {
    throw new Error(`DTM decompressed size assertion failed: expected ${DTM_ASSET_RAW_BYTES}, got ${raw.byteLength}`);
  }
  if (crypto) {
    const h = crypto.createHash("sha256").update(raw).digest("hex");
    if (h !== DTM_RAW_SHA256) throw new Error(`DTM raw SHA-256 mismatch: ${h}`);
  }
  return decodeRawPayload(raw, "bytes", Date.now() - t0, gz.byteLength);
}

/** Returns the validated real MOI DTM raster (sync Node fallback / cached browser load). */
export function getDtmRaster(): DtmRaster {
  return cachedRaster ?? loadDtmAssetSyncNode();
}

export function getDtmAssetTelemetry(): DtmAssetTelemetry | null {
  return cachedTelemetry;
}

export function hasDtmRaster(): boolean {
  return cachedRaster !== null;
}

function validateCoastline(data: unknown): OsmCoastlineData {
  if (!data || typeof data !== "object") throw new Error("Invalid coastline asset JSON");
  const c = data as Partial<OsmCoastlineData>;
  if (!Array.isArray(c.surf_polyline) || c.surf_polyline.length < 1000) {
    throw new Error("Coastline asset surf_polyline missing/incomplete");
  }
  if (!Array.isArray(c.land_polygons) || c.land_polygons.length < 1) {
    throw new Error("Coastline asset land_polygons missing");
  }
  if (!Array.isArray(c.surf_loops)) throw new Error("Coastline asset surf_loops missing");
  return c as OsmCoastlineData;
}

/** Async browser loader for the OSM EPSG:3826 coastline asset. */
export async function loadCoastlineAsset(options?: { fetchImpl?: typeof fetch }): Promise<OsmCoastlineData> {
  if (cachedCoastline) return cachedCoastline;
  const fetchImpl = options?.fetchImpl ?? fetch;
  const url = resolveAssetUrl(COASTLINE_PATH);
  const res = await fetchImpl(url);
  if (!res.ok) throw new Error(`Coastline asset fetch failed: ${res.status} ${url}`);
  const raw = new Uint8Array(await res.arrayBuffer());
  if (raw.byteLength !== COASTLINE_ASSET_BYTES) {
    throw new Error(`Coastline asset size mismatch: expected ${COASTLINE_ASSET_BYTES}, got ${raw.byteLength}`);
  }
  const h = await sha256Hex(raw);
  if (h !== null && h !== COASTLINE_ASSET_SHA256) {
    throw new Error(`Coastline asset SHA-256 mismatch: ${h}`);
  }
  const parsed = JSON.parse(new TextDecoder().decode(raw)) as unknown;
  cachedCoastline = validateCoastline(parsed);
  return cachedCoastline;
}

/** Synchronous Node/test coastline fallback. */
function loadCoastlineSyncNode(): OsmCoastlineData {
  if (cachedCoastline) return cachedCoastline;
  const fs = nodeModule<{ readFileSync: (p: string, enc?: string) => string | Uint8Array }>("node:fs");
  const crypto = nodeModule<{ createHash: (alg: string) => { update: (b: Uint8Array) => { digest: (hex: string) => string } } }>("node:crypto");
  if (!fs) throw new Error("Coastline asset not loaded: call await loadCoastlineAsset() in browser boot");
  const root = (globalThis as unknown as { process?: { cwd: () => string } }).process?.cwd?.() ?? ".";
  const bytes = fs.readFileSync(`${root}/public/data/coastline_3826.json`) as Uint8Array;
  if (bytes.byteLength !== COASTLINE_ASSET_BYTES) {
    throw new Error(`Coastline asset size mismatch: expected ${COASTLINE_ASSET_BYTES}, got ${bytes.byteLength}`);
  }
  if (crypto) {
    const h = crypto.createHash("sha256").update(bytes).digest("hex");
    if (h !== COASTLINE_ASSET_SHA256) throw new Error(`Coastline asset SHA-256 mismatch: ${h}`);
  }
  cachedCoastline = validateCoastline(JSON.parse(new TextDecoder().decode(bytes)));
  return cachedCoastline;
}

export function getOsmCoastline(): OsmCoastlineData {
  return cachedCoastline ?? loadCoastlineSyncNode();
}

/** Browser boot helper: await both real GIS assets before constructing World. */
export async function preloadPhase16GisAssets(): Promise<void> {
  await Promise.all([loadDtmAsset(), loadCoastlineAsset()]);
}
