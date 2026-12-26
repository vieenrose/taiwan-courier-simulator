/**
 * Milestone 16 (v3.1.0) — Nano Banana 3 2K Vernacular Taiwanese PBR Plate Registry & VRAM Accounting.
 * Pure TypeScript registry for the 5 offline-compiled PBR plates, ORM [R=AO, G=Roughness, B=Metallic]
 * physical channel calibrations, UV tiling scales, runtime 1024x1024 mipmapped GPU VRAM byte accounting,
 * and PBR shader sampler binding contracts.
 */

import { HEAVY_COE_RIG_COUNT } from './m16ScooterKinematics';

export const M15_BASELINE_CAREER_VRAM_MB = 337.3 as const;
export const M16_CAREER_TARGET_VRAM_CAP_MB = 365.0 as const;
export const M16_CAREER_HARD_VRAM_CAP_MB = 384.0 as const;
export const M16_GLB_AND_SCOOTER_RTT_NET_DELTA_BYTES = 891289 as const;
export const M16_RETIRED_PROCEDURAL_SCRATCH_BYTES = 1520435 as const;

export type M16PbrPlateId =
  | 'pbr_tw_xishizi_qilou_2k'
  | 'pbr_tw_toutian_mosaic_tile_2k'
  | 'pbr_tw_tai9_weathered_asphalt_2k'
  | 'pbr_tw_tiepiwu_corrugated_2k'
  | 'pbr_tw_scooter_topbox_atlas_2k';

export type GpuTextureCompressionFormat =
  | 'BC7_OR_ASTC_8BPP_MIPMAPPED'
  | 'RGBA8_UNCOMPRESSED_MIPMAPPED';

export interface OrmChannelPackingSpec {
  readonly redChannel: 'AMBIENT_OCCLUSION';
  readonly greenChannel: 'ROUGHNESS';
  readonly blueChannel: 'METALLIC';
  readonly aoMin: number;
  readonly aoMax: number;
  readonly roughnessMin: number;
  readonly roughnessMax: number;
  readonly wetPuddleMinRoughness: number | null;
  readonly metallicMin: number;
  readonly metallicMax: number;
}

export interface PbrMaterialSamplerBinding {
  readonly materialKey: string;
  readonly albedoSamplerProp: 'albedoTexture';
  readonly normalSamplerProp: 'bumpTexture';
  readonly ormSamplerProp: 'metallicTexture';
  readonly useAmbientOcclusionFromMetallicTextureRed: true;
  readonly useRoughnessFromMetallicTextureGreen: true;
  readonly useMetallnessFromMetallicTextureBlue: true;
  readonly normalTangentSpace: 'OPENGL_PLUS_Y';
  readonly invertNormalMapX: false;
  readonly invertNormalMapY: false;
}

export interface M16PbrPlateEntry {
  readonly plateId: M16PbrPlateId;
  readonly titleZh: string;
  readonly architecturalRoleZh: string;
  readonly seamlessTileable: boolean;
  readonly watermarkHealBottomRight: boolean;
  readonly masterResolutionPx: 2048;
  readonly runtimeResolutionPx: 1024;
  readonly uvTilingScaleU: number;
  readonly uvTilingScaleV: number;
  readonly worldMetersPerTileU: number;
  readonly worldMetersPerTileV: number;
  readonly ormPacking: OrmChannelPackingSpec;
  readonly runtimeAssetPaths: {
    readonly albedoPng: string;
    readonly normalGlPng: string;
    readonly ormPng: string;
  };
  readonly materialBinding: PbrMaterialSamplerBinding;
}

function makeBinding(materialKey: string): PbrMaterialSamplerBinding {
  return Object.freeze({
    materialKey,
    albedoSamplerProp: 'albedoTexture',
    normalSamplerProp: 'bumpTexture',
    ormSamplerProp: 'metallicTexture',
    useAmbientOcclusionFromMetallicTextureRed: true,
    useRoughnessFromMetallicTextureGreen: true,
    useMetallnessFromMetallicTextureBlue: true,
    normalTangentSpace: 'OPENGL_PLUS_Y',
    invertNormalMapX: false,
    invertNormalMapY: false,
  });
}

