#!/usr/bin/env node
/**
 * M13.3 Deliverable 2.4 — Programmatic GLB Manifest Audit (`tools/m13_assets/audit_m13_manifest.mjs`)
 * Parses all 10 binary .glb files in public/assets/m13/, extracts exact triangle counts,
 * LOD hierarchies, UV2 (TEXCOORD_1), COLOR_0 wind weights, required node names, and
 * validates the full manifest against `validateM13AssetManifest` from `src/courier/m13/m13AssetContracts.ts`.
 */

import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  HEAVY_COE_RIG_COUNT,
  HERO_CAB_CONTRACT,
  HERO_CAB_REQUIRED_PIVOTS,
  HERO_FLEET_CATALOG,
  TW_STREETSCAPE_CATALOG,
  validateM13AssetManifest,
} from '../../src/courier/m13/m13AssetContracts.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');
const M13_DIR = path.join(REPO_ROOT, 'public/assets/m13');

function parseGlb(filePath) {
  const buf = readFileSync(filePath);
  if (buf.readUInt32LE(0) !== 0x46546c67) {
    throw new Error(`Invalid GLB magic: ${filePath}`);
  }
  const jsonLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const nodes = gltf.nodes ?? [];
  const meshes = gltf.meshes ?? [];
  const accessors = gltf.accessors ?? [];
  const materials = gltf.materials ?? [];

  function subtreeStats(nodeIdx) {
    const n = nodes[nodeIdx];
    let tris = 0;
    let hasUv2 = true;
    let hasColor0 = true;
    let primCount = 0;
    if (n.mesh !== undefined) {
      const m = meshes[n.mesh];
      for (const p of m.primitives ?? []) {
        primCount++;
        const idxAcc = accessors[p.indices];
        tris += Math.round((idxAcc?.count ?? 0) / 3);
        if (p.attributes?.TEXCOORD_1 === undefined) hasUv2 = false;
        if (p.attributes?.COLOR_0 === undefined) hasColor0 = false;
      }
    }
    for (const cIdx of n.children ?? []) {
      const sub = subtreeStats(cIdx);
      tris += sub.tris;
      if (sub.primCount > 0) {
        hasUv2 = hasUv2 && sub.hasUv2;
        hasColor0 = hasColor0 && sub.hasColor0;
      }
      primCount += sub.primCount;
    }
    return { tris, hasUv2: primCount > 0 ? hasUv2 : false, hasColor0: primCount > 0 ? hasColor0 : false, primCount };
  }

  const nodeByName = new Map();
  nodes.forEach((n, i) => {
    if (n.name) nodeByName.set(n.name, i);
  });

  const sceneRoots = gltf.scenes?.[gltf.scene ?? 0]?.nodes ?? [0];
  let totalTris = 0;
  let allHaveUv2 = true;
  let allHaveColor0 = true;
  for (const rIdx of sceneRoots) {
    const st = subtreeStats(rIdx);
    totalTris += st.tris;
    allHaveUv2 = allHaveUv2 && st.hasUv2;
    allHaveColor0 = allHaveColor0 && st.hasColor0;
  }

  return {
    bytes: statSync(filePath).size,
    totalTris,
    allHaveUv2,
    allHaveColor0,
    nodeNames: nodes.map((n) => n.name).filter(Boolean),
    materialNames: materials.map((m) => m.name).filter(Boolean),
    subtreeStatsByName: (name) => {
      const idx = nodeByName.get(name);
      return idx === undefined ? null : subtreeStats(idx);
    },
  };
}

const files = [
  'm13_hero_cab_1p.glb',
  'm13_fleet_t0_cargo_trike.glb',
  'm13_fleet_t1_blue_pickup.glb',
  'm13_fleet_t2a_dongrong_box.glb',
  'm13_fleet_t2b_shanmao_reefer.glb',
  'm13_tw_streetkit_buildings.glb',
  'm13_tw_streetkit_props.glb',
  'm13_tw_streetkit_utility.glb',
  'm13_tw_streetkit_road.glb',
  'm13_tw_streetkit_foliage.glb',
];

const parsed = {};
let totalBytes = 0;
for (const f of files) {
  const full = path.join(M13_DIR, f);
  if (!existsSync(full)) {
    console.error(`MISSING GLB: ${full}`);
    process.exit(1);
  }
  parsed[f] = parseGlb(full);
  totalBytes += parsed[f].bytes;
}

const cab = parsed['m13_hero_cab_1p.glb'];
const heroFleetEntries = [];
for (const tier of ['T0', 'T1', 'T2A', 'T2B']) {
  const spec = HERO_FLEET_CATALOG[tier];
  const g = parsed[spec.glbFilename];
  const l0 = g.subtreeStatsByName('LOD0');
  const l1 = g.subtreeStatsByName('LOD1');
  const l2 = g.subtreeStatsByName('LOD2');
  heroFleetEntries.push({
    tier,
    assetId: spec.assetId,
    brandLabel: spec.parodyBrand,
    isHeavyCoeRig: false,
    hasUv2Ao: Boolean(l0?.hasUv2 && l1?.hasUv2 && l2?.hasUv2),
    lod0Tris: l0?.tris ?? 0,
    lod1Tris: l1?.tris ?? 0,
    lod2Tris: l2?.tris ?? 0,
  });
}

