#!/usr/bin/env python3
"""
Milestone 18 (v3.3-dev) — Nano Banana 3 2K PBR Plate Offline Packer with Unified Zone Residency.

Processes the 4 Nano Banana 3 2048x2048 master PNGs into game-ready runtime PBR triplets
(Albedo sRGB + OpenGL +Y Normal RGB + Packed ORM [R=AO, G=Roughness, B=Metallic]):
  1. pbr_tw_fugang_ferry_pier_2k              (FUGANG_FERRY_PIER)
  2. pbr_tw_tra_crossing_asphalt_2k           (TRA_RAIL_CROSSING)
  3. pbr_tw_zhiben_hotspring_basalt_2k        (HOTSPRING_HILLTOWN)
  4. pbr_tw_coastal_coop_awning_atlas_2k      (COASTAL_COOP_LANE + FUGANG_FERRY_PIER atlas)

Runtime layout matches `m18PbrPlateManifest` in
`src/courier/m18/m18DispatchGrammarAndVerifier.ts`:
  - Master resolution: 2048x2048
  - Albedo + OpenGL +Y Normal runtime: 1024x1024
  - Packed ORM runtime: 512x512
  - 3.0 MiB (3,145,808 B) BC7 mipmapped each (12 maps total, 12.0 MiB full manifest)

Usage:
  python3 scripts/pack_m18_pbr_plates.py --in-dir /path/to/nano_banana3_m18_pbr_plates_2k \
      --out-dir public/textures/m18 [--albedo-normal-size 1024] [--orm-size 512]
"""

from __future__ import annotations

import argparse
from dataclasses import dataclass
import hashlib
import json
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image


@dataclass(frozen=True)
class PbrPlateSpec:
    plate_id: str
    zone: str
    zone_bit: int
    is_atlas: bool
    wrap_mode: str  # "both" | "x" | "y" | "none"
    residency_priority: int
    estimated_vram_mb: float
    heal_corner_watermark: bool
    normal_strength: float
    ao_min: float
    ao_max: float
    rough_min: float
    rough_max: float
    metal_min: float
    metal_max: float


PLATE_SPECS: tuple[PbrPlateSpec, ...] = (
    PbrPlateSpec(
        plate_id="pbr_tw_fugang_ferry_pier_2k",
        zone="FUGANG_FERRY_PIER",
        zone_bit=1 << 0,
        is_atlas=False,
        wrap_mode="both",
        residency_priority=6,
        estimated_vram_mb=3.0,
        heal_corner_watermark=False,
        normal_strength=2.8,
        ao_min=0.58,
        ao_max=1.00,
        rough_min=0.46,
        rough_max=0.94,
        metal_min=0.00,
        metal_max=0.08,
    ),
    PbrPlateSpec(
        plate_id="pbr_tw_tra_crossing_asphalt_2k",
        zone="TRA_RAIL_CROSSING",
        zone_bit=1 << 1,
        is_atlas=False,
        wrap_mode="x",
        residency_priority=5,
        estimated_vram_mb=3.0,
        heal_corner_watermark=False,
        normal_strength=2.9,
        ao_min=0.52,
        ao_max=0.98,
        rough_min=0.28,
        rough_max=0.95,
        metal_min=0.00,
        metal_max=0.88,
    ),
    PbrPlateSpec(
        plate_id="pbr_tw_zhiben_hotspring_basalt_2k",
        zone="HOTSPRING_HILLTOWN",
        zone_bit=1 << 2,
        is_atlas=False,
        wrap_mode="y",
        residency_priority=4,
        estimated_vram_mb=3.0,
        heal_corner_watermark=False,
        normal_strength=3.1,
        ao_min=0.50,
        ao_max=0.98,
        rough_min=0.22,
        rough_max=0.88,
        metal_min=0.00,
        metal_max=0.76,
    ),
    PbrPlateSpec(
        plate_id="pbr_tw_coastal_coop_awning_atlas_2k",
        zone="COASTAL_COOP_LANE",
        zone_bit=(1 << 3) | (1 << 0),
        is_atlas=True,
        wrap_mode="none",
        residency_priority=3,
        estimated_vram_mb=3.0,
        heal_corner_watermark=False,
        normal_strength=1.9,
        ao_min=0.64,
        ao_max=0.99,
        rough_min=0.26,
        rough_max=0.92,
        metal_min=0.00,
        metal_max=0.82,
    ),
)


