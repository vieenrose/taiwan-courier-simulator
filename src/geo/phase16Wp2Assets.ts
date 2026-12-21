/**
 * Phase 16 WP16.2 OSM road/waterway asset loader (browser fetch + Node sync fallback).
 *
 * Ships the verified `roads_3826.geojson` (1,177,182 B) and
 * `waterways_3826.geojson` (3,959,173 B) snapshots under public/data/ with
 * SHA-256 checks against the source GIS package hashes. Browser boot awaits
 * `loadWp2GeoJsonAssets()` before World construction; Node tests load the same
 * committed files synchronously via process.getBuiltinModule (same pattern as
 * src/geo/dtmAsset.ts).
 */
import { resolveAssetUrl } from "../engine/assetManager";
import type { RoadsGeoJson } from "./osmHighwayCompiler";

export const WP2_ROADS_PATH = "data/roads_3826.geojson";
export const WP2_WATERWAYS_PATH = "data/waterways_3826.geojson";
export const WP2_ROADS_BYTES = 1_177_182;
export const WP2_WATERWAYS_BYTES = 3_959_173;
export const WP2_ROADS_SHA256 = "e376b6b19e04c3404ae859f76c88d350b24567dfb0705c3ae4a830dca1f3f990";
export const WP2_WATERWAYS_SHA256 = "a6e752d111f5ed598617193790f9eb1a2979bbef929500e7a4c000f5f33fde0f";

export interface Wp2WaterwayFeature {
  id?: string | number;
  properties?: Record<string, unknown> | null;
  geometry?: { type?: string; coordinates?: unknown } | null;
}

export interface Wp2WaterwaysGeoJson {
  type?: string;
  features: readonly Wp2WaterwayFeature[];
}

export interface Wp2PrismWaterway {
  id: string;
  waterway: string;
  name?: string;
  coordinates: [number, number][];
}

let cachedRoads: RoadsGeoJson | null = null;
let cachedWaterways: Wp2WaterwaysGeoJson | null = null;
let cachedPrismWaterways: Wp2PrismWaterway[] | null = null;

type NodeBuiltin = { getBuiltinModule?: (id: string) => unknown } | undefined;
function nodeModule<T>(id: string): T | null {
  const proc = (globalThis as unknown as { process?: NodeBuiltin }).process;
  const mod = proc?.getBuiltinModule?.(id);
  return (mod as T) ?? null;
}

function sha256HexSync(bytes: Uint8Array): string | null {
  const crypto = nodeModule<{ createHash: (alg: string) => { update: (b: Uint8Array) => { digest: (hex: string) => string } } }>("node:crypto");
  if (!crypto) return null;
  return crypto.createHash("sha256").update(bytes).digest("hex");
}