const streetscapeProps = [];
const extraViolations = [];

// Verify all 9 Hero Cab material slots
for (const slot of HERO_CAB_CONTRACT.materialSlots) {
  if (!cab.materialNames.includes(slot)) {
    extraViolations.push(`Hero Cab missing material slot: ${slot}`);
  }
}

// Verify all Hero Fleet material slots
for (const tier of ['T0', 'T1', 'T2A', 'T2B']) {
  const spec = HERO_FLEET_CATALOG[tier];
  const g = parsed[spec.glbFilename];
  for (const slot of spec.materialSlots) {
    if (!g.materialNames.includes(slot)) {
      extraViolations.push(`Fleet ${tier} (${spec.glbFilename}) missing material slot: ${slot}`);
    }
  }
}

// Verify all 23 Streetscape archetypes verbatim against TW_STREETSCAPE_CATALOG
for (const [id, spec] of Object.entries(TW_STREETSCAPE_CATALOG)) {
  const g = parsed[spec.glbFilename];
  const st = g?.subtreeStatsByName(spec.meshNodeName);
  if (!st) {
    extraViolations.push(`Streetscape ${id}: missing node ${spec.meshNodeName} in ${spec.glbFilename}`);
    continue;
  }
  if (st.tris <= 0 || st.tris > spec.lod0MaxTris) {
    extraViolations.push(`Streetscape ${id} (${spec.meshNodeName}): tris=${st.tris} exceeds lod0MaxTris=${spec.lod0MaxTris}`);
  }
  if (spec.requiresUv2Ao && !st.hasUv2) {
    extraViolations.push(`Streetscape ${id} (${spec.meshNodeName}): missing mandatory UV2 AO (TEXCOORD_1)`);
  }
  if (spec.category === 'subtropical_foliage' && !st.hasColor0) {
    extraViolations.push(`Streetscape ${id} (${spec.meshNodeName}): missing mandatory COLOR_0 wind weights`);
  }
  streetscapeProps.push({
    id: spec.id,
    label: spec.labelZh,
    brandLabel: spec.parodyBrand,
    triangleCount: st.tris,
  });
}

const manifestInput = {
  heroCab: {
    assetId: HERO_CAB_CONTRACT.assetId,
    triangleCount: cab.totalTris,
    hasUv2Ao: cab.allHaveUv2,
    pivots: cab.nodeNames,
    materialNames: cab.materialNames,
  },
  heroFleet: heroFleetEntries,
  streetscapeProps,
  heavyCoeRigCount: HEAVY_COE_RIG_COUNT,
  totalGlbPayloadMB: Number((totalBytes / (1024 * 1024)).toFixed(3)),
};

const verdict = validateM13AssetManifest(manifestInput);
const allViolations = [...verdict.violations, ...extraViolations];

const summary = {
  valid: verdict.valid && extraViolations.length === 0,
  totalGlbCount: files.length,
  totalGlbPayloadMB: manifestInput.totalGlbPayloadMB,
  heroCab: {
    file: 'm13_hero_cab_1p.glb',
    mb: Number((cab.bytes / (1024 * 1024)).toFixed(3)),
    tris: cab.totalTris,
    hasUv2Ao: cab.allHaveUv2,
    matchedPivots: HERO_CAB_REQUIRED_PIVOTS.filter((p) => cab.nodeNames.includes(p)).length,
    requiredPivots: HERO_CAB_REQUIRED_PIVOTS.length,
    materials: cab.materialNames,
  },
  heroFleet: heroFleetEntries.map((f) => ({
    ...f,
    mb: Number((parsed[HERO_FLEET_CATALOG[f.tier].glbFilename].bytes / (1024 * 1024)).toFixed(3)),
  })),
  streetscapeCount: streetscapeProps.length,
  streetscapeFiles: files.slice(5).map((f) => ({
    file: f,
    mb: Number((parsed[f].bytes / (1024 * 1024)).toFixed(3)),
    totalTris: parsed[f].totalTris,
    hasUv2: parsed[f].allHaveUv2,
    hasColor0: parsed[f].allHaveColor0,
  })),
  violations: allViolations,
};

console.log(JSON.stringify(summary, null, 2));
if (!summary.valid) {
  console.error('\nM13 ASSET MANIFEST AUDIT FAILED!');
  process.exit(1);
}
console.log('\nM13 ASSET MANIFEST AUDIT PASSED (10/10 GLBs, 0 violations)!');
