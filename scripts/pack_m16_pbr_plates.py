#!/usr/bin/env python3
"""
Milestone 16 (v3.1.0) — Nano Banana 3 2K Vernacular Taiwanese PBR Plate Offline Packer.

Processes the 5 Nano Banana 3 2048x2048 master PNGs into game-ready runtime PBR triplets
(Albedo sRGB + OpenGL +Y Normal RGB + Packed ORM [R=AO, G=Roughness, B=Metallic]) using
only Python stdlib + NumPy + Pillow:
  1. pbr_tw_xishizi_qilou_2k          (洗石子 washed-pebble 騎樓 pillar stone)
  2. pbr_tw_toutian_mosaic_tile_2k    (透天厝 二丁掛 & square mosaic ceramic facade tile)
  3. pbr_tw_tai9_weathered_asphalt_2k (台9線 weathered dark charcoal basalt asphalt)
  4. pbr_tw_tiepiwu_corrugated_2k     (coastal slate-green weathered 鐵皮屋 corrugated steel)
  5. pbr_tw_scooter_topbox_atlas_2k   (125cc delivery scooter & parody top-box UV decal atlas)

Key invariants:
  - Gentle bottom-right corner watermark healing is performed ONLY on the 4 seamless tiling
    plates; decals on pbr_tw_scooter_topbox_atlas_2k are NEVER cropped or inpainted.
  - Cosine-windowed half-offset periodic seamless wrap is enforced ONLY on the 4 tiling plates.
  - Sobel height-to-OpenGL-normal (+Y up) and physically calibrated ORM ranges match Carbon's
    exact M16 blueprint specification, followed by unit-vector re-normalized Lanczos downsampling.

Usage:
  python3 scripts/pack_m16_pbr_plates.py --in-dir assets/raw_nb3 --out-dir public/textures/m16 [--size 1024] [--synthesize-fallback-if-missing]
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
    seamless_tileable: bool
    heal_corner_watermark: bool
    normal_strength: float
    invert_height_from_luma: bool
    ao_min: float
    ao_max: float
    rough_min: float
    rough_max: float
    metal_min: float
    metal_max: float
    seed: int


PLATE_SPECS: tuple[PbrPlateSpec, ...] = (
    PbrPlateSpec(
        plate_id="pbr_tw_xishizi_qilou_2k",
        seamless_tileable=True,
        heal_corner_watermark=True,
        normal_strength=2.6,
        invert_height_from_luma=False,
        ao_min=0.65,
        ao_max=1.00,
        rough_min=0.78,
        rough_max=0.94,
        metal_min=0.00,
        metal_max=0.00,
        seed=16101,
    ),
    PbrPlateSpec(
        plate_id="pbr_tw_toutian_mosaic_tile_2k",
        seamless_tileable=True,
        heal_corner_watermark=True,
        normal_strength=2.9,
        invert_height_from_luma=False,
        ao_min=0.55,
        ao_max=0.95,
        rough_min=0.28,
        rough_max=0.88,
        metal_min=0.00,
        metal_max=0.00,
        seed=16102,
    ),
    PbrPlateSpec(
        plate_id="pbr_tw_tai9_weathered_asphalt_2k",
        seamless_tileable=True,
        heal_corner_watermark=True,
        normal_strength=2.4,
        invert_height_from_luma=False,
        ao_min=0.70,
        ao_max=1.00,
        rough_min=0.68,
        rough_max=0.88,
        metal_min=0.00,
        metal_max=0.00,
        seed=16103,
    ),
    PbrPlateSpec(
        plate_id="pbr_tw_tiepiwu_corrugated_2k",
        seamless_tileable=True,
        heal_corner_watermark=True,
        normal_strength=3.2,
        invert_height_from_luma=False,
        ao_min=0.60,
        ao_max=1.00,
        rough_min=0.32,
        rough_max=0.88,
        metal_min=0.00,
        metal_max=0.85,
        seed=16104,
    ),
    PbrPlateSpec(
        plate_id="pbr_tw_scooter_topbox_atlas_2k",
        seamless_tileable=False,
        heal_corner_watermark=False,
        normal_strength=1.25,
        invert_height_from_luma=False,
        ao_min=0.90,
        ao_max=1.00,
        rough_min=0.18,
        rough_max=0.55,
        metal_min=0.05,
        metal_max=0.15,
        seed=16105,
    ),
)


def compute_mipmapped_vram_bytes(size_px: int, bc7_compressed: bool) -> int:
    """Computes exact 1..N mipmap chain GPU byte footprint matching m16PbrPlateManifest.ts."""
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


def synthesize_fallback_master_2k(spec: PbrPlateSpec, master_size: int = 2048) -> np.ndarray:
    """
    Deterministic procedural 2K RGB float32 [0..1] fallback generator when --synthesize-fallback-if-missing
    is requested before Nano Banana 3 raw plates are mounted.
    """
    rng = np.random.Generator(np.random.PCG64(spec.seed))
    n = master_size
    yy, xx = np.meshgrid(
        np.linspace(0.0, 1.0, n, endpoint=False, dtype=np.float32),
        np.linspace(0.0, 1.0, n, endpoint=False, dtype=np.float32),
        indexing="ij",
    )

    # Periodic band-limited multi-frequency noise helper
    def periodic_noise(cycles: int) -> np.ndarray:
        grid = rng.uniform(0.0, 1.0, size=(cycles, cycles)).astype(np.float32)
        img = Image.fromarray(np.clip(grid * 255.0, 0, 255).astype(np.uint8), mode="L")
        up = img.resize((n, n), resample=Image.Resampling.BICUBIC)
        return np.asarray(up, dtype=np.float32) / 255.0

    n_low = periodic_noise(16)
    n_mid = periodic_noise(64)
    n_high = periodic_noise(256)

    rgb = np.zeros((n, n, 3), dtype=np.float32)

    if spec.plate_id == "pbr_tw_xishizi_qilou_2k":
        pebble = 0.55 * n_high + 0.30 * n_mid + 0.15 * n_low
        base = 0.44 + 0.28 * pebble
        rgb[..., 0] = base + 0.03 * n_mid
        rgb[..., 1] = base + 0.02 * n_mid
        rgb[..., 2] = base - 0.01 * n_low
    elif spec.plate_id == "pbr_tw_toutian_mosaic_tile_2k":
        # Rectangular 二丁掛 brick-bond grid with recessed dark cement mortar
        rows_f = yy * 32.0
        row_idx = np.floor(rows_f)
        cols_f = (xx + 0.5 * (row_idx % 2.0) / 12.0) * 12.0
        fy = np.abs((rows_f % 1.0) - 0.5) * 2.0
        fx = np.abs((cols_f % 1.0) - 0.5) * 2.0
        grout = np.maximum(
            np.clip((fx - 0.88) / 0.12, 0.0, 1.0),
            np.clip((fy - 0.82) / 0.18, 0.0, 1.0),
        )
        teal_mask = ((row_idx.astype(np.int32) + np.floor(cols_f).astype(np.int32)) % 5 == 0).astype(np.float32)
        tile_r = 0.78 - 0.24 * teal_mask + 0.05 * n_mid
        tile_g = 0.75 - 0.10 * teal_mask + 0.05 * n_mid
        tile_b = 0.66 - 0.06 * teal_mask + 0.04 * n_mid
        grout_val = 0.30 + 0.06 * n_high
        rgb[..., 0] = tile_r * (1.0 - grout) + grout_val * grout
        rgb[..., 1] = tile_g * (1.0 - grout) + grout_val * grout
        rgb[..., 2] = tile_b * (1.0 - grout) + grout_val * grout
    elif spec.plate_id == "pbr_tw_tai9_weathered_asphalt_2k":
        grit = 0.20 + 0.16 * n_high + 0.08 * n_mid - 0.05 * n_low
        rgb[..., 0] = grit
        rgb[..., 1] = grit * 1.01
        rgb[..., 2] = grit * 1.04
    elif spec.plate_id == "pbr_tw_tiepiwu_corrugated_2k":
        # Vertical trapezoidal ribs + slate-green paint + bare zinc scratches + seam rust
        rib_wave = np.clip(0.5 + 0.65 * np.sin(2.0 * np.pi * xx * 14.0), 0.0, 1.0)
        seam_y = np.exp(-(((yy - 0.5) / 0.015) ** 2))
        rust = np.clip((n_mid - 0.52) * 3.0, 0.0, 1.0) * seam_y
        zinc = np.clip((n_high - 0.86) * 6.5, 0.0, 1.0) * (1.0 - rust)
        shade = 0.76 + 0.24 * rib_wave
        rgb[..., 0] = (0.30 * shade) * (1.0 - rust) + 0.54 * rust
        rgb[..., 1] = (0.43 * shade) * (1.0 - rust) + 0.27 * rust
        rgb[..., 2] = (0.40 * shade) * (1.0 - rust) + 0.14 * rust
        rgb = rgb * (1.0 - zinc[..., None]) + (0.74 * shade)[..., None] * zinc[..., None]
    else:
        # Non-tiling scooter & parody top-box UV atlas quadrants matching build_m16_glbs.py UVs
        rgb[:] = 0.48
        # Bottom-left UV (top-left/bottom-left image regions): dark-teal scooter fairing
        rgb[int(n * 0.50) :, : int(n * 0.50)] = np.array([0.07, 0.36, 0.39], dtype=np.float32)
        rgb[: int(n * 0.50), : int(n * 0.50)] = np.array([0.08, 0.38, 0.41], dtype=np.float32)
        # Safety yellow top-box fascia quadrant
        rgb[int(n * 0.50) :, int(n * 0.50) :] = np.array([0.91, 0.72, 0.12], dtype=np.float32)
        # Red-and-white diagonal retroreflective warning chevron band
        diag = (((xx * 36.0 + yy * 36.0) % 2.0) < 1.0).astype(np.float32)
        r0, r1 = int(n * 0.24), int(n * 0.46)
        c0, c1 = int(n * 0.04), int(n * 0.46)
        chev = diag[r0:r1, c0:c1, None]
        rgb[r0:r1, c0:c1] = chev * np.array([0.95, 0.96, 0.96]) + (1.0 - chev) * np.array([0.84, 0.11, 0.09])
        # Taiwanese white license plate backing region
        pr0, pr1 = int(n * 0.22), int(n * 0.46)
        pc0, pc1 = int(n * 0.54), int(n * 0.94)
        rgb[pr0:pr1, pc0:pc1] = np.array([0.93, 0.94, 0.94], dtype=np.float32)

    return np.clip(rgb, 0.0, 1.0)


def heal_bottom_right_corner_watermark(rgb: np.ndarray) -> np.ndarray:
    """
    Gentle cosine-feathered neighbor patch healing over the bottom-right ~5.5% corner
    to remove small generator sparkle watermarks ONLY on seamless tiling plates.
    """
    h, w, _ = rgb.shape
    patch_h = max(32, int(round(h * 0.058)))
    patch_w = max(32, int(round(w * 0.058)))

    out = rgb.copy()
    # Sample a clean interior donor patch shifted diagonally up-left with matching grain phase
    src_y0 = max(0, h - 2 * patch_h - (patch_h // 2))
    src_x0 = max(0, w - 2 * patch_w - (patch_w // 2))
    donor = rgb[src_y0 : src_y0 + patch_h, src_x0 : src_x0 + patch_w]

    # Raised-cosine feather weights: 0.0 along top & left seams of the corner box, 1.0 toward bottom-right corner
    wy = 0.5 - 0.5 * np.cos(np.pi * np.linspace(0.0, 1.0, patch_h, dtype=np.float32))
    wx = 0.5 - 0.5 * np.cos(np.pi * np.linspace(0.0, 1.0, patch_w, dtype=np.float32))
    mask = (wy[:, None] * wx[None, :])[..., None]

    target = out[h - patch_h : h, w - patch_w : w]
    out[h - patch_h : h, w - patch_w : w] = target * (1.0 - mask) + donor * mask
    return out


def enforce_periodic_edge_seamless(rgb: np.ndarray, border_fraction: float = 0.14) -> np.ndarray:
    """
    Enforces C1-smooth toroidal wrap across X and Y edges by blending border bands with a
    half-period shifted (H//2, W//2) copy using a raised-cosine center-preserving window.
    Interior pixels remain untouched while opposing edges match identically.
    """
    h, w, _ = rgb.shape
    shifted = np.roll(np.roll(rgb, h // 2, axis=0), w // 2, axis=1)

    def center_preserve_1d(length: int) -> np.ndarray:
        band = max(8, int(round(length * border_fraction)))
        u = np.ones((length,), dtype=np.float32)
        ramp = 0.5 - 0.5 * np.cos(np.pi * np.linspace(0.0, 1.0, band, dtype=np.float32))
        u[:band] = ramp
        u[length - band :] = ramp[::-1]
        return u

    wy = center_preserve_1d(h)
    wx = center_preserve_1d(w)
    keep_center = (wy[:, None] * wx[None, :])[..., None]
    return np.clip(rgb * keep_center + shifted * (1.0 - keep_center), 0.0, 1.0)


def extract_height_and_orm(rgb: np.ndarray, spec: PbrPlateSpec) -> tuple[np.ndarray, np.ndarray]:
    """
    Computes perceptual micro-height [0..1] and physically calibrated packed ORM float32 [0..1]
    (R = Ambient Occlusion, G = Roughness, B = Metallic) tailored to each Taiwanese material.
    """
    luma = 0.2126 * rgb[..., 0] + 0.7152 * rgb[..., 1] + 0.0722 * rgb[..., 2]
    l_min = float(np.percentile(luma, 2.0))
    l_max = float(np.percentile(luma, 98.0))
    norm_luma = np.clip((luma - l_min) / max(l_max - l_min, 1e-4), 0.0, 1.0)
    height = 1.0 - norm_luma if spec.invert_height_from_luma else norm_luma

    ao = spec.ao_min + (spec.ao_max - spec.ao_min) * norm_luma
    rough = np.empty_like(norm_luma)
    metal = np.zeros_like(norm_luma)

    if spec.plate_id == "pbr_tw_toutian_mosaic_tile_2k":
        # Dark recessed cement grout -> high roughness (0.88) & lower AO (0.55); glazed ceramic tile -> 0.28..0.42
        grout_mask = np.clip((0.38 - norm_luma) / 0.28, 0.0, 1.0)
        tile_rough = 0.28 + 0.14 * (1.0 - norm_luma)
        rough = tile_rough * (1.0 - grout_mask) + 0.88 * grout_mask
        ao = (0.82 + 0.13 * norm_luma) * (1.0 - grout_mask) + 0.55 * grout_mask
    elif spec.plate_id == "pbr_tw_tiepiwu_corrugated_2k":
        # Detect orange-brown rust (high R - B chroma) vs bright low-chroma exposed galvanized zinc
        warm_rust = np.clip(((rgb[..., 0] - rgb[..., 2]) - 0.14) / 0.26, 0.0, 1.0)
        max_c = np.max(rgb, axis=-1)
        min_c = np.min(rgb, axis=-1)
        chroma = max_c - min_c
        bare_zinc = np.clip((norm_luma - 0.72) / 0.24, 0.0, 1.0) * np.clip((0.12 - chroma) / 0.10, 0.0, 1.0)
        bare_zinc *= 1.0 - warm_rust

        painted_rough = 0.55 + 0.20 * (1.0 - norm_luma)
        rough = painted_rough * (1.0 - warm_rust) + 0.88 * warm_rust
        rough = rough * (1.0 - bare_zinc) + 0.32 * bare_zinc
        metal = 0.85 * bare_zinc
    elif spec.plate_id == "pbr_tw_scooter_topbox_atlas_2k":
        # Retroreflective bright white/red tape = 0.18, saturated fairing panels = 0.22, neutral matte background = 0.55
        max_c = np.max(rgb, axis=-1)
        min_c = np.min(rgb, axis=-1)
        sat = (max_c - min_c) / np.maximum(max_c, 1e-4)
        bright_tape = np.clip((luma - 0.82) / 0.14, 0.0, 1.0)
        gloss_panel = np.clip((sat - 0.22) / 0.30, 0.0, 1.0)
        rough = 0.55 * (1.0 - gloss_panel) + 0.22 * gloss_panel
        rough = rough * (1.0 - bright_tape) + 0.18 * bright_tape
        metal = spec.metal_min + (spec.metal_max - spec.metal_min) * gloss_panel
    else:
        # 洗石子 & 台9線 asphalt: crevices slightly rougher than polished aggregate tops
        rough = spec.rough_max - (spec.rough_max - spec.rough_min) * norm_luma
        metal.fill(spec.metal_min)

    ao = np.clip(ao, spec.ao_min, spec.ao_max)
    rough = np.clip(rough, spec.rough_min, spec.rough_max)
    metal = np.clip(metal, spec.metal_min, spec.metal_max)

    orm = np.stack([ao, rough, metal], axis=-1).astype(np.float32)
    return height.astype(np.float32), orm


def sobel_height_to_opengl_normal(
    height: np.ndarray,
    strength: float,
    periodic: bool,
) -> np.ndarray:
    """
    Converts height [0..1] to OpenGL tangent-space unit normal vectors in [-1..1]^3
    (+X right, +Y up in UV space, +Z out of surface).
    """
    if periodic:
        h_ul = np.roll(np.roll(height, 1, axis=0), 1, axis=1)
        h_u = np.roll(height, 1, axis=0)
        h_ur = np.roll(np.roll(height, 1, axis=0), -1, axis=1)
        h_l = np.roll(height, 1, axis=1)
        h_r = np.roll(height, -1, axis=1)
        h_dl = np.roll(np.roll(height, -1, axis=0), 1, axis=1)
        h_d = np.roll(height, -1, axis=0)
        h_dr = np.roll(np.roll(height, -1, axis=0), -1, axis=1)
    else:
        pad = np.pad(height, 1, mode="edge")
        h_ul = pad[:-2, :-2]
        h_u = pad[:-2, 1:-1]
        h_ur = pad[:-2, 2:]
        h_l = pad[1:-1, :-2]
        h_r = pad[1:-1, 2:]
        h_dl = pad[2:, :-2]
        h_d = pad[2:, 1:-1]
        h_dr = pad[2:, 2:]

    # dH/dX (rightward) and dH/dRow (downward in image space)
    dh_dx = (h_ur + 2.0 * h_r + h_dr) - (h_ul + 2.0 * h_l + h_dl)
    dh_drow = (h_dl + 2.0 * h_d + h_dr) - (h_ul + 2.0 * h_u + h_ur)

    # OpenGL +Y points UP (-row), so ny = -(-dh_drow) = +strength * dh_drow
    nx = -strength * dh_dx
    ny = strength * dh_drow
    nz = np.ones_like(height, dtype=np.float32)

    n_vec = np.stack([nx, ny, nz], axis=-1)
    lengths = np.linalg.norm(n_vec, axis=-1, keepdims=True)
    return (n_vec / np.maximum(lengths, 1e-6)).astype(np.float32)


def downsample_float_rgb(arr01: np.ndarray, out_size: int) -> np.ndarray:
    """High-quality Lanczos resize for [0..1] 3-channel maps."""
    h, w, _ = arr01.shape
    if h == out_size and w == out_size:
        return arr01
    u8 = np.clip(np.round(arr01 * 255.0), 0, 255).astype(np.uint8)
    pil_img = Image.fromarray(u8, mode="RGB")
    resized = pil_img.resize((out_size, out_size), resample=Image.Resampling.LANCZOS)
    return np.asarray(resized, dtype=np.float32) / 255.0


def load_or_synthesize_master_plate(
    in_dir: Path,
    spec: PbrPlateSpec,
    allow_fallback: bool,
) -> tuple[np.ndarray, str]:
    for ext in (".png", ".jpg", ".jpeg", ".webp"):
        cand = in_dir / f"{spec.plate_id}{ext}"
        if cand.is_file():
            with Image.open(cand) as im:
                rgb_im = im.convert("RGB")
                if rgb_im.size != (2048, 2048):
                    rgb_im = rgb_im.resize((2048, 2048), resample=Image.Resampling.LANCZOS)
                return np.asarray(rgb_im, dtype=np.float32) / 255.0, str(cand)

    if allow_fallback:
        return synthesize_fallback_master_2k(spec, 2048), "procedural_fallback_2k"

    raise FileNotFoundError(
        f"Missing Nano Banana 3 master plate '{spec.plate_id}.png' inside {in_dir} "
        "(pass --synthesize-fallback-if-missing for offline CI smoke runs)."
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
    runtime_size: int,
    allow_fallback: bool,
) -> dict[str, Any]:
    out_dir.mkdir(parents=True, exist_ok=True)
    single_bc7_bytes = compute_mipmapped_vram_bytes(runtime_size, bc7_compressed=True)
    single_rgba_bytes = compute_mipmapped_vram_bytes(runtime_size, bc7_compressed=False)

    plate_reports: list[dict[str, Any]] = []
    total_disk_bytes = 0
    total_bc7_vram_bytes = 0
    total_rgba_vram_bytes = 0

    for spec in PLATE_SPECS:
        master_rgb, source_desc = load_or_synthesize_master_plate(in_dir, spec, allow_fallback)

        # 1. Corner watermark healing strictly ONLY on the 4 seamless tiling plates
        if spec.heal_corner_watermark:
            master_rgb = heal_bottom_right_corner_watermark(master_rgb)

        # 2. Cosine-windowed periodic edge wrap strictly ONLY on the 4 seamless tiling plates
        if spec.seamless_tileable:
            master_rgb = enforce_periodic_edge_seamless(master_rgb)

        # 3. Extract micro-relief height & physically calibrated ORM at 2K master resolution
        height_2k, orm_2k = extract_height_and_orm(master_rgb, spec)
        normal_vec_2k = sobel_height_to_opengl_normal(
            height_2k,
            strength=spec.normal_strength,
            periodic=spec.seamless_tileable,
        )
        normal_01_2k = normal_vec_2k * 0.5 + 0.5

        # 4. Downsample to runtime size (default 1024x1024) & re-normalize unit normal vectors
        albedo_rt = downsample_float_rgb(master_rgb, runtime_size)
        orm_rt = downsample_float_rgb(orm_2k, runtime_size)
        orm_rt[..., 0] = np.clip(orm_rt[..., 0], spec.ao_min, spec.ao_max)
        orm_rt[..., 1] = np.clip(orm_rt[..., 1], spec.rough_min, spec.rough_max)
        orm_rt[..., 2] = np.clip(orm_rt[..., 2], spec.metal_min, spec.metal_max)

        normal_01_rt = downsample_float_rgb(normal_01_2k, runtime_size)
        n_vec_rt = normal_01_rt * 2.0 - 1.0
        n_len = np.linalg.norm(n_vec_rt, axis=-1, keepdims=True)
        n_vec_rt = n_vec_rt / np.maximum(n_len, 1e-6)
        normal_01_rt = n_vec_rt * 0.5 + 0.5

        albedo_path = out_dir / f"{spec.plate_id}_albedo.png"
        normal_path = out_dir / f"{spec.plate_id}_normal_gl.png"
        orm_path = out_dir / f"{spec.plate_id}_orm.png"

        alb_bytes, alb_sha = save_rgb_png(albedo_rt, albedo_path)
        nrm_bytes, nrm_sha = save_rgb_png(normal_01_rt, normal_path)
        orm_bytes, orm_sha = save_rgb_png(orm_rt, orm_path)

        plate_disk = alb_bytes + nrm_bytes + orm_bytes
        plate_bc7 = 3 * single_bc7_bytes
        plate_rgba = 3 * single_rgba_bytes

        total_disk_bytes += plate_disk
        total_bc7_vram_bytes += plate_bc7
        total_rgba_vram_bytes += plate_rgba

        plate_reports.append(
            {
                "plateId": spec.plate_id,
                "source": source_desc,
                "seamlessTileable": spec.seamless_tileable,
                "watermarkHealedBottomRight": spec.heal_corner_watermark,
                "runtimeResolutionPx": runtime_size,
                "normalSpace": "OPENGL_PLUS_Y",
                "ormStats": {
                    "aoMeasuredMinMax": [round(float(orm_rt[..., 0].min()), 4), round(float(orm_rt[..., 0].max()), 4)],
                    "roughnessMeasuredMinMax": [
                        round(float(orm_rt[..., 1].min()), 4),
                        round(float(orm_rt[..., 1].max()), 4),
                    ],
                    "metallicMeasuredMinMax": [
                        round(float(orm_rt[..., 2].min()), 4),
                        round(float(orm_rt[..., 2].max()), 4),
                    ],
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
        "schemaVersion": "m16.pbr-packed-manifest.v1",
        "runtimeResolutionPx": runtime_size,
        "plateCount": len(plate_reports),
        "totalTextureMaps": len(plate_reports) * 3,
        "totalDiskBytes": total_disk_bytes,
        "totalEstGpuVramBc7MipmappedBytes": total_bc7_vram_bytes,
        "totalEstGpuVramBc7MipmappedMiB": round(total_bc7_vram_bytes / (1024.0 * 1024.0), 3),
        "totalEstGpuVramRgba8MipmappedBytes": total_rgba_vram_bytes,
        "plates": plate_reports,
    }
    manifest_path = out_dir / "m16_pbr_packed_manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return manifest


def main() -> int:
    parser = argparse.ArgumentParser(description="Pack M16 Nano Banana 3 2K PBR plates into runtime Albedo/Normal/ORM.")
    parser.add_argument("--in-dir", type=Path, required=True, help="Directory containing 2048x2048 master pbr_tw_*.png files.")
    parser.add_argument("--out-dir", type=Path, required=True, help="Output directory for packed runtime PNGs & manifest.")
    parser.add_argument("--size", type=int, default=1024, help="Runtime output resolution in pixels (default: 1024).")
    parser.add_argument(
        "--synthesize-fallback-if-missing",
        action="store_true",
        help="Synthesize deterministic 2K procedural master plates if raw Nano Banana 3 PNGs are absent.",
    )
    args = parser.parse_args()

    if args.size < 64 or args.size > 4096:
        raise ValueError("--size must be between 64 and 4096")

    manifest = process_all_plates(
        in_dir=args.in_dir,
        out_dir=args.out_dir,
        runtime_size=args.size,
        allow_fallback=bool(args.synthesize_fallback_if_missing),
    )
    print(
        f"[M16 PBR] Packed {manifest['plateCount']} plates ({manifest['totalTextureMaps']} maps @ {args.size}px, "
        f"disk={manifest['totalDiskBytes']} B, estBc7Vram={manifest['totalEstGpuVramBc7MipmappedMiB']} MiB)"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