export const M16_PBR_PLATE_MANIFEST: readonly M16PbrPlateEntry[] = Object.freeze([
  Object.freeze({
    plateId: 'pbr_tw_xishizi_qilou_2k',
    titleZh: '台灣騎樓洗石子柱面材質',
    architecturalRoleZh: '騎樓廊柱、柱礎與門楣細粒河石洗石子',
    seamlessTileable: true,
    watermarkHealBottomRight: true,
    masterResolutionPx: 2048,
    runtimeResolutionPx: 1024,
    uvTilingScaleU: 2.5,
    uvTilingScaleV: 2.5,
    worldMetersPerTileU: 0.85,
    worldMetersPerTileV: 0.85,
    ormPacking: Object.freeze({
      redChannel: 'AMBIENT_OCCLUSION',
      greenChannel: 'ROUGHNESS',
      blueChannel: 'METALLIC',
      aoMin: 0.65,
      aoMax: 1.0,
      roughnessMin: 0.78,
      roughnessMax: 0.94,
      wetPuddleMinRoughness: null,
      metallicMin: 0.0,
      metallicMax: 0.0,
    }),
    runtimeAssetPaths: Object.freeze({
      albedoPng: 'textures/m16/pbr_tw_xishizi_qilou_2k_albedo.png',
      normalGlPng: 'textures/m16/pbr_tw_xishizi_qilou_2k_normal_gl.png',
      ormPng: 'textures/m16/pbr_tw_xishizi_qilou_2k_orm.png',
    }),
    materialBinding: makeBinding('mat_m16_xishizi_qilou'),
  }),
  Object.freeze({
    plateId: 'pbr_tw_toutian_mosaic_tile_2k',
    titleZh: '透天厝二丁掛與馬賽克外牆磁磚',
    architecturalRoleZh: '1980年代街屋立面釉面二丁掛、方格馬賽克與深灰水泥填縫',
    seamlessTileable: true,
    watermarkHealBottomRight: true,
    masterResolutionPx: 2048,
    runtimeResolutionPx: 1024,
    uvTilingScaleU: 3.0,
    uvTilingScaleV: 3.0,
    worldMetersPerTileU: 1.2,
    worldMetersPerTileV: 1.2,
    ormPacking: Object.freeze({
      redChannel: 'AMBIENT_OCCLUSION',
      greenChannel: 'ROUGHNESS',
      blueChannel: 'METALLIC',
      aoMin: 0.55,
      aoMax: 0.95,
      roughnessMin: 0.28,
      roughnessMax: 0.88,
      wetPuddleMinRoughness: null,
      metallicMin: 0.0,
      metallicMax: 0.0,
    }),
    runtimeAssetPaths: Object.freeze({
      albedoPng: 'textures/m16/pbr_tw_toutian_mosaic_tile_2k_albedo.png',
      normalGlPng: 'textures/m16/pbr_tw_toutian_mosaic_tile_2k_normal_gl.png',
      ormPng: 'textures/m16/pbr_tw_toutian_mosaic_tile_2k_orm.png',
    }),
    materialBinding: makeBinding('mat_m16_toutian_mosaic_tile'),
  }),
  Object.freeze({
    plateId: 'pbr_tw_tai9_weathered_asphalt_2k',
    titleZh: '台9線風化玄武岩骨材柏油路面',
    architecturalRoleZh: '台9線海岸公路粗骨材瀝青、焦油修補接縫與營業所雨夜場坪',
    seamlessTileable: true,
    watermarkHealBottomRight: true,
    masterResolutionPx: 2048,
    runtimeResolutionPx: 1024,
    uvTilingScaleU: 4.0,
    uvTilingScaleV: 4.0,
    worldMetersPerTileU: 3.5,
    worldMetersPerTileV: 3.5,
    ormPacking: Object.freeze({
      redChannel: 'AMBIENT_OCCLUSION',
      greenChannel: 'ROUGHNESS',
      blueChannel: 'METALLIC',
      aoMin: 0.7,
      aoMax: 1.0,
      roughnessMin: 0.68,
      roughnessMax: 0.88,
      wetPuddleMinRoughness: 0.08,
      metallicMin: 0.0,
      metallicMax: 0.0,
    }),
    runtimeAssetPaths: Object.freeze({
      albedoPng: 'textures/m16/pbr_tw_tai9_weathered_asphalt_2k_albedo.png',
      normalGlPng: 'textures/m16/pbr_tw_tai9_weathered_asphalt_2k_normal_gl.png',
      ormPng: 'textures/m16/pbr_tw_tai9_weathered_asphalt_2k_orm.png',
    }),
    materialBinding: makeBinding('mat_m16_tai9_weathered_asphalt'),
  }),
  Object.freeze({
    plateId: 'pbr_tw_tiepiwu_corrugated_2k',
    titleZh: '東台灣海岸灰綠風化鐵皮浪板',
    architecturalRoleZh: '車庫廠房與透天頂樓加蓋梯形烤漆浪板、鍍鋅刮痕與螺絲鏽斑',
    seamlessTileable: true,
    watermarkHealBottomRight: true,
    masterResolutionPx: 2048,
    runtimeResolutionPx: 1024,
    uvTilingScaleU: 2.0,
    uvTilingScaleV: 2.0,
    worldMetersPerTileU: 1.8,
    worldMetersPerTileV: 1.8,
    ormPacking: Object.freeze({
      redChannel: 'AMBIENT_OCCLUSION',
      greenChannel: 'ROUGHNESS',
      blueChannel: 'METALLIC',
      aoMin: 0.6,
      aoMax: 1.0,
      roughnessMin: 0.32,
      roughnessMax: 0.88,
      wetPuddleMinRoughness: null,
      metallicMin: 0.0,
      metallicMax: 0.85,
    }),
    runtimeAssetPaths: Object.freeze({
      albedoPng: 'textures/m16/pbr_tw_tiepiwu_corrugated_2k_albedo.png',
      normalGlPng: 'textures/m16/pbr_tw_tiepiwu_corrugated_2k_normal_gl.png',
      ormPng: 'textures/m16/pbr_tw_tiepiwu_corrugated_2k_orm.png',
    }),
    materialBinding: makeBinding('mat_m16_tiepiwu_corrugated'),
  }),
  Object.freeze({
    plateId: 'pbr_tw_scooter_topbox_atlas_2k',
    titleZh: '125cc 宅配機車與保溫後箱塗裝貼紙圖集',
    architecturalRoleZh: '東榮速配125、山貓快遞、紅白反光斜紋、白牌M16-8829與車殼分色UV圖集',
    seamlessTileable: false,
    watermarkHealBottomRight: false,
    masterResolutionPx: 2048,
    runtimeResolutionPx: 1024,
    uvTilingScaleU: 1.0,
    uvTilingScaleV: 1.0,
    worldMetersPerTileU: 1.0,
    worldMetersPerTileV: 1.0,
    ormPacking: Object.freeze({
      redChannel: 'AMBIENT_OCCLUSION',
      greenChannel: 'ROUGHNESS',
      blueChannel: 'METALLIC',
      aoMin: 0.9,
      aoMax: 1.0,
      roughnessMin: 0.18,
      roughnessMax: 0.55,
      wetPuddleMinRoughness: null,
      metallicMin: 0.05,
      metallicMax: 0.15,
    }),
    runtimeAssetPaths: Object.freeze({
      albedoPng: 'textures/m16/pbr_tw_scooter_topbox_atlas_2k_albedo.png',
      normalGlPng: 'textures/m16/pbr_tw_scooter_topbox_atlas_2k_normal_gl.png',
      ormPng: 'textures/m16/pbr_tw_scooter_topbox_atlas_2k_orm.png',
    }),
    materialBinding: makeBinding('mat_m16_scooter_topbox_atlas'),
  }),
]);