def compute_mipmapped_vram_bytes(size_px: int, bc7_compressed: bool) -> int:
    w = max(1, int(size_px))
    h = max(1, int(size_px))
    total = 0
    while True:
        if bc7_compressed:
            bx = max(1, (w + 3) // 4)
            by = max(1, (h + 3) // 4)
            total += bx * by * 16
        else:
            total += w * h * 4
        if w == 1 and h == 1:
            break
        w = max(1, w >> 1)
        h = max(1, h >> 1)
    return total


def heal_bottom_right_corner_watermark(rgb: np.ndarray) -> np.ndarray:
    h, w, _ = rgb.shape
    patch_h = max(32, int(round(h * 0.058)))
    patch_w = max(32, int(round(w * 0.058)))
    out = rgb.copy()
    src_y0 = max(0, h - 2 * patch_h - (patch_h // 2))
    src_x0 = max(0, w - 2 * patch_w - (patch_w // 2))
    donor = rgb[src_y0 : src_y0 + patch_h, src_x0 : src_x0 + patch_w]
    wy = 0.5 - 0.5 * np.cos(np.pi * np.linspace(0.0, 1.0, patch_h, dtype=np.float32))
    wx = 0.5 - 0.5 * np.cos(np.pi * np.linspace(0.0, 1.0, patch_w, dtype=np.float32))
    mask = (wy[:, None] * wx[None, :])[..., None]
    target = out[h - patch_h : h, w - patch_w : w]
    out[h - patch_h : h, w - patch_w : w] = target * (1.0 - mask) + donor * mask
    return out


def enforce_periodic_edge_seamless(rgb: np.ndarray, wrap_mode: str, border_fraction: float = 0.12) -> np.ndarray:
    if wrap_mode == "none":
        return rgb
    h, w, _ = rgb.shape
    shift_y = h // 2 if wrap_mode in ("both", "y") else 0
    shift_x = w // 2 if wrap_mode in ("both", "x") else 0
    shifted = np.roll(np.roll(rgb, shift_y, axis=0), shift_x, axis=1)

    def center_preserve_1d(length: int) -> np.ndarray:
        band = max(8, int(round(length * border_fraction)))
        u = np.ones((length,), dtype=np.float32)
        ramp = 0.5 - 0.5 * np.cos(np.pi * np.linspace(0.0, 1.0, band, dtype=np.float32))
        u[:band] = ramp
        u[length - band :] = ramp[::-1]
        return u

    wy = center_preserve_1d(h) if wrap_mode in ("both", "y") else np.ones((h,), dtype=np.float32)
    wx = center_preserve_1d(w) if wrap_mode in ("both", "x") else np.ones((w,), dtype=np.float32)
    keep_center = (wy[:, None] * wx[None, :])[..., None]
    return np.clip(rgb * keep_center + shifted * (1.0 - keep_center), 0.0, 1.0)


def extract_height_and_orm(rgb: np.ndarray, spec: PbrPlateSpec) -> tuple[np.ndarray, np.ndarray]:
    h, w, _ = rgb.shape
    luma = 0.2126 * rgb[..., 0] + 0.7152 * rgb[..., 1] + 0.0722 * rgb[..., 2]
    l_min = float(np.percentile(luma, 2.0))
    l_max = float(np.percentile(luma, 98.0))
    norm_luma = np.clip((luma - l_min) / max(l_max - l_min, 1e-4), 0.0, 1.0)
    height = norm_luma.copy()

    ao = spec.ao_min + (spec.ao_max - spec.ao_min) * norm_luma
    metal = np.zeros_like(norm_luma)
    rough = np.full_like(norm_luma, 0.80)

    max_c = np.max(rgb, axis=-1)
    min_c = np.min(rgb, axis=-1)
    sat = (max_c - min_c) / np.maximum(max_c, 1e-4)

    if spec.plate_id == "pbr_tw_fugang_ferry_pier_2k":
        # Salt-crusted marine concrete: bright salt bloom matte; darker damp patches lower roughness;
        # orange-brown rusted mooring stains slightly rougher with tiny metallic fleck.
        damp = np.clip((0.46 - norm_luma) / 0.28, 0.0, 1.0)
        rust = np.clip(((rgb[..., 0] - rgb[..., 2]) - 0.14) / 0.22, 0.0, 1.0) * np.clip((0.72 - norm_luma) / 0.35, 0.0, 1.0)
        rough = (0.74 + 0.18 * norm_luma) * (1.0 - damp) + 0.48 * damp
        rough = rough * (1.0 - rust) + 0.88 * rust
        ao = (0.64 + 0.35 * norm_luma) * (1.0 - np.clip((0.26 - norm_luma) / 0.20, 0.0, 1.0) * 0.25)
        metal = rust * 0.08
    elif spec.plate_id == "pbr_tw_tra_crossing_asphalt_2k":
        # Horizontal rails live around y in [0.38..0.62]; yellow cross-hatch lines outside.
        yy = np.linspace(0.0, 1.0, h, dtype=np.float32)[:, None]
        rail_band = ((yy >= 0.39) & (yy <= 0.435)) | ((yy >= 0.565) & (yy <= 0.61))
        rail_head = rail_band & (norm_luma > 0.44) & (sat < 0.22)
        rubber_band = (yy >= 0.35) & (yy <= 0.65)
        yellow_paint = np.clip(((rgb[..., 0] + rgb[..., 1]) * 0.5 - rgb[..., 2] - 0.16) / 0.22, 0.0, 1.0)
        rough = 0.72 + 0.19 * (1.0 - norm_luma)
        rough = np.where(rubber_band, 0.80 + 0.10 * (1.0 - norm_luma), rough)
        rough = rough * (1.0 - yellow_paint) + 0.58 * yellow_paint
        rough = np.where(rail_head, 0.28 + 0.12 * (1.0 - norm_luma), rough)
        metal = np.where(rail_head, 0.86, 0.0).astype(np.float32)
        ao = 0.56 + 0.40 * norm_luma
        ao = np.where(rail_head, 0.96, ao)
    elif spec.plate_id == "pbr_tw_zhiben_hotspring_basalt_2k":
        # Left drain grate spans x in [0.10..0.25] vertically.
        xx = np.linspace(0.0, 1.0, w, dtype=np.float32)[None, :]
        drain_band = (xx >= 0.105) & (xx <= 0.255)
        grate_bar = drain_band & (norm_luma > 0.24)
        mortar = np.clip((0.52 - norm_luma) / 0.25, 0.0, 1.0)
        sulfur_mineral = np.clip((norm_luma - 0.60) / 0.28, 0.0, 1.0) * np.clip(((rgb[..., 0] + rgb[..., 1]) * 0.5 - rgb[..., 2]) / 0.18, 0.0, 1.0)
        # Wet volcanic basalt faces stay glossy-damp; recessed mortar & sulfur crust stay matte.
        stone_rough = 0.24 + 0.26 * norm_luma
        rough = stone_rough * (1.0 - mortar * 0.5) + 0.82 * (mortar * 0.5)
        rough = rough * (1.0 - sulfur_mineral) + 0.86 * sulfur_mineral
        rough = np.where(grate_bar, 0.30 + 0.16 * (1.0 - norm_luma), rough)
        metal = np.where(grate_bar, 0.72, 0.0).astype(np.float32)
        ao = 0.52 + 0.44 * norm_luma
    else:
        # 2x2 Coastal Co-op Awning & Prop Atlas:
        # TL (y<0.5, x<0.5): red-white striped canvas awning (matte cloth)
        # TR (y<0.5, x>=0.5): mint-green painted rolling metal shutter (semi-gloss metal + matte rust)
        # BL (y>=0.5, x<0.5): galvanized corrugated coastal sheet (bare metal)
        # BR (y>=0.5, x>=0.5): waterproof blue/orange ferry tarp (semi-gloss PVC + brass grommets)
        mid_y, mid_x = h // 2, w // 2
        rust = np.clip(((rgb[..., 0] - rgb[..., 2]) - 0.16) / 0.20, 0.0, 1.0) * np.clip((0.68 - norm_luma) / 0.32, 0.0, 1.0)

        rough = np.empty_like(norm_luma)
        metal = np.zeros_like(norm_luma)

        # TL: canvas awning
        tl_luma = norm_luma[:mid_y, :mid_x]
        rough[:mid_y, :mid_x] = 0.78 + 0.14 * (1.0 - tl_luma)
        metal[:mid_y, :mid_x] = 0.0

        # TR: mint-green rolling shutter
        tr_luma = norm_luma[:mid_y, mid_x:]
        tr_rust = rust[:mid_y, mid_x:]
        rough[:mid_y, mid_x:] = (0.40 + 0.20 * (1.0 - tr_luma)) * (1.0 - tr_rust) + 0.88 * tr_rust
        metal[:mid_y, mid_x:] = 0.56 * (1.0 - tr_rust)

        # BL: galvanized corrugated steel
        bl_luma = norm_luma[mid_y:, :mid_x]
        bl_rust = rust[mid_y:, :mid_x]
        rough[mid_y:, :mid_x] = (0.34 + 0.24 * (1.0 - bl_luma)) * (1.0 - bl_rust) + 0.86 * bl_rust
        metal[mid_y:, :mid_x] = 0.78 * (1.0 - bl_rust)

        # BR: blue/orange ferry freight tarp + brass grommets along border
        br_rgb = rgb[mid_y:, mid_x:]
        br_luma = norm_luma[mid_y:, mid_x:]
        br_sat = sat[mid_y:, mid_x:]
        grommet = np.clip((br_rgb[..., 0] - 0.48) * 3.0, 0.0, 1.0) * np.clip((br_rgb[..., 1] - 0.42) * 3.0, 0.0, 1.0) * np.clip((0.35 - br_rgb[..., 2]) * 4.0, 0.0, 1.0)
        rough[mid_y:, mid_x:] = (0.30 + 0.22 * (1.0 - br_luma) - 0.04 * br_sat) * (1.0 - grommet) + 0.28 * grommet
        metal[mid_y:, mid_x:] = 0.80 * grommet

        ao = 0.68 + 0.30 * norm_luma

    ao = np.clip(ao, spec.ao_min, spec.ao_max)
    rough = np.clip(rough, spec.rough_min, spec.rough_max)
    metal = np.clip(metal, spec.metal_min, spec.metal_max)
    orm = np.stack([ao, rough, metal], axis=-1).astype(np.float32)
    return height.astype(np.float32), orm


def sobel_height_to_opengl_normal(height: np.ndarray, strength: float, wrap_mode: str) -> np.ndarray:
    pad_y = "wrap" if wrap_mode in ("both", "y") else "edge"
    pad_x = "wrap" if wrap_mode in ("both", "x") else "edge"
    padded = np.pad(height, ((1, 1), (0, 0)), mode=pad_y)
    padded = np.pad(padded, ((0, 0), (1, 1)), mode=pad_x)
    h_ul = padded[:-2, :-2]
    h_u = padded[:-2, 1:-1]
    h_ur = padded[:-2, 2:]
    h_l = padded[1:-1, :-2]
    h_r = padded[1:-1, 2:]
    h_dl = padded[2:, :-2]
    h_d = padded[2:, 1:-1]
    h_dr = padded[2:, 2:]

    dh_dx = (h_ur + 2.0 * h_r + h_dr) - (h_ul + 2.0 * h_l + h_dl)
    dh_drow = (h_dl + 2.0 * h_d + h_dr) - (h_ul + 2.0 * h_u + h_ur)
    nx = -strength * dh_dx
    ny = strength * dh_drow
    nz = np.ones_like(height, dtype=np.float32)

    n_vec = np.stack([nx, ny, nz], axis=-1)
    lengths = np.linalg.norm(n_vec, axis=-1, keepdims=True)
    return (n_vec / np.maximum(lengths, 1e-6)).astype(np.float32)


def downsample_float_rgb(arr01: np.ndarray, out_size: int) -> np.ndarray:
    h, w, _ = arr01.shape
    if h == out_size and w == out_size:
        return arr01
    u8 = np.clip(np.round(arr01 * 255.0), 0, 255).astype(np.uint8)
    pil_img = Image.fromarray(u8, mode="RGB")
    resized = pil_img.resize((out_size, out_size), resample=Image.Resampling.LANCZOS)
    return np.asarray(resized, dtype=np.float32) / 255.0


def load_master_plate(in_dir: Path, spec: PbrPlateSpec) -> tuple[np.ndarray, str]:
    for ext in (".png", ".jpg", ".jpeg", ".webp"):
        cand = in_dir / f"{spec.plate_id}{ext}"
        if cand.is_file():
            with Image.open(cand) as im:
                rgb_im = im.convert("RGB")
                if rgb_im.size != (2048, 2048):
                    rgb_im = rgb_im.resize((2048, 2048), resample=Image.Resampling.LANCZOS)
                return np.asarray(rgb_im, dtype=np.float32) / 255.0, str(cand)
    raise FileNotFoundError(
        f"Missing Nano Banana 3 master plate '{spec.plate_id}.png' inside {in_dir}"
    )


def save_rgb_png(arr01: np.ndarray, path: Path) -> tuple[int, str]:
    u8 = np.clip(np.round(arr01 * 255.0), 0, 255).astype(np.uint8)
    im = Image.fromarray(u8, mode="RGB")
    im.save(path, format="PNG", optimize=True, compress_level=6)
    raw = path.read_bytes()
    return len(raw), hashlib.sha256(raw).hexdigest()


def process_all_plates(
    in_dir: Path,
    out_dir: Path,
    albedo_normal_size: int,
    orm_size: int,
) -> dict[str, Any]:
    out_dir.mkdir(parents=True, exist_ok=True)
    bc7_an = compute_mipmapped_vram_bytes(albedo_normal_size, bc7_compressed=True)
    bc7_orm = compute_mipmapped_vram_bytes(orm_size, bc7_compressed=True)
    rg8_an = compute_mipmapped_vram_bytes(albedo_normal_size, bc7_compressed=False)
    rg8_orm = compute_mipmapped_vram_bytes(orm_size, bc7_compressed=False)
    plate_bc7 = 2 * bc7_an + bc7_orm
    plate_rgba = 2 * rg8_an + rg8_orm

    plate_reports: list[dict[str, Any]] = []
    total_disk_bytes = 0
    total_bc7_vram_bytes = 0
    total_rgba_vram_bytes = 0
    total_estimated_vram_mb = 0.0

    for spec in PLATE_SPECS:
        master_rgb, source_path = load_master_plate(in_dir, spec)
        source_sha256 = hashlib.sha256(Path(source_path).read_bytes()).hexdigest()

        if spec.heal_corner_watermark:
            master_rgb = heal_bottom_right_corner_watermark(master_rgb)
        if spec.wrap_mode != "none":
            master_rgb = enforce_periodic_edge_seamless(master_rgb, spec.wrap_mode)

        height_2k, orm_2k = extract_height_and_orm(master_rgb, spec)
        normal_vec_2k = sobel_height_to_opengl_normal(
            height_2k,
            strength=spec.normal_strength,
            wrap_mode=spec.wrap_mode,
        )
        normal_01_2k = normal_vec_2k * 0.5 + 0.5

        albedo_rt = downsample_float_rgb(master_rgb, albedo_normal_size)
        normal_01_rt = downsample_float_rgb(normal_01_2k, albedo_normal_size)
        n_vec_rt = normal_01_rt * 2.0 - 1.0
        n_len = np.linalg.norm(n_vec_rt, axis=-1, keepdims=True)
        n_vec_rt = n_vec_rt / np.maximum(n_len, 1e-6)
        normal_01_rt = n_vec_rt * 0.5 + 0.5

        orm_rt = downsample_float_rgb(orm_2k, orm_size)
        orm_rt[..., 0] = np.clip(orm_rt[..., 0], spec.ao_min, spec.ao_max)
        orm_rt[..., 1] = np.clip(orm_rt[..., 1], spec.rough_min, spec.rough_max)
        orm_rt[..., 2] = np.clip(orm_rt[..., 2], spec.metal_min, spec.metal_max)

        albedo_path = out_dir / f"{spec.plate_id}_albedo.png"
        normal_path = out_dir / f"{spec.plate_id}_normal_gl.png"
        orm_path = out_dir / f"{spec.plate_id}_orm.png"

        alb_bytes, alb_sha = save_rgb_png(albedo_rt, albedo_path)
        nrm_bytes, nrm_sha = save_rgb_png(normal_01_rt, normal_path)
        orm_bytes, orm_sha = save_rgb_png(orm_rt, orm_path)

        plate_disk = alb_bytes + nrm_bytes + orm_bytes
        total_disk_bytes += plate_disk
        total_bc7_vram_bytes += plate_bc7
        total_rgba_vram_bytes += plate_rgba
        total_estimated_vram_mb += spec.estimated_vram_mb

        plate_reports.append(
            {
                "plateId": spec.plate_id,
                "zone": spec.zone,
                "zoneBit": spec.zone_bit,
                "isAtlas": spec.is_atlas,
                "wrapMode": spec.wrap_mode,
                "residencyPriority": spec.residency_priority,
                "estimatedVramMb": spec.estimated_vram_mb,
                "source": Path(source_path).name,
                "sourceSha256": source_sha256,
                "seamlessTileable": spec.wrap_mode != "none",
                "watermarkHealedBottomRight": spec.heal_corner_watermark,
                "masterResolutionPx": 2048,
                "runtimeAlbedoNormalPx": albedo_normal_size,
                "runtimeOrmPx": orm_size,
                "normalSpace": "OPENGL_PLUS_Y",
                "ormStats": {
                    "aoMeasuredMinMax": [round(float(orm_rt[..., 0].min()), 4), round(float(orm_rt[..., 0].max()), 4)],
                    "roughnessMeasuredMinMax": [round(float(orm_rt[..., 1].min()), 4), round(float(orm_rt[..., 1].max()), 4)],
                    "metallicMeasuredMinMax": [round(float(orm_rt[..., 2].min()), 4), round(float(orm_rt[..., 2].max()), 4)],
                },
                "files": {
                    "albedo": {"filename": albedo_path.name, "bytes": alb_bytes, "sha256": alb_sha},
                    "normalGl": {"filename": normal_path.name, "bytes": nrm_bytes, "sha256": nrm_sha},
                    "orm": {"filename": orm_path.name, "bytes": orm_bytes, "sha256": orm_sha},
                },
                "diskTotalBytes": plate_disk,
                "estGpuVramBc7MipmappedBytes": plate_bc7,
                "estGpuVramRgba8MipmappedBytes": plate_rgba,
            }
        )

    manifest = {
        "schemaVersion": "m18.pbr-packed-manifest.v1",
        "masterResolutionPx": 2048,
        "runtimeAlbedoNormalPx": albedo_normal_size,
        "runtimeOrmPx": orm_size,
        "normalSpace": "OPENGL_PLUS_Y",
        "plateCount": len(plate_reports),
        "totalTextureMaps": len(plate_reports) * 3,
        "totalDiskBytes": total_disk_bytes,
        "totalEstGpuVramBc7MipmappedBytes": total_bc7_vram_bytes,
        "totalEstGpuVramBc7MipmappedMiB": round(total_bc7_vram_bytes / (1024.0 * 1024.0), 3),
        "totalEstGpuVramRgba8MipmappedBytes": total_rgba_vram_bytes,
        "totalEstimatedVramMb": round(total_estimated_vram_mb, 2),
        "maxUnifiedResidentPlates": 4,
        "maxM18ResidentPlates": 2,
        "zoneResidencyModes": {
            "FUGANG_FERRY_PIER": [0, 3],
            "TRA_RAIL_CROSSING": [1],
            "HOTSPRING_HILLTOWN": [2],
            "COASTAL_COOP_LANE": [3],
        },
        "plates": plate_reports,
    }
    manifest_path = out_dir / "m18_pbr_packed_manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return manifest


def main() -> int:
    parser = argparse.ArgumentParser(description="Pack M18 Nano Banana 3 2K PBR plates into runtime Albedo/Normal/ORM.")
    parser.add_argument("--in-dir", type=Path, required=True, help="Directory containing 4 master pbr_tw_*.png files.")
    parser.add_argument("--out-dir", type=Path, required=True, help="Output directory for packed runtime PNGs & manifest.")
    parser.add_argument("--albedo-normal-size", type=int, default=1024, help="Albedo/normal runtime resolution (default: 1024).")
    parser.add_argument("--orm-size", type=int, default=512, help="ORM runtime resolution (default: 512).")
    args = parser.parse_args()

    manifest = process_all_plates(
        in_dir=args.in_dir,
        out_dir=args.out_dir,
        albedo_normal_size=args.albedo_normal_size,
        orm_size=args.orm_size,
    )
    print(
        f"[M18 PBR] Packed {manifest['plateCount']} plates ({manifest['totalTextureMaps']} maps "
        f"@ albedo/normal={args.albedo_normal_size}px orm={args.orm_size}px, "
        f"disk={manifest['totalDiskBytes']} B, estBc7Vram={manifest['totalEstGpuVramBc7MipmappedMiB']} MiB)"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