async function sha256HexAsync(bytes: Uint8Array): Promise<string | null> {
  const subtle = (globalThis as unknown as { crypto?: { subtle?: SubtleCrypto } }).crypto?.subtle;
  if (!subtle) return null;
  const digest = await subtle.digest("SHA-256", new Uint8Array(bytes));
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function parseWaterways(raw: Wp2WaterwaysGeoJson): Wp2PrismWaterway[] {
  const out: Wp2PrismWaterway[] = [];
  const features = Array.isArray(raw?.features) ? raw.features : [];
  for (let i = 0; i < features.length; i++) {
    const f = features[i];
    if (!f?.properties || f.properties.kind !== "waterway" || typeof f.properties.waterway !== "string") continue;
    const baseId = String(f.id ?? `ww_${i}`);
    const nameProp = typeof f.properties.name === "string" ? { name: f.properties.name } : {};
    const geom = f.geometry;
    if (geom?.type === "LineString" && Array.isArray(geom.coordinates) && geom.coordinates.length >= 2) {
      const coordinates: [number, number][] = [];
      for (const c of geom.coordinates) {
        if (Array.isArray(c) && c.length >= 2) coordinates.push([Number(c[0]), Number(c[1])]);
      }
      if (coordinates.length >= 2) out.push({ id: baseId, waterway: f.properties.waterway, ...nameProp, coordinates });
    } else if (geom?.type === "MultiLineString" && Array.isArray(geom.coordinates)) {
      for (let p = 0; p < geom.coordinates.length; p++) {
        const part = geom.coordinates[p];
        if (!Array.isArray(part) || part.length < 2) continue;
        const coordinates: [number, number][] = [];
        for (const c of part) {
          if (Array.isArray(c) && c.length >= 2) coordinates.push([Number(c[0]), Number(c[1])]);
        }
        if (coordinates.length >= 2) {
          out.push({ id: `${baseId}#${p}`, waterway: f.properties.waterway, ...nameProp, coordinates });
        }
      }
    }
  }
  return out;
}

function setLoadedAssets(roads: RoadsGeoJson, waterways: Wp2WaterwaysGeoJson): void {
  cachedRoads = roads;
  cachedWaterways = waterways;
  cachedPrismWaterways = parseWaterways(waterways);
}

/** Async browser loader for the committed OSM roads/waterways snapshots. */
export async function loadWp2GeoJsonAssets(options?: { fetchImpl?: typeof fetch }): Promise<void> {
  if (cachedRoads && cachedWaterways) return;
  const fetchImpl = options?.fetchImpl ?? fetch;
  const [roadsRes, wwRes] = await Promise.all([
    fetchImpl(resolveAssetUrl(WP2_ROADS_PATH)),
    fetchImpl(resolveAssetUrl(WP2_WATERWAYS_PATH)),
  ]);
  if (!roadsRes.ok) throw new Error(`roads_3826.geojson fetch failed: ${roadsRes.status}`);
  if (!wwRes.ok) throw new Error(`waterways_3826.geojson fetch failed: ${wwRes.status}`);
  const roadsBytes = new Uint8Array(await roadsRes.arrayBuffer());
  const wwBytes = new Uint8Array(await wwRes.arrayBuffer());
  if (roadsBytes.byteLength !== WP2_ROADS_BYTES) {
    throw new Error(`roads asset size assertion failed: expected ${WP2_ROADS_BYTES}, got ${roadsBytes.byteLength}`);
  }
  if (wwBytes.byteLength !== WP2_WATERWAYS_BYTES) {
    throw new Error(`waterways asset size assertion failed: expected ${WP2_WATERWAYS_BYTES}, got ${wwBytes.byteLength}`);
  }
  const [rh, wh] = await Promise.all([sha256HexAsync(roadsBytes), sha256HexAsync(wwBytes)]);
  if (rh !== null && rh !== WP2_ROADS_SHA256) throw new Error(`roads asset SHA-256 mismatch: ${rh}`);
  if (wh !== null && wh !== WP2_WATERWAYS_SHA256) throw new Error(`waterways asset SHA-256 mismatch: ${wh}`);
  const roads = JSON.parse(new TextDecoder().decode(roadsBytes)) as RoadsGeoJson;
  const ww = JSON.parse(new TextDecoder().decode(wwBytes)) as Wp2WaterwaysGeoJson;
  if (!Array.isArray(roads?.features) || !Array.isArray(ww?.features)) throw new Error("Invalid WP16.2 GeoJSON assets");
  setLoadedAssets(roads, ww);
}

function loadSyncNode<T>(file: string, bytesExpected: number, shaExpected: string): T {
  const fs = nodeModule<{ readFileSync: (p: string) => Uint8Array }>("node:fs");
  if (!fs) {
    throw new Error("WP16.2 GeoJSON assets not loaded: call await loadWp2GeoJsonAssets() before World construction in browser");
  }
  const root = (globalThis as unknown as { process?: { cwd: () => string } }).process?.cwd?.() ?? ".";
  const bytes = fs.readFileSync(`${root}/public/${file}`);
  if (bytes.byteLength !== bytesExpected) {
    throw new Error(`${file} size assertion failed: expected ${bytesExpected}, got ${bytes.byteLength}`);
  }
  const h = sha256HexSync(bytes);
  if (h !== null && h !== shaExpected) throw new Error(`${file} SHA-256 mismatch: ${h}`);
  return JSON.parse(new TextDecoder().decode(bytes)) as T;
}

export function getWp2RoadsGeoJson(): RoadsGeoJson {
  if (cachedRoads) return cachedRoads;
  cachedRoads = loadSyncNode<RoadsGeoJson>(WP2_ROADS_PATH, WP2_ROADS_BYTES, WP2_ROADS_SHA256);
  return cachedRoads;
}

export function getWp2WaterwaysGeoJson(): Wp2WaterwaysGeoJson {
  if (cachedWaterways) return cachedWaterways;
  cachedWaterways = loadSyncNode<Wp2WaterwaysGeoJson>(WP2_WATERWAYS_PATH, WP2_WATERWAYS_BYTES, WP2_WATERWAYS_SHA256);
  cachedPrismWaterways = parseWaterways(cachedWaterways);
  return cachedWaterways;
}

export function getWp2PrismWaterways(): Wp2PrismWaterway[] {
  if (!cachedPrismWaterways) getWp2WaterwaysGeoJson();
  return cachedPrismWaterways ?? [];
}

export function hasWp2GeoJsonAssets(): boolean {
  return cachedRoads !== null || nodeModule("node:fs") !== null;
}