export function getPbrPlateById(plateId: M16PbrPlateId): M16PbrPlateEntry {
  for (let i = 0; i < M16_PBR_PLATE_MANIFEST.length; i += 1) {
    const entry = M16_PBR_PLATE_MANIFEST[i];
    if (entry !== undefined && entry.plateId === plateId) {
      return entry;
    }
  }
  throw new Error(`Unknown M16 PBR plate ID: ${plateId}`);
}

export function computeSingleTextureMipmappedVramBytes(
  resolutionPx: number,
  format: GpuTextureCompressionFormat = 'BC7_OR_ASTC_8BPP_MIPMAPPED',
): number {
  const baseSide = Math.max(1, Math.trunc(resolutionPx));
  let width = baseSide;
  let height = baseSide;
  let totalBytes = 0;

  while (true) {
    if (format === 'BC7_OR_ASTC_8BPP_MIPMAPPED') {
      const blocksX = Math.max(1, Math.ceil(width / 4));
      const blocksY = Math.max(1, Math.ceil(height / 4));
      totalBytes += blocksX * blocksY * 16;
    } else {
      totalBytes += width * height * 4;
    }
    if (width === 1 && height === 1) {
      break;
    }
    width = Math.max(1, width >> 1);
    height = Math.max(1, height >> 1);
  }

  return totalBytes;
}

