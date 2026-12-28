#!/usr/bin/env python3
"""
Milestone 17 (v3.2-dev) — Nano Banana 3 2K PBR Plate Offline Packer with Zone Residency.

Processes the 6 Nano Banana 3 2048x2048 master PNGs into game-ready runtime PBR triplets
(Albedo sRGB + OpenGL +Y Normal RGB + Packed ORM [R=AO, G=Roughness, B=Metallic]):
  1. pbr_tw_chenggong_harbor_quay_2k              (HARBOR_AUCTION)
  2. pbr_tw_nightmarket_wet_terrazzo_2k           (NIGHT_MARKET)
  3. pbr_tw_temple_hongzhuan_granite_2k           (TEMPLE_PRECINCT)
  4. pbr_tw_huadong_farm_gravel_shoulder_2k       (HUADONG_VALLEY)
  5. pbr_tw_harbor_styrofoam_icebox_atlas_2k      (HARBOR_AUCTION atlas)
  6. pbr_tw_nightmarket_signage_awning_atlas_2k   (NIGHT_MARKET atlas)

Runtime layout matches `m17PbrPlateManifest` in
`src/courier/m17/m17DispatchGrammarAndVerifier.ts`:
  - Master resolution: 2048x2048
  - Albedo + OpenGL +Y Normal runtime: 1024x1024
  - Packed ORM runtime: 512x512
  - 4 seamless tileable surface plates + 2 non-tiling UV atlas plates

Zone residency keeps only the active zone's plates resident at runtime, so the
projected Career VRAM (M16 356.7 MB baseline + <= 2 zone-resident plates ~= 6.1 MB)
stays below the 365.0 MB target cap.

Usage:
  python3 scripts/pack_m17_pbr_plates.py --in-dir /path/to/nano_banana3_m17_pbr_plates_2k \
      --out-dir public/textures/m17 [--albedo-normal-size 1024] [--orm-size 512]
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
    residency_priority: int
    estimated_vram_mb: float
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
        plate_id="pbr_tw_chenggong_harbor_quay_2k",
        zone="HARBOR_AUCTION",
        zone_bit=1 << 0,
        is_atlas=False,
        residency_priority=6,
        estimated_vram_mb=3.1,
        seamless_tileable=True,
        heal_corner_watermark=True,
        normal_strength=2.8,
        invert_height_from_luma=False,
        ao_min=0.62,
        ao_max=1.00,
        rough_min=0.66,
        rough_max=0.92,
        metal_min=0.00,
        metal_max=0.00,
        seed=17101,
    ),
    PbrPlateSpec(
        plate_id="pbr_tw_nightmarket_wet_terrazzo_2k",
        zone="NIGHT_MARKET",
        zone_bit=1 << 1,
        is_atlas=False,
        residency_priority=5,
        estimated_vram_mb=3.1,
        seamless_tileable=True,
        heal_corner_watermark=True,
        normal_strength=2.5,
        invert_height_from_luma=False,
        ao_min=0.60,
        ao_max=0.98,
        rough_min=0.18,
        rough_max=0.84,
        metal_min=0.00,
        metal_max=0.00,
        seed=17102,
    ),
    PbrPlateSpec(
        plate_id="pbr_tw_temple_hongzhuan_granite_2k",
        zone="TEMPLE_PRECINCT",
        zone_bit=1 << 2,
        is_atlas=False,
        residency_priority=4,
        estimated_vram_mb=3.0,
        seamless_tileable=True,
        heal_corner_watermark=True,
        normal_strength=3.0,
        invert_height_from_luma=False,
        ao_min=0.56,
        ao_max=0.97,
        rough_min=0.44,
        rough_max=0.92,
        metal_min=0.00,
        metal_max=0.00,
        seed=17103,
    ),
    PbrPlateSpec(
        plate_id="pbr_tw_huadong_farm_gravel_shoulder_2k",
        zone="HUADONG_VALLEY",
        zone_bit=1 << 3,
        is_atlas=False,
        residency_priority=3,
        estimated_vram_mb=3.0,
        seamless_tileable=True,
        heal_corner_watermark=True,
        normal_strength=3.2,
        invert_height_from_luma=False,
        ao_min=0.55,
        ao_max=0.96,
        rough_min=0.70,
        rough_max=0.95,
        metal_min=0.00,
        metal_max=0.00,
        seed=17104,
    ),
    PbrPlateSpec(
        plate_id="pbr_tw_harbor_styrofoam_icebox_atlas_2k",
        zone="HARBOR_AUCTION",
        zone_bit=1 << 0,
        is_atlas=True,
        residency_priority=2,
        estimated_vram_mb=2.9,
        seamless_tileable=False,
        heal_corner_watermark=False,
        normal_strength=1.35,
        invert_height_from_luma=False,
        ao_min=0.78,
        ao_max=0.99,
        rough_min=0.30,
        rough_max=0.82,
        metal_min=0.00,
        metal_max=0.08,
        seed=17105,
    ),
    PbrPlateSpec(
        plate_id="pbr_tw_nightmarket_signage_awning_atlas_2k",
        zone="NIGHT_MARKET",
        zone_bit=1 << 1,
        is_atlas=True,
        residency_priority=1,
        estimated_vram_mb=2.9,
        seamless_tileable=False,
        heal_corner_watermark=False,
        normal_strength=1.25,
        invert_height_from_luma=False,
        ao_min=0.76,
        ao_max=0.99,
        rough_min=0.28,
        rough_max=0.80,
        metal_min=0.00,
        metal_max=0.06,
        seed=17106,
    ),
)


def compute_mipmapped_vram_bytes(size_px: int, bc7_compressed: bool) -> int:
    """Exact 1..N mipmap chain GPU byte footprint, matching m16PbrPlateManifest.ts."""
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
    """Gentle raised-cosine corner heal, applied ONLY on seamless tiling plates."""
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


def enforce_periodic_edge_seamless(rgb: np.ndarray, border_fraction: float = 0.14) -> np.ndarray:
    """C1-smooth toroidal edge wrap blending, applied ONLY on the 4 seamless plates."""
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
    """Perceptual micro-height + physically calibrated packed ORM [R=AO, G=Roughness, B=Metallic]."""
    luma = 0.2126 * rgb[..., 0] + 0.7152 * rgb[..., 1] + 0.0722 * rgb[..., 2]
    l_min = float(np.percentile(luma, 2.0))
    l_max = float(np.percentile(luma, 98.0))
    norm_luma = np.clip((luma - l_min) / max(l_max - l_min, 1e-4), 0.0, 1.0)
    height = 1.0 - norm_luma if spec.invert_height_from_luma else norm_luma

    ao = spec.ao_min + (spec.ao_max - spec.ao_min) * norm_luma
    metal = np.zeros_like(norm_luma)

    max_c = np.max(rgb, axis=-1)
    min_c = np.min(rgb, axis=-1)
    sat = (max_c - min_c) / np.maximum(max_c, 1e-4)
    warm_red = np.clip(((rgb[..., 0] - rgb[..., 2]) - 0.10) / 0.24, 0.0, 1.0)

    if spec.plate_id == "pbr_tw_nightmarket_wet_terrazzo_2k":
        # Scuffed terrazzo tile faces hold rain sheen (low roughness), recessed grout/brick borders hold water/dirt.
        grout_mask = np.clip((0.34 - norm_luma) / 0.24, 0.0, 1.0)
        tile_rough = 0.18 + 0.20 * (1.0 - norm_luma)
        rough = tile_rough * (1.0 - grout_mask) + 0.84 * grout_mask
        ao = (0.78 + 0.19 * norm_luma) * (1.0 - grout_mask) + 0.60 * grout_mask
    elif spec.plate_id == "pbr_tw_temple_hongzhuan_granite_2k":
        # Warm Minnan red brick is matte; pale cool granite slabs take a chiseled semi-honed sheen; dark mortar roughest.
        mortar = np.clip((0.26 - norm_luma) / 0.22, 0.0, 1.0)
        brick_rough = 0.72 + 0.16 * (1.0 - norm_luma)
        granite_rough = 0.46 + 0.14 * (1.0 - norm_luma)
        rough = brick_rough * warm_red + granite_rough * (1.0 - warm_red)
        rough = rough * (1.0 - mortar) + 0.92 * mortar
        ao = (0.62 + 0.34 * norm_luma) * (1.0 - mortar) + 0.56 * mortar
    elif spec.plate_id == "pbr_tw_huadong_farm_gravel_shoulder_2k":
        # Dry river gravel top crests slightly lower roughness; damp sandy loam pockets stay matte.
        rough = spec.rough_max - (spec.rough_max - spec.rough_min) * norm_luma
        ao = spec.ao_min + (spec.ao_max - spec.ao_min) * norm_luma
    elif spec.plate_id == "pbr_tw_harbor_styrofoam_icebox_atlas_2k":
        # Saturated tape / blue-red stencil / woven sack print reads cleaner than matte white EPS foam.
        foam = np.clip((0.32 - sat) / 0.22, 0.0, 1.0)
        rough = 0.34 + 0.48 * foam
        rough = rough * (1.0 - np.clip((norm_luma - 0.86) / 0.12, 0.0, 1.0) * 0.24)
        metal = spec.metal_min + (spec.metal_max - spec.metal_min) * np.clip((sat - 0.55) / 0.35, 0.0, 1.0) * 0.35
        ao = 0.78 + 0.21 * norm_luma
    elif spec.plate_id == "pbr_tw_nightmarket_signage_awning_atlas_2k":
        # Striped PVC tarp and painted metal boards are semi-gloss; dark padding reads matte.
        bright = np.clip((norm_luma - 0.20) / 0.55, 0.0, 1.0)
        rough = 0.80 - 0.48 * bright - 0.08 * np.clip(sat, 0.0, 1.0)
        metal = spec.metal_min + (spec.metal_max - spec.metal_min) * np.clip((sat - 0.60) / 0.30, 0.0, 1.0) * 0.4
        ao = 0.76 + 0.23 * norm_luma
    else:
        # Harbor quay marine concrete: broom-brushed aggregate, bright salt bloom matte, damp cracks/darker salt stains smooth.
        damp = np.clip((0.44 - norm_luma) / 0.30, 0.0, 1.0)
        rough = (0.72 + 0.20 * (1.0 - norm_luma)) * (1.0 - damp) + 0.66 * damp
        ao = spec.ao_min + (spec.ao_max - spec.ao_min) * norm_luma

    ao = np.clip(ao, spec.ao_min, spec.ao_max)
    rough = np.clip(rough, spec.rough_min, spec.rough_max)
    metal = np.clip(metal, spec.metal_min, spec.metal_max)

    orm = np.stack([ao, rough, metal], axis=-1).astype(np.float32)
    return height.astype(np.float32), orm


def sobel_height_to_opengl_normal(height: np.ndarray, strength: float, periodic: bool) -> np.ndarray:
    """Height -> OpenGL +Y tangent-space unit normals in [-1..1]^3."""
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
        f"Missing Nano Banana 3 master plate '{spec.plate_id}.png' inside {in_dir} "
        "(M17 requires the 6 real NB3 2K plates; no procedural fallback is allowed)."
    )


def _fix_ice_sack_upright_side_panel(albedo_path: Path) -> None:
    """Re-orient the blue striped 碎冰/冷凍 20kg side panel upright for horizontal runtime side faces."""
    if albedo_path.name != "pbr_tw_harbor_styrofoam_icebox_atlas_2k_albedo.png":
        return
    from PIL import Image, ImageDraw, ImageFont
    im = Image.open(albedo_path).convert("RGB")
    x0, y0, x1, y1 = (482, 728, 953, 953)
    panel_w, panel_h = x1 - x0, y1 - y0
    panel = Image.new("RGB", (panel_w, panel_h), (222, 234, 243))
    pd = ImageDraw.Draw(panel)
    # Woven blue / white insulated sack stripes
    for yy in range(0, panel_h, 30):
        pd.rectangle([0, yy, panel_w, yy + 15], fill=(93, 145, 198))
        pd.rectangle([0, yy + 15, panel_w, yy + 17], fill=(185, 212, 234))
    for xx in range(0, panel_w, 38):
        pd.rectangle([xx, 0, xx + 2, panel_h], fill=(238, 246, 251))
        pd.rectangle([xx + 19, 0, xx + 21, panel_h], fill=(122, 168, 211))
    # Stitched top / bottom hem
    for xx in range(6, panel_w - 6, 14):
        pd.line([xx, 5, xx + 7, 5], fill=(37, 82, 128), width=2)
        pd.line([xx, panel_h - 6, xx + 7, panel_h - 6], fill=(37, 82, 128), width=2)
    # Draw horizontal text on a separate strip, then pre-condense it so the ~1.75x face aspect
    # stretch on the ice-sack side panels renders upright, normal-width Traditional Chinese.
    font_path = "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc"
    f1 = ImageFont.truetype(font_path, 50)
    f2 = ImageFont.truetype(font_path, 30)
    navy = (18, 53, 92)
    tmp1 = Image.new("RGBA", (panel_w, 70), (0, 0, 0, 0))
    d1 = ImageDraw.Draw(tmp1)
    t1 = "碎冰・冷凍保鮮 20kg"
    bb1 = d1.textbbox((0, 0), t1, font=f1)
    d1.text(((panel_w - (bb1[2] - bb1[0])) / 2, 6), t1, font=f1, fill=navy + (255,))
    cond_w1 = max(1, int(panel_w * 0.58))
    tmp1 = tmp1.crop((0, 0, panel_w, 70)).resize((cond_w1, 70), Image.Resampling.LANCZOS)
    panel.paste(tmp1, ((panel_w - cond_w1) // 2, 57), tmp1)
    tmp2 = Image.new("RGBA", (panel_w, 46), (0, 0, 0, 0))
    d2 = ImageDraw.Draw(tmp2)
    t2 = "冷鏈專用 · 請勿重壓"
    bb2 = d2.textbbox((0, 0), t2, font=f2)
    d2.text(((panel_w - (bb2[2] - bb2[0])) / 2, 6), t2, font=f2, fill=navy + (255,))
    cond_w2 = max(1, int(panel_w * 0.64))
    tmp2 = tmp2.resize((cond_w2, 46), Image.Resampling.LANCZOS)
    panel.paste(tmp2, ((panel_w - cond_w2) // 2, 143), tmp2)
    im.paste(panel, (x0, y0))
    im.save(albedo_path)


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
        if spec.seamless_tileable:
            master_rgb = enforce_periodic_edge_seamless(master_rgb)

        height_2k, orm_2k = extract_height_and_orm(master_rgb, spec)
        normal_vec_2k = sobel_height_to_opengl_normal(
            height_2k,
            strength=spec.normal_strength,
            periodic=spec.seamless_tileable,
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
        if spec.plate_id == "pbr_tw_harbor_styrofoam_icebox_atlas_2k":
            _fix_ice_sack_upright_side_panel(albedo_path)
            alb_bytes = albedo_path.stat().st_size
            alb_sha = hashlib.sha256(albedo_path.read_bytes()).hexdigest()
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
                "residencyPriority": spec.residency_priority,
                "estimatedVramMb": spec.estimated_vram_mb,
                "source": source_path,
                "sourceSha256": source_sha256,
                "seamlessTileable": spec.seamless_tileable,
                "watermarkHealedBottomRight": spec.heal_corner_watermark,
                "masterResolutionPx": 2048,
                "runtimeAlbedoNormalPx": albedo_normal_size,
                "runtimeOrmPx": orm_size,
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
        "schemaVersion": "m17.pbr-packed-manifest.v1",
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
        "maxResidentZonePlates": 5,
        "zoneResidencyModes": {
            "HARBOR_AUCTION": [0, 4],
            "NIGHT_MARKET": [1, 5],
            "TEMPLE_PRECINCT": [2],
            "HUADONG_VALLEY": [3],
        },
        "plates": plate_reports,
    }
    manifest_path = out_dir / "m17_pbr_packed_manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return manifest


def main() -> int:
    parser = argparse.ArgumentParser(description="Pack M17 Nano Banana 3 2K PBR plates into runtime Albedo/Normal/ORM.")
    parser.add_argument("--in-dir", type=Path, required=True, help="Directory containing 6 master pbr_tw_*.png files.")
    parser.add_argument("--out-dir", type=Path, required=True, help="Output directory for packed runtime PNGs & manifest.")
    parser.add_argument("--albedo-normal-size", type=int, default=1024, help="Albedo/normal runtime resolution (default: 1024).")
    parser.add_argument("--orm-size", type=int, default=512, help="ORM runtime resolution (default: 512).")
    args = parser.parse_args()

    if args.albedo_normal_size < 64 or args.albedo_normal_size > 4096:
        raise ValueError("--albedo-normal-size must be between 64 and 4096")
    if args.orm_size < 64 or args.orm_size > 4096:
        raise ValueError("--orm-size must be between 64 and 4096")

    manifest = process_all_plates(
        in_dir=args.in_dir,
        out_dir=args.out_dir,
        albedo_normal_size=args.albedo_normal_size,
        orm_size=args.orm_size,
    )
    print(
        f"[M17 PBR] Packed {manifest['plateCount']} plates ({manifest['totalTextureMaps']} maps "
        f"@ albedo/normal={args.albedo_normal_size}px orm={args.orm_size}px, "
        f"disk={manifest['totalDiskBytes']} B, estBc7Vram={manifest['totalEstGpuVramBc7MipmappedMiB']} MiB)"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