export function computePlateSetRuntimeVramBytes(
  entry: M16PbrPlateEntry,
  format: GpuTextureCompressionFormat = 'BC7_OR_ASTC_8BPP_MIPMAPPED',
): number {
  // 3 runtime maps per plate: Albedo (sRGB) + OpenGL Normal (RGB) + Packed ORM (R=AO, G=Roughness, B=Metallic)
  return 3 * computeSingleTextureMipmappedVramBytes(entry.runtimeResolutionPx, format);
}

export interface M16VramBudgetAudit {
  readonly withinCareerTargetCap: boolean;
  readonly withinHardCap: boolean;
  readonly heavyCoeRigCount: typeof HEAVY_COE_RIG_COUNT;
  readonly plateCount: number;
  readonly totalTextureMaps: number;
  readonly pbrTexturesVramBytes: number;
  readonly netM16VramDeltaMb: number;
  readonly baselineM15CareerVramMb: number;
  readonly projectedM16CareerVramMb: number;
  readonly careerTargetCapMb: number;
  readonly hardCapMb: number;
  readonly headroomToTargetMb: number;
  readonly headroomToHardCapMb: number;
}

export function auditM16PbrVramBudget(
  format: GpuTextureCompressionFormat = 'BC7_OR_ASTC_8BPP_MIPMAPPED',
): M16VramBudgetAudit {
  let pbrBytes = 0;
  for (let i = 0; i < M16_PBR_PLATE_MANIFEST.length; i += 1) {
    const entry = M16_PBR_PLATE_MANIFEST[i];
    if (entry !== undefined) {
      pbrBytes += computePlateSetRuntimeVramBytes(entry, format);
    }
  }

  const netBytes =
    pbrBytes + M16_GLB_AND_SCOOTER_RTT_NET_DELTA_BYTES - M16_RETIRED_PROCEDURAL_SCRATCH_BYTES;
  const netDeltaMb = Number((netBytes / (1024.0 * 1024.0)).toFixed(2));
  const projectedMb = Number((M15_BASELINE_CAREER_VRAM_MB + netDeltaMb).toFixed(2));
  const headroomTarget = Number((M16_CAREER_TARGET_VRAM_CAP_MB - projectedMb).toFixed(2));
  const headroomHard = Number((M16_CAREER_HARD_VRAM_CAP_MB - projectedMb).toFixed(2));

  return {
    withinCareerTargetCap: projectedMb <= M16_CAREER_TARGET_VRAM_CAP_MB,
    withinHardCap: projectedMb <= M16_CAREER_HARD_VRAM_CAP_MB,
    heavyCoeRigCount: HEAVY_COE_RIG_COUNT,
    plateCount: M16_PBR_PLATE_MANIFEST.length,
    totalTextureMaps: M16_PBR_PLATE_MANIFEST.length * 3,
    pbrTexturesVramBytes: pbrBytes,
    netM16VramDeltaMb: netDeltaMb,
    baselineM15CareerVramMb: M15_BASELINE_CAREER_VRAM_MB,
    projectedM16CareerVramMb: projectedMb,
    careerTargetCapMb: M16_CAREER_TARGET_VRAM_CAP_MB,
    hardCapMb: M16_CAREER_HARD_VRAM_CAP_MB,
    headroomToTargetMb: headroomTarget,
    headroomToHardCapMb: headroomHard,
  };
}
