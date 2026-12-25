#!/usr/bin/env python3
"""
M13.3 Deliverable 2.3 — Deterministic Taiwanese Streetscape Kit GLB Compiler
Emits 5 Taiwanese Streetscape Kit .glb files in public/assets/m13/:
  1. m13_tw_streetkit_buildings.glb (7 archetypes: 騎樓, 鐵捲門, 77-PLUS, 好鄰居智取店, 福德祠, 綠/藍鐵皮屋)
  2. m13_tw_streetkit_props.glb     (5 archetypes: split-AC, 白鐵攤車, crates/stools, 白鐵水塔, 125cc scooter)
  3. m13_tw_streetkit_utility.glb   (1 archetype: Taipower concrete pole + transformer + guy-wire guard + crossarm @ Y=9.2m)
  4. m13_tw_streetkit_road.glb      (8 archetypes: 停, 慢, 機慢車優先道, 待轉區, manhole, red/yellow/white curbs)
  5. m13_tw_streetkit_foliage.glb   (2 archetypes: 芒草 silvergrass & 姑婆芋 giant taro with COLOR_0 wind weights)

Matches src/courier/m13/m13AssetContracts.ts TW_STREETSCAPE_CATALOG verbatim!
All building/prop fronts face +Z (matching streetscapeScatterPlanner.ts inwardYaw).
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path
from typing import Dict, List, Tuple

import numpy as np
from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).resolve().parent))
from glb_compiler import (
    MaterialSpec,
    NodeBuilder,
    add_box,
    add_cylinder,
    add_lathe,
    add_quad,
    add_rounded_box,
    add_torus,
    add_tube,
    encode_image,
    export_glb,
    fbm_noise_2d,
    height_to_normal_png,
    hex_to_linear,
    load_cjk_font,
    make_metallic_roughness_png,
    make_uv2_ao_gradient_png,
)

REPO_ROOT = Path(__file__).resolve().parents[2]
OUT_DIR = REPO_ROOT / "public" / "assets" / "m13"


# ---------------------------------------------------------------------------
# 1. m13_tw_streetkit_buildings.glb
# ---------------------------------------------------------------------------
def build_streetkit_buildings() -> Dict[str, object]:
    ao_png = make_uv2_ao_gradient_png(128)

    # Ceramic Taiwanese mosaic facade tile texture (二丁掛 warm beige/terracotta tiles + grime streaks)
    sz = 512
    yy, xx = np.mgrid[0:sz, 0:sz]
    n = fbm_noise_2d(sz, sz, seed=501, octaves=5)
    grout_y = ((yy % 32) < 3)
    grout_x = (((xx + ((yy // 32) % 2) * 32) % 64) < 3)
    grout = grout_x | grout_y
    tile_var = (((xx // 64) * 17 + (yy // 32) * 31) % 7) * 4
    streak = np.clip(1.0 - 0.16 * (yy / sz) * n, 0.72, 1.0)
    tr = np.where(grout, 112, np.clip((188 + tile_var + n * 24) * streak, 0, 255)).astype(np.uint8)
    tg = np.where(grout, 108, np.clip((174 + tile_var + n * 22) * streak, 0, 255)).astype(np.uint8)
    tb = np.where(grout, 102, np.clip((154 + tile_var + n * 18) * streak, 0, 255)).astype(np.uint8)
    tile_alb = encode_image(Image.fromarray(np.stack([tr, tg, tb], axis=-1)), "JPEG", 92)
    tile_h = np.where(grout, 0.25, 0.78 + n * 0.20).astype(np.float32)
    tile_nrm = height_to_normal_png(tile_h, strength=2.6)
    tile_mr = make_metallic_roughness_png(np.where(grout, 0.88, 0.42).astype(np.float32), 0.04)

    # Corrugated galvanized iron shutter texture (鐵捲門)
    sh_wave = (np.sin(yy * (2.0 * math.pi / 22.0)) * 0.5 + 0.5).astype(np.float32)
    sh_n = fbm_noise_2d(sz, sz, seed=502, octaves=4)
    sh_v = np.clip(135 + sh_wave * 48 + (sh_n - 0.5) * 34, 70, 225).astype(np.uint8)
    sh_alb = encode_image(Image.fromarray(np.stack([sh_v, np.clip(sh_v * 1.02, 0, 255).astype(np.uint8), np.clip(sh_v * 1.05, 0, 255).astype(np.uint8)], axis=-1)), "JPEG", 90)
    sh_nrm = height_to_normal_png(sh_wave * 0.85 + sh_n * 0.15, strength=3.0)
    sh_mr = make_metallic_roughness_png(np.full((sz, sz), 0.44, dtype=np.float32), 0.72)

    # Corrugated rooftop sheet metal (vertical ribs)
    tin_wave = (np.sin(xx * (2.0 * math.pi / 28.0)) * 0.5 + 0.5).astype(np.float32)
    tin_nrm = height_to_normal_png(tin_wave, strength=2.8)
    tin_mr = make_metallic_roughness_png(np.full((sz, sz), 0.48, dtype=np.float32), 0.62)

    # Storefront Signage & Lit Interior Atlas (1024x512):
    # Top-left: 77-PLUS fascia + lit shelf interior
    # Top-right: 好鄰居智取店 fascia + orange/teal locker bank
    # Bottom-left: 福德祠 gold-on-crimson plaque & red lantern calligraphy
    # Bottom-right: Taiwanese 騎樓 recessed warm interior shop & 2F window
    W, H = 1024, 512
    sg = Image.new("RGB", (W, H), (240, 236, 224))
    sd = ImageDraw.Draw(sg)

    # Quadrant 0 (x: 0..512, y: 0..256): 77-PLUS Convenience Store fascia + realistic dark-tinted glass sliding doors & warm interior
    sd.rectangle([0, 0, 511, 108], fill=(242, 245, 248))
    sd.rectangle([0, 0, 511, 22], fill=(236, 98, 22))    # vibrant orange top bar
    sd.rectangle([0, 22, 511, 40], fill=(14, 140, 72))   # vibrant green mid bar
    sd.rectangle([0, 88, 511, 108], fill=(216, 34, 42))  # crisp red lower bar
    sd.text((148, 64), "77-PLUS", fill=(10, 96, 50), font=load_cjk_font(46, "sans"), anchor="mm")
    sd.text((374, 64), "24H 便利超商", fill=(196, 26, 34), font=load_cjk_font(31, "sans"), anchor="mm")
    # P0-B.3: Deep dark-tinted reflective glass sliding doors + recessed warm lit convenience-store aisles + dark aluminum mullions!
    sd.rectangle([0, 112, 511, 255], fill=(24, 34, 44))
    sd.rectangle([14, 120, 498, 248], fill=(32, 46, 58))
    # Subtle warm fluorescent interior ceiling strip & recessed convenience-store product shelving visible through dark glass
    sd.rectangle([26, 126, 486, 136], fill=(182, 168, 136))
    for sy in (162, 198, 232):
        sd.rectangle([28, sy, 484, sy + 5], fill=(56, 66, 76))
        for bx in range(36, 472, 34):
            col_item = [(128, 92, 58), (64, 98, 114), (138, 116, 72), (62, 102, 78), (126, 62, 58)][(bx // 34 + sy) % 5]
            sd.rectangle([bx, sy - 16, bx + 24, sy], fill=col_item)
    # Soft diagonal glass sky reflection glint across sliding doors
    sd.polygon([(52, 122), (118, 122), (68, 246), (26, 246)], fill=(68, 92, 112))
    sd.polygon([(296, 122), (344, 122), (298, 246), (266, 246)], fill=(62, 84, 104))
    # Crisp thin 77-PLUS frosted safety stripe across sliding glass doors
    sd.rectangle([16, 178, 496, 183], fill=(234, 96, 24))
    sd.rectangle([16, 183, 496, 188], fill=(16, 138, 72))
    sd.rectangle([16, 188, 496, 193], fill=(214, 34, 42))
    # Sleek dark-anodized aluminum sliding door mullions + twin stainless push-handles
    sd.rectangle([10, 114, 502, 252], outline=(48, 56, 66), width=9)
    for mx in (136, 256, 376):
        sd.rectangle([mx - 5, 116, mx + 5, 250], fill=(46, 54, 64))
    sd.rectangle([238, 164, 244, 214], fill=(196, 206, 216))
    sd.rectangle([268, 164, 274, 214], fill=(196, 206, 216))

    # Quadrant 1 (x: 512..1024, y: 0..256): 好鄰居智取店 Unmanned Parcel Locker Storefront
    ox = 512
    sd.rectangle([ox, 0, W - 1, 108], fill=(242, 102, 34))
    sd.rectangle([ox, 0, W - 1, 18], fill=(14, 116, 144))
    sd.rectangle([ox, 90, W - 1, 108], fill=(14, 116, 144))
    sd.text((ox + 256, 54), "好鄰居智取店 · 24H 無人包裹櫃", fill=(255, 255, 255), font=load_cjk_font(30, "sans"), anchor="mm")
    # Smart parcel locker door grid (y: 112..255) — realistic brushed silver-slate lockers + dark kiosk screen (never blown-out white!)
    sd.rectangle([ox, 112, W - 1, 255], fill=(56, 66, 76))
    for lx in range(ox + 18, W - 26, 48):
        for ly in range(122, 242, 28):
            if ox + 200 <= lx <= ox + 280 and ly < 210:
                sd.rectangle([lx, ly, lx + 42, ly + 24], fill=(18, 92, 136), outline=(12, 42, 66), width=2)
            else:
                sd.rectangle([lx, ly, lx + 42, ly + 24], fill=(154, 166, 178), outline=(72, 84, 96), width=2)
                sd.rectangle([lx + 34, ly + 8, lx + 38, ly + 16], fill=(224, 92, 28))

    # Quadrant 2 (x: 0..512, y: 256..512): 福德祠 Temple Plaque & Lanterns
    sd.rectangle([0, 256, 511, 384], fill=(142, 20, 22))
    sd.rectangle([14, 270, 497, 370], outline=(244, 198, 66), width=8)
    sd.text((256, 320), "福 德 祠", fill=(255, 218, 96), font=load_cjk_font(64, "calligraphy"), anchor="mm")
    # Red lantern surface + gold 福 character (y: 384..511)
    sd.rectangle([0, 384, 511, 511], fill=(214, 34, 28))
    for rx in range(64, 512, 128):
        sd.text((rx, 448), "福", fill=(252, 212, 74), font=load_cjk_font(56, "calligraphy"), anchor="mm")

    # Quadrant 3 (x: 512..1024, y: 256..512): Taiwanese 騎樓 warm recessed glass shop door + vertical projecting shop signboard strip
    sd.rectangle([ox, 256, W - 1, 384], fill=(116, 102, 88))
    sd.rectangle([ox + 16, 266, W - 128, 378], fill=(162, 144, 116), outline=(58, 48, 40), width=6)
    for px_d in (ox + 120, ox + 216, ox + 312):
        sd.line([(px_d, 268), (px_d, 376)], fill=(64, 54, 46), width=6)
    sd.rectangle([ox + 18, 342, W - 128, 376], fill=(92, 80, 66))
    for rx0, rx1 in ((ox + 28, ox + 110), (ox + 130, ox + 206), (ox + 226, ox + 302), (ox + 322, W - 138)):
        sd.rectangle([rx0, 282, rx1, 334], fill=(216, 196, 158), outline=(78, 66, 54), width=3)
    # Right strip (x: W-120..W-1, y: 256..511): Crisp vertical Taiwanese projecting shop sign (直立招牌: 台灣在地茶行)
    sd.rectangle([W - 120, 256, W - 1, 511], fill=(18, 86, 128))
    sd.rectangle([W - 114, 262, W - 7, 505], outline=(248, 214, 72), width=5)
    for ci, ch in enumerate("東台茶行"):
        sd.text((W - 60, 294 + ci * 56), ch, fill=(252, 246, 220), font=load_cjk_font(42, "sans"), anchor="mm")
    # Recessed 2F sliding aluminum window with steel security grille (鐵窗!) (x: 512..W-128, y: 384..511)
    sd.rectangle([ox, 384, W - 128, 511], fill=(26, 38, 52))
    sd.rectangle([ox + 8, 392, W - 134, 503], outline=(164, 174, 184), width=8)
    sd.line([(ox + 192, 392), (ox + 192, 503)], fill=(164, 174, 184), width=6)
    for gx in range(ox + 32, W - 144, 28):
        sd.line([(gx, 396), (gx, 499)], fill=(142, 152, 162), width=3)

    sign_alb = encode_image(sg, "PNG")
    # P0-D.2: Controlled non-clipping emissive mask — white 77-PLUS backing stays <= 0.88 * bloomThreshold (crisp typography!),
    # while saturated orange/green/red fascia accent strips & lanterns carry soft rim glow (~1.20 * bloomThreshold)!
    sg_arr = np.asarray(sg, dtype=np.float32) / 255.0
    max_c = np.max(sg_arr, axis=-1, keepdims=True)
    min_c = np.min(sg_arr, axis=-1, keepdims=True)
    sat = (max_c - min_c) / np.maximum(max_c, 1e-4)
    # White/neutral backing (low saturation) capped at 0.34 emissive; saturated accent bars & lanterns lifted to 0.92!
    em_gain = np.where(sat > 0.35, 0.92, 0.34).astype(np.float32)
    # Keep dark glass doors & 2F window frame low-emissive so glass looks deep and glossy
    em_mask = np.ones((H, W, 1), dtype=np.float32)
    em_mask[110:256, 0:512, :] = 0.28     # 77-PLUS dark-tinted glass doors (warm subtle interior glow)
    em_mask[112:256, 512:W, :] = 0.14     # 好鄰居智取店 satin steel locker doors (non-glowing!)
    em_mask[384:512, 512:W - 124, :] = 0.10  # 2F residential window glass
    em_rgb = np.clip(sg_arr * em_gain * em_mask * 255.0, 0, 255).astype(np.uint8)
    sign_emis = encode_image(Image.fromarray(em_rgb), "PNG")
    sign_mr = make_metallic_roughness_png(np.full((H, W), 0.28, dtype=np.float32), 0.08)

    mats = {
        "mat_tw_qilou_tile": MaterialSpec(
            name="mat_tw_qilou_tile",
            metallic=1.0,
            roughness=1.0,
            base_color_img=tile_alb,
            normal_img=tile_nrm,
            normal_scale=0.95,
            mr_img=tile_mr,
            occlusion_img=ao_png,
            occlusion_strength=0.78,
        ),
        "mat_tw_iron_shutter": MaterialSpec(
            name="mat_tw_iron_shutter",
            metallic=1.0,
            roughness=1.0,
            base_color_img=sh_alb,
            normal_img=sh_nrm,
            normal_scale=1.1,
            mr_img=sh_mr,
            occlusion_img=ao_png,
            occlusion_strength=0.75,
        ),
        "mat_tw_signage_atlas": MaterialSpec(
            name="mat_tw_signage_atlas",
            metallic=1.0,
            roughness=1.0,
            emissive=(0.95, 0.92, 0.88),
            base_color_img=sign_alb,
            emissive_img=sign_emis,
            mr_img=sign_mr,
            occlusion_img=ao_png,
            occlusion_strength=0.25,
        ),
        "mat_tw_corrugated_green": MaterialSpec(
            name="mat_tw_corrugated_green",
            base_color=(0.14, 0.42, 0.28, 1.0),
            metallic=1.0,
            roughness=1.0,
            normal_img=tin_nrm,
            normal_scale=1.0,
            mr_img=tin_mr,
            occlusion_img=ao_png,
            occlusion_strength=0.72,
        ),
        "mat_tw_corrugated_blue": MaterialSpec(
            name="mat_tw_corrugated_blue",
            base_color=(0.14, 0.34, 0.56, 1.0),
            metallic=1.0,
            roughness=1.0,
            normal_img=tin_nrm,
            normal_scale=1.0,
            mr_img=tin_mr,
            occlusion_img=ao_png,
            occlusion_strength=0.72,
        ),
        "mat_tw_temple_roof": MaterialSpec(
            name="mat_tw_temple_roof",
            base_color=(0.76, 0.24, 0.12, 1.0),
            metallic=0.06,
            roughness=0.38,
            normal_img=tile_nrm,
            normal_scale=1.2,
            occlusion_img=ao_png,
            occlusion_strength=0.75,
        ),
    }

    TILE = "mat_tw_qilou_tile"
    SHUTTER = "mat_tw_iron_shutter"
    SIGN = "mat_tw_signage_atlas"
    GREEN = "mat_tw_corrugated_green"
    BLUE = "mat_tw_corrugated_blue"
    ROOF = "mat_tw_temple_roof"
    white = (1.0, 1.0, 1.0)
    cream = hex_to_linear("#E4DCCE")
    concrete = hex_to_linear("#9EA6AE")
    dark_trim = hex_to_linear("#2C343E")
    crimson = hex_to_linear("#B81D20")
    gold = hex_to_linear("#E8B838")

    root = NodeBuilder("m13_tw_streetkit_buildings", include_uv2=True)

    def add_qilou_shell(n: NodeBuilder, facade_col: Tuple[float, float, float], has_2f_windows: bool = True) -> None:
        # Ground-floor recessed walkable 騎樓 arcade (front pillars at z=+2.0, recessed shop wall at z=-0.35!)
        # Paved arcade floor slab
        add_box(n, TILE, (4.60, 0.14, 4.40), (0, 0.07, 0.0), col=concrete, uv_scale=0.5, ao=0.76)
        # Left & right tiled 騎樓 arcade columns (standing proudly at front z=+1.95!)
        for sx in (-2.02, 2.02):
            add_box(n, TILE, (0.52, 3.60, 0.52), (sx, 1.80, 1.94), col=facade_col, uv_scale=0.6, ao=0.82)
            # Column plinth base & upper capital beam
            add_box(n, TILE, (0.58, 0.34, 0.58), (sx, 0.17, 1.94), col=concrete, uv_scale=0.6, ao=0.68)
        # Arcade ceiling beam & recessed coffered soffit
        add_box(n, TILE, (4.60, 0.42, 4.40), (0, 3.62, 0.0), col=facade_col, uv_scale=0.5, ao=0.72)
        # Recessed back shop enclosure behind arcade (z=-2.2..0.0)
        add_box(n, TILE, (4.56, 3.45, 2.05), (0, 1.78, -1.18), col=cream, uv_scale=0.5, ao=0.68)
        # 2F & 3F overhanging shophouse facade (y=3.80..10.20, cantilevered out over the 騎樓!)
        add_box(n, TILE, (4.60, 6.40, 4.40), (0, 7.00, 0.0), col=facade_col, uv_scale=0.45, ao=0.88)
        # Rooftop concrete parapet wall + cornice ledge
        add_box(n, TILE, (4.68, 0.24, 4.52), (0, 10.22, 0.02), col=concrete, uv_scale=0.5, ao=0.95)
        add_box(n, TILE, (4.60, 0.72, 0.22), (0, 10.64, 2.10), col=facade_col, uv_scale=0.5, ao=0.92)
        # Concrete floor-slab drip ledges between 1F/2F and 2F/3F
        for ly in (3.85, 6.95):
            add_box(n, TILE, (4.66, 0.18, 0.36), (0, ly, 2.26), col=concrete, uv_scale=0.5, ao=0.86)
        if has_2f_windows:
            for wy in (5.35, 8.45):
                # Deep recessed 2F/3F window frame + security grille quad
                add_box(n, SHUTTER, (2.68, 1.48, 0.14), (0, wy, 2.22), col=dark_trim, ao=0.66)
                add_quad(
                    n,
                    SIGN,
                    [(1.26, wy - 0.66, 2.30), (-1.26, wy - 0.66, 2.30), (-1.26, wy + 0.66, 2.30), (1.26, wy + 0.66, 2.30)],
                    (0, 0, 1),
                    [(0.505, 0.99), (0.870, 0.99), (0.870, 0.755), (0.505, 0.755)],
                    col=white,
                    ao=0.90,
                )

    # 1. sm_qilou_arcade_bay_4m (<= 2,800 tris) — uses white vertex tint on facade so runtime assigns 4 authentic Taiwanese palettes!
    n_qilou = root.child("sm_qilou_arcade_bay_4m")
    add_qilou_shell(n_qilou, white, has_2f_windows=True)
    # Warm lit recessed traditional storefront quad inside arcade (+Z facing: +X is viewer left -> u0!)
    add_quad(
        n_qilou,
        SIGN,
        [(1.72, 0.22, -0.14), (-1.72, 0.22, -0.14), (-1.72, 2.86, -0.14), (1.72, 2.86, -0.14)],
        (0, 0, 1),
        [(0.505, 0.745), (0.870, 0.745), (0.870, 0.505), (0.505, 0.505)],
        col=white,
        ao=0.92,
    )
    # Iconic Taiwanese projecting vertical signboard (直立招牌) mounted on right facade edge with twin steel brackets!
    add_box(n_qilou, SHUTTER, (0.06, 0.06, 0.48), (1.96, 6.75, 2.44), col=dark_trim, ao=0.76)
    add_box(n_qilou, SHUTTER, (0.06, 0.06, 0.48), (1.96, 4.95, 2.44), col=dark_trim, ao=0.76)
    add_box(n_qilou, SHUTTER, (0.14, 2.24, 0.62), (1.96, 5.85, 2.74), col=dark_trim, ao=0.84)
    # Two readable vertical sign faces (+X and -X facing down-street traffic!)
    add_quad(
        n_qilou,
        SIGN,
        [(2.04, 4.76, 2.45), (2.04, 4.76, 3.03), (2.04, 6.94, 3.03), (2.04, 6.94, 2.45)],
        (1, 0, 0),
        [(0.888, 0.992), (0.994, 0.992), (0.994, 0.506), (0.888, 0.506)],
        col=white,
        ao=0.98,
    )
    add_quad(
        n_qilou,
        SIGN,
        [(1.88, 4.76, 3.03), (1.88, 4.76, 2.45), (1.88, 6.94, 2.45), (1.88, 6.94, 3.03)],
        (-1, 0, 0),
        [(0.888, 0.992), (0.994, 0.992), (0.994, 0.506), (0.888, 0.506)],
        col=white,
        ao=0.98,
    )

    # 2. sm_iron_shutter_half_rolled (<= 680 tris)
    n_shutter = root.child("sm_iron_shutter_half_rolled")
    # Upper galvanized shutter drum housing + side guide tracks + half-rolled corrugated curtain + pull bar
    add_box(n_shutter, SHUTTER, (3.44, 0.34, 0.32), (0, 3.16, 0.0), col=hex_to_linear("#C4CDD6"), uv_scale=0.6, ao=0.82)
    for sx in (-1.68, 1.68):
        add_box(n_shutter, SHUTTER, (0.08, 3.00, 0.10), (sx, 1.50, 0.0), col=hex_to_linear("#8A94A0"), ao=0.78)
    add_box(n_shutter, SHUTTER, (3.30, 1.68, 0.05), (0, 2.22, 0.0), col=white, uv_scale=0.8, ao=0.86)
    add_box(n_shutter, SHUTTER, (3.32, 0.07, 0.09), (0, 1.36, 0.01), col=hex_to_linear("#7A8490"), ao=0.82)

    # 3. sm_storefront_77_plus (<= 3,200 tris) — 77-PLUS Parody Convenience Store
    n_77 = root.child("sm_storefront_77_plus")
    add_qilou_shell(n_77, hex_to_linear("#E8ECEF"), has_2f_windows=True)
    # Glowing 3D projecting 77-PLUS fascia lightbox spanning front arcade beam (+X is viewer left!)
    add_box(n_77, SHUTTER, (4.58, 0.92, 0.28), (0, 3.66, 2.30), col=dark_trim, ao=0.86)
    add_quad(
        n_77,
        SIGN,
        [(2.26, 3.22, 2.45), (-2.26, 3.22, 2.45), (-2.26, 4.10, 2.45), (2.26, 4.10, 2.45)],
        (0, 0, 1),
        [(0.005, 0.210), (0.495, 0.210), (0.495, 0.004), (0.005, 0.004)],
        col=white,
        ao=1.0,
    )
    # Recessed warmly-lit convenience store glass window + sliding door frame
    add_quad(
        n_77,
        SIGN,
        [(1.76, 0.16, -0.14), (-1.76, 0.16, -0.14), (-1.76, 3.02, -0.14), (1.76, 3.02, -0.14)],
        (0, 0, 1),
        [(0.005, 0.495), (0.495, 0.495), (0.495, 0.225), (0.005, 0.225)],
        col=white,
        ao=1.0,
    )

    # 4. sm_storefront_good_neighbor_locker (<= 3,100 tris) — 好鄰居智取店
    n_gn = root.child("sm_storefront_good_neighbor_locker")
    add_qilou_shell(n_gn, hex_to_linear("#E4E8EC"), has_2f_windows=True)
    # Bright orange/teal 好鄰居智取店 illuminated fascia lightbox
    add_box(n_gn, SHUTTER, (4.58, 0.92, 0.28), (0, 3.66, 2.30), col=hex_to_linear("#0E7490"), ao=0.88)
    add_quad(
        n_gn,
        SIGN,
        [(2.26, 3.22, 2.45), (-2.26, 3.22, 2.45), (-2.26, 4.10, 2.45), (2.26, 4.10, 2.45)],
        (0, 0, 1),
        [(0.505, 0.210), (0.995, 0.210), (0.995, 0.004), (0.505, 0.004)],
        col=white,
        ao=1.0,
    )
    # Recessed 3D unmanned smart parcel locker cabinet inside the arcade bay
    add_box(n_gn, SHUTTER, (3.60, 2.55, 0.56), (0, 1.42, -0.20), col=hex_to_linear("#EA6018"), ao=0.84)
    add_quad(
        n_gn,
        SIGN,
        [(1.74, 0.20, 0.10), (-1.74, 0.20, 0.10), (-1.74, 2.64, 0.10), (1.74, 2.64, 0.10)],
        (0, 0, 1),
        [(0.505, 0.495), (0.995, 0.495), (0.995, 0.225), (0.505, 0.225)],
        col=white,
        ao=0.98,
    )

    # 5. sm_fudeci_eaves_lanterns (<= 4,600 tris) — 福德祠 Traditional Taiwanese Shrine
    n_tm = root.child("sm_fudeci_eaves_lanterns")
    # Raised stone temple plinth + steps
    add_box(n_tm, TILE, (4.80, 0.34, 4.40), (0, 0.17, 0.0), col=concrete, uv_scale=0.5, ao=0.78)
    add_box(n_tm, TILE, (3.20, 0.16, 0.55), (0, 0.08, 2.42), col=concrete, uv_scale=0.5, ao=0.80)
    # Crimson main shrine walls + carved red timber pillars
    add_box(n_tm, ROOF, (4.10, 3.40, 3.00), (0, 2.04, -0.55), col=crimson, uv_scale=0.4, ao=0.78)
    for sx in (-1.92, -0.78, 0.78, 1.92):
        add_cylinder(n_tm, ROOF, 0.14, 0.13, 3.35, segs=12, center=(sx, 2.00, 1.82), col=crimson, ao=0.84)
        add_cylinder(n_tm, TILE, 0.18, 0.16, 0.24, segs=10, center=(sx, 0.42, 1.82), col=concrete, ao=0.76)
    # Upturned Taiwanese swallowtail ceramic-tiled eaves (燕尾飛簷 — stepped double roof!)
    add_box(n_tm, ROOF, (5.20, 0.26, 4.60), (0, 3.92, 0.28), rx=0.14, col=hex_to_linear("#C64218"), uv_scale=0.6, ao=0.90)
    add_box(n_tm, ROOF, (5.45, 0.24, 1.25), (0, 4.62, 0.15), col=hex_to_linear("#D4501E"), uv_scale=0.6, ao=0.94)
    # Upturned swallowtail ridge horns at left & right roof ends!
    for sx in (-1.0, 1.0):
        add_tube(n_tm, ROOF, [(sx * 2.10, 4.74, 0.15), (sx * 2.68, 4.92, 0.15), (sx * 3.08, 5.38, 0.15)], lambda t: 0.12 - t * 0.06, radial_segs=8, col=gold, ao=0.96)
    # Ornate 福德祠 plaque centered under front eaves (+X is viewer left!)
    add_box(n_tm, ROOF, (2.28, 0.76, 0.14), (0, 3.32, 1.92), col=gold, ao=0.94)
    add_quad(
        n_tm,
        SIGN,
        [(1.08, 2.98, 2.00), (-1.08, 2.98, 2.00), (-1.08, 3.66, 2.00), (1.08, 3.66, 2.00)],
        (0, 0, 1),
        [(0.005, 0.745), (0.495, 0.745), (0.495, 0.505), (0.005, 0.505)],
        col=white,
        ao=1.0,
    )
    # Hanging glowing traditional red temple lanterns (紅燈籠) across front portico!
    for lx in (-1.42, -0.48, 0.48, 1.42):
        add_cylinder(n_tm, ROOF, 0.012, 0.012, 0.36, segs=6, center=(lx, 3.45, 2.15), col=gold, ao=0.90)
        add_lathe(n_tm, SIGN, [(0.04, -0.18), (0.16, -0.11), (0.19, 0.0), (0.16, 0.11), (0.04, 0.18)], segs=12, center=(lx, 3.12, 2.15), col=hex_to_linear("#E83226"), ao=1.0)
        add_cylinder(n_tm, ROOF, 0.03, 0.02, 0.16, segs=6, center=(lx, 2.86, 2.15), col=gold, ao=0.96)

    # 6. sm_rooftop_tin_house_green (<= 960 tris) — Green 鐵皮屋
    n_tg = root.child("sm_rooftop_tin_house_green")
    add_box(n_tg, GREEN, (4.35, 2.55, 3.85), (0, 1.28, -0.15), col=white, uv_scale=0.5, ao=0.84)
    add_box(n_tg, GREEN, (4.58, 0.16, 2.25), (0, 2.74, 0.85), rx=0.16, col=white, uv_scale=0.5, ao=0.94)
    add_box(n_tg, GREEN, (4.58, 0.16, 2.25), (0, 2.74, -1.15), rx=-0.16, col=white, uv_scale=0.5, ao=0.94)
    add_box(n_tg, SHUTTER, (1.10, 0.72, 0.10), (0, 1.48, 1.80), col=dark_trim, ao=0.72)

    # 7. sm_rooftop_tin_house_blue (<= 960 tris) — Blue 鐵皮屋
    n_tb = root.child("sm_rooftop_tin_house_blue")
    add_box(n_tb, BLUE, (4.35, 2.55, 3.85), (0, 1.28, -0.15), col=white, uv_scale=0.5, ao=0.84)
    add_box(n_tb, BLUE, (4.58, 0.16, 2.25), (0, 2.74, 0.85), rx=0.16, col=white, uv_scale=0.5, ao=0.94)
    add_box(n_tb, BLUE, (4.58, 0.16, 2.25), (0, 2.74, -1.15), rx=-0.16, col=white, uv_scale=0.5, ao=0.94)
    add_box(n_tb, SHUTTER, (1.10, 0.72, 0.10), (0, 1.48, 1.80), col=dark_trim, ao=0.72)

    out_path = OUT_DIR / "m13_tw_streetkit_buildings.glb"
    res = export_glb(str(out_path), root, mats, generator="tools/m13_assets/build_m13_tw_streetkit.py")
    return {
        "file": str(out_path.relative_to(REPO_ROOT)),
        "bytes": res["bytes"],
        "archetypes": {c.name: c.total_tris() for c in root.children},
    }


# ---------------------------------------------------------------------------
# 2. m13_tw_streetkit_props.glb
# ---------------------------------------------------------------------------
def build_streetkit_props() -> Dict[str, object]:
    ao_png = make_uv2_ao_gradient_png(128)

    # Vendor cart menu & AC grille atlas (512x512)
    pr = Image.new("RGB", (512, 512), (218, 224, 230))
    pd = ImageDraw.Draw(pr)
    # Top half: Taiwanese breakfast / bento cart menu signboard
    pd.rectangle([0, 0, 511, 255], fill=(242, 186, 36))
    pd.rectangle([10, 10, 501, 245], outline=(196, 36, 32), width=8)
    pd.text((256, 86), "早安蛋餅 · 招牌便當", fill=(182, 24, 24), font=load_cjk_font(44, "sans"), anchor="mm")
    pd.text((256, 178), "古早味紅茶 · 蘿蔔糕 · 鐵板麵", fill=(32, 42, 54), font=load_cjk_font(28, "sans"), anchor="mm")
    # Bottom half: Split-AC fan grille & louvers (left) + mini Taiwan motorcycle plate MKT-6382 (bottom-right)
    pd.rectangle([0, 256, 383, 511], fill=(224, 226, 222))
    pd.ellipse([24, 286, 206, 488], fill=(38, 44, 52), outline=(146, 154, 162), width=6)
    for r in (24, 46, 68, 86):
        pd.ellipse([115 - r, 387 - r, 115 + r, 387 + r], outline=(136, 144, 152), width=3)
    for ly in range(290, 486, 18):
        pd.line([(226, ly), (372, ly)], fill=(120, 128, 136), width=5)
    # Mini white Taiwanese 125cc scooter license plate (x: 384..511, y: 256..511)
    pd.rectangle([384, 256, 511, 511], fill=(246, 248, 250))
    pd.rectangle([392, 326, 503, 438], fill=(250, 252, 254), outline=(22, 28, 36), width=5)
    pd.text((448, 360), "MKT", fill=(16, 22, 30), font=load_cjk_font(28, "sans"), anchor="mm")
    pd.text((448, 404), "6382", fill=(16, 22, 30), font=load_cjk_font(30, "sans"), anchor="mm")

    prop_alb = encode_image(pr, "PNG")
    prop_mr = make_metallic_roughness_png(np.full((512, 512), 0.36, dtype=np.float32), 0.45)

    # Genuine brushed stainless-steel hairline grain texture (reads as real commercial stainless, NOT flat white cube!)
    st_sz = 256
    syy, sxx = np.mgrid[0:st_sz, 0:st_sz]
    st_n = fbm_noise_2d(st_sz, st_sz, seed=555, octaves=4)
    hairline = (np.sin(syy * 1.8 + st_n * 3.0) * 0.5 + 0.5) * 0.25 + st_n * 0.75
    st_v = np.clip(176 + hairline * 46, 160, 224).astype(np.uint8)
    st_rgb = np.stack([st_v, np.clip(st_v * 1.02, 0, 255).astype(np.uint8), np.clip(st_v * 1.05, 0, 255).astype(np.uint8)], axis=-1)
    st_alb = encode_image(Image.fromarray(st_rgb), "JPEG", 92)
    st_nrm = height_to_normal_png(hairline, strength=1.2)
    st_mr = make_metallic_roughness_png(np.clip(0.28 + (0.5 - hairline) * 0.08, 0.22, 0.36), 0.72)

    mats = {
        "mat_tw_props_steel": MaterialSpec(
            name="mat_tw_props_steel",
            base_color=(1.0, 1.0, 1.0, 1.0),
            metallic=1.0,
            roughness=1.0,
            base_color_img=st_alb,
            normal_img=st_nrm,
            normal_scale=0.65,
            mr_img=st_mr,
            occlusion_img=ao_png,
            occlusion_strength=0.72,
        ),
        "mat_tw_props_paint": MaterialSpec(
            name="mat_tw_props_paint",
            base_color=(1.0, 1.0, 1.0, 1.0),
            metallic=0.06,
            roughness=0.42,
            occlusion_img=ao_png,
            occlusion_strength=0.75,
        ),
        "mat_tw_scooter_body": MaterialSpec(
            name="mat_tw_scooter_body",
            base_color=(1.0, 1.0, 1.0, 1.0),
            metallic=0.22,
            roughness=0.28,
            occlusion_img=ao_png,
            occlusion_strength=0.72,
        ),
        "mat_tw_props_atlas": MaterialSpec(
            name="mat_tw_props_atlas",
            metallic=1.0,
            roughness=1.0,
            base_color_img=prop_alb,
            mr_img=prop_mr,
            occlusion_img=ao_png,
            occlusion_strength=0.55,
        ),
    }

    STEEL = "mat_tw_props_steel"
    PAINT = "mat_tw_props_paint"
    SCOOT_BODY = "mat_tw_scooter_body"
    ATLAS = "mat_tw_props_atlas"
    white = (1.0, 1.0, 1.0)
    ac_beige = hex_to_linear("#DEDCD4")
    dark = hex_to_linear("#262C34")
    red_stool = hex_to_linear("#D62828")
    blue_crate = hex_to_linear("#1D62B8")
    yellow_crate = hex_to_linear("#E2A818")

    root = NodeBuilder("m13_tw_streetkit_props", include_uv2=True)

    # 1. sm_split_ac_condenser (<= 540 tris) — flush wall-seated L-brackets + insulated white refrigerant pipe loop
    n_ac = root.child("sm_split_ac_condenser")
    add_box(n_ac, PAINT, (0.82, 0.58, 0.32), (0, 0.32, 0.17), col=ac_beige, ao=0.84)
    add_quad(
        n_ac,
        ATLAS,
        [(0.39, 0.05, 0.335), (-0.39, 0.05, 0.335), (-0.39, 0.59, 0.335), (0.39, 0.59, 0.335)],
        (0, 0, 1),
        [(0.01, 0.98), (0.73, 0.98), (0.73, 0.52), (0.01, 0.52)],
        col=white,
        ao=0.90,
    )
    # Galvanized L-brackets seated FLUSH against rear wall (z=0.0) + white insulated refrigerant pipe loop
    for sx in (-0.30, 0.30):
        add_box(n_ac, STEEL, (0.04, 0.04, 0.34), (sx, 0.01, 0.17), col=hex_to_linear("#9EA8B4"), ao=0.72)
        add_box(n_ac, STEEL, (0.04, 0.38, 0.04), (sx, -0.16, 0.02), col=hex_to_linear("#9EA8B4"), ao=0.72)
    add_tube(n_ac, PAINT, [(0.42, 0.14, 0.16), (0.50, 0.14, 0.14), (0.50, 0.36, 0.03), (0.42, 0.42, 0.01)], 0.022, radial_segs=8, col=hex_to_linear("#E4E6E2"), ao=0.88)

    # 2. sm_stainless_breakfast_bento_cart (<= 1,450 tris) — brushed stainless steel, griddle, trays, sneeze-guard & casters!
    n_cart = root.child("sm_stainless_breakfast_bento_cart")
    add_box(n_cart, STEEL, (1.42, 0.72, 0.74), (0, 0.54, 0.0), col=hex_to_linear("#C4CCD4"), uv_scale=1.2, ao=0.80)
    add_box(n_cart, STEEL, (1.34, 0.04, 0.76), (0, 0.22, 0.0), col=dark, ao=0.62)
    add_box(n_cart, STEEL, (1.50, 0.06, 0.82), (0, 0.93, 0.0), col=white, uv_scale=1.2, ao=0.92)
    # Dark cast-iron griddle plate (left) + twin stainless bento steamer trays (right) + sneeze guard + push handle
    add_box(n_cart, PAINT, (0.58, 0.045, 0.56), (-0.34, 0.985, -0.02), col=hex_to_linear("#2A3038"), ao=0.76)
    for tx in (0.18, 0.48):
        add_box(n_cart, STEEL, (0.24, 0.055, 0.48), (tx, 0.985, -0.02), col=hex_to_linear("#D6DEE6"), ao=0.90)
    add_box(n_cart, STEEL, (1.44, 0.28, 0.02), (0, 1.10, 0.36), col=hex_to_linear("#9AA6B2"), ao=0.86)
    add_tube(n_cart, STEEL, [(-0.74, 0.92, -0.26), (-0.82, 0.96, -0.26), (-0.82, 0.96, 0.26), (-0.74, 0.92, 0.26)], 0.015, radial_segs=8, col=white, ao=0.88)
    for sx in (-0.68, 0.68):
        for sz in (-0.34, 0.34):
            add_cylinder(n_cart, STEEL, 0.018, 0.018, 1.05, segs=8, center=(sx, 1.48, sz), col=white, ao=0.88)
    add_box(n_cart, PAINT, (1.48, 0.42, 0.14), (0, 1.88, 0.32), col=hex_to_linear("#DC2626"), ao=0.92)
    add_quad(
        n_cart,
        ATLAS,
        [(0.72, 1.69, 0.40), (-0.72, 1.69, 0.40), (-0.72, 2.07, 0.40), (0.72, 2.07, 0.40)],
        (0, 0, 1),
        [(0.01, 0.49), (0.99, 0.49), (0.99, 0.01), (0.01, 0.01)],
        col=white,
        ao=0.98,
    )
    for sx in (-0.58, 0.58):
        for sz in (-0.28, 0.28):
            add_box(n_cart, STEEL, (0.06, 0.10, 0.06), (sx, 0.14, sz), col=hex_to_linear("#8E98A4"), ao=0.72)
            add_cylinder(n_cart, PAINT, 0.085, 0.085, 0.045, segs=10, center=(sx, 0.085, sz), rz=math.pi * 0.5, col=dark, ao=0.68)

    # 3. sm_plastic_crates_red_stools (<= 820 tris)
    n_cr = root.child("sm_plastic_crates_red_stools")
    # Stacked blue & yellow courier logistics crates
    add_box(n_cr, PAINT, (0.54, 0.32, 0.40), (-0.22, 0.16, 0.0), col=blue_crate, ao=0.78)
    add_box(n_cr, PAINT, (0.52, 0.30, 0.38), (-0.20, 0.47, 0.02), ry=0.14, col=yellow_crate, ao=0.88)
    # Two iconic Taiwanese red plastic stools (紅膠椅!)
    for sx, sz in ((0.32, 0.12), (0.34, -0.26)):
        add_box(n_cr, PAINT, (0.30, 0.045, 0.30), (sx, 0.44, sz), col=red_stool, ao=0.92)
        for lx in (-0.11, 0.11):
            for lz in (-0.11, 0.11):
                add_box(n_cr, PAINT, (0.036, 0.42, 0.036), (sx + lx, 0.21, sz + lz), col=red_stool, ao=0.74)

    # 4. sm_rooftop_stainless_water_tower (<= 620 tris) — 白鐵水塔
    n_wt = root.child("sm_rooftop_stainless_water_tower")
    add_lathe(
        n_wt,
        STEEL,
        [(0.01, 0.45), (0.62, 0.45), (0.64, 0.85), (0.62, 1.05), (0.64, 1.45), (0.62, 1.85), (0.58, 2.02), (0.24, 2.16), (0.24, 2.24), (0.01, 2.24)],
        segs=18,
        col=white,
        ao=0.90,
    )
    for k in range(4):
        a = k * (math.pi * 0.5) + 0.4
        add_cylinder(n_wt, STEEL, 0.032, 0.032, 0.56, segs=6, center=(math.cos(a) * 0.48, 0.28, math.sin(a) * 0.48), col=hex_to_linear("#9EA8B4"), ao=0.72)

    # 5. sm_parked_scooter_125cc (1,450-1,800 tris <= 2,400 cap) — AA Sculpted Taiwanese 125cc Commuter Scooter!
    # Step-through legshield, contoured dual saddle seat, handlebar cowl + headlamp + twin mirrors,
    # front fender, distinct front & rear rubber tires w/ alloy hubs, rear grab rail, exhaust pipe,
    # mini white license plate (MKT-6382), red tail lamp, and subtle angled kickstand lean!
    n_sc = root.child("sm_parked_scooter_125cc")
    lean = 0.11  # ~6.3 deg natural kickstand park lean!
    silver = hex_to_linear("#C4CDD6")
    tire_blk = hex_to_linear("#161A20")
    lens_w = hex_to_linear("#FFF6D8")
    tail_red = hex_to_linear("#DC2626")
    # Curved front apron / legshield + stepped lower chin + front mudguard fender
    add_rounded_box(n_sc, SCOOT_BODY, (0.38, 0.56, 0.24), (0, 0.62, 0.54), radius=0.055, segs=1, rx=-0.22, rz=lean, col=white, ao=0.88)
    add_rounded_box(n_sc, SCOOT_BODY, (0.28, 0.22, 0.18), (0, 0.42, 0.64), radius=0.04, segs=1, rx=-0.12, rz=lean, col=white, ao=0.84)
    # Sculpted curved front wheel fender / mudguard
    add_box(n_sc, SCOOT_BODY, (0.15, 0.055, 0.30), (0, 0.41, 0.62), rx=0.18, rz=lean, col=white, ao=0.82)
    # Inner dark legshield apron + grocery bag hook + flat dark ribbed step-through footrest floorboard
    add_box(n_sc, PAINT, (0.34, 0.46, 0.06), (0, 0.58, 0.42), rx=-0.22, rz=lean, col=dark, ao=0.70)
    add_box(n_sc, PAINT, (0.38, 0.075, 0.46), (0, 0.25, 0.16), rz=lean, col=dark, ao=0.66)
    add_box(n_sc, SCOOT_BODY, (0.40, 0.065, 0.44), (0, 0.19, 0.16), rz=lean, col=white, ao=0.64)
    # Tapered rear side fairing body panels + under-seat engine cover
    add_rounded_box(n_sc, SCOOT_BODY, (0.42, 0.30, 0.72), (0, 0.54, -0.38), radius=0.055, segs=1, rx=0.06, rz=lean, col=white, ao=0.86)
    add_box(n_sc, PAINT, (0.32, 0.18, 0.42), (0, 0.34, -0.38), rz=lean, col=dark, ao=0.58)
    # Contoured stepped black dual commuter saddle seat (rider scoop + slightly raised passenger pad)
    add_rounded_box(n_sc, PAINT, (0.33, 0.11, 0.36), (0, 0.73, -0.22), radius=0.038, segs=1, rx=0.05, rz=lean, col=tire_blk, ao=0.82)
    add_rounded_box(n_sc, PAINT, (0.34, 0.12, 0.34), (0, 0.77, -0.52), radius=0.040, segs=1, rx=-0.04, rz=lean, col=tire_blk, ao=0.84)
    # Rear aluminum passenger grab rail hoop behind seat
    add_tube(n_sc, STEEL, [(-0.16, 0.76, -0.64), (-0.15, 0.79, -0.78), (0.0, 0.80, -0.82), (0.15, 0.79, -0.78), (0.16, 0.76, -0.64)], 0.015, radial_segs=6, col=silver, ao=0.90)
    # Sculpted handlebar head cowl + tinted flyscreen + recessed headlamp lens + handlebars + brake grips
    add_rounded_box(n_sc, SCOOT_BODY, (0.28, 0.13, 0.20), (-0.04, 0.99, 0.48), radius=0.035, segs=1, rz=lean, col=white, ao=0.92)
    add_box(n_sc, PAINT, (0.17, 0.085, 0.04), (-0.04, 0.98, 0.58), rz=lean, col=lens_w, ao=0.98)
    add_box(n_sc, PAINT, (0.15, 0.095, 0.03), (-0.02, 0.76, 0.67), rx=-0.22, rz=lean, col=lens_w, ao=0.96)
    add_cylinder(n_sc, PAINT, 0.018, 0.018, 0.66, segs=6, center=(-0.04, 0.97, 0.43), rz=math.pi * 0.5 + lean, col=tire_blk, ao=0.86)
    # Twin chrome mirror stalks + sculpted angled commuter wing mirrors
    for sx in (-1.0, 1.0):
        add_tube(n_sc, STEEL, [(sx * 0.18 - 0.04, 1.00, 0.46), (sx * 0.25 - 0.04, 1.12, 0.46), (sx * 0.30 - 0.04, 1.16, 0.46)], 0.007, radial_segs=5, col=silver, ao=0.90)
        add_box(n_sc, PAINT, (0.11, 0.068, 0.024), (sx * 0.32 - 0.04, 1.17, 0.46), ry=sx * 0.22, col=tire_blk, ao=0.86)
    # Front twin telescopic fork legs + right-side black exhaust muffler w/ silver heat shield + kickstand!
    for sx in (-0.075, 0.075):
        add_tube(n_sc, STEEL, [(sx, 0.22, 0.62), (sx - 0.03, 0.62, 0.52)], 0.018, radial_segs=5, col=silver, ao=0.84)
    add_cylinder(n_sc, PAINT, 0.052, 0.044, 0.46, segs=8, center=(0.18, 0.28, -0.50), rx=math.pi * 0.5 - 0.18, col=tire_blk, ao=0.72)
    add_box(n_sc, STEEL, (0.024, 0.068, 0.30), (0.225, 0.29, -0.50), rx=-0.18, col=silver, ao=0.88)
    # Side kickstand strut meeting ground cleanly on left side
    add_tube(n_sc, STEEL, [(-0.14, 0.22, -0.14), (-0.28, 0.01, -0.22)], 0.010, radial_segs=5, col=dark, ao=0.68)
    # Rear red LED tail lamp + rear fender flap + crisp white mini motorcycle license plate (MKT-6382)!
    add_box(n_sc, PAINT, (0.18, 0.095, 0.045), (-0.02, 0.64, -0.76), rz=lean, col=tail_red, ao=0.96)
    add_box(n_sc, PAINT, (0.16, 0.22, 0.028), (-0.01, 0.44, -0.77), rx=0.22, rz=lean, col=tire_blk, ao=0.70)
    add_quad(
        n_sc,
        ATLAS,
        [(-0.085, 0.38, -0.79), (0.075, 0.38, -0.79), (0.075, 0.51, -0.76), (-0.085, 0.51, -0.76)],
        (0, -0.22, -0.975),
        [(0.76, 0.86), (0.98, 0.86), (0.98, 0.64), (0.76, 0.64)],
        col=white,
        ao=0.96,
    )
    # Distinct front & rear round black rubber commuter tires + silver multi-spoke alloy hubs!
    for wz in (0.62, -0.56):
        add_torus(n_sc, PAINT, 0.165, 0.056, u_segs=14, v_segs=6, center=(0, 0.22, wz), rz=math.pi * 0.5 + lean * 0.5, col=tire_blk, ao=0.72)
        add_cylinder(n_sc, STEEL, 0.112, 0.112, 0.068, segs=10, center=(0, 0.22, wz), rz=math.pi * 0.5 + lean * 0.5, col=silver, ao=0.86)
        add_cylinder(n_sc, PAINT, 0.042, 0.042, 0.086, segs=8, center=(0, 0.22, wz), rz=math.pi * 0.5 + lean * 0.5, col=dark, ao=0.76)

    out_path = OUT_DIR / "m13_tw_streetkit_props.glb"
    res = export_glb(str(out_path), root, mats, generator="tools/m13_assets/build_m13_tw_streetkit.py")
    return {
        "file": str(out_path.relative_to(REPO_ROOT)),
        "bytes": res["bytes"],
        "archetypes": {c.name: c.total_tris() for c in root.children},
    }


# ---------------------------------------------------------------------------
# 3. m13_tw_streetkit_utility.glb — Taipower Concrete Pole + Transformer + Crossarm @ Y=9.2m
# ---------------------------------------------------------------------------
def build_streetkit_utility() -> Dict[str, object]:
    ao_png = make_uv2_ao_gradient_png(128)
    # Concrete pole texture with iconic Taiwan yellow-and-black diagonal hazard stripe near base!
    sz = 512
    yy, xx = np.mgrid[0:sz, 0:sz]
    n = fbm_noise_2d(sz, sz, seed=601, octaves=5)
    base_v = np.clip(148 + n * 38, 110, 200).astype(np.uint8)
    pole_rgb = np.stack([base_v, base_v, np.clip(base_v * 0.98, 0, 255).astype(np.uint8)], axis=-1)
    # Bottom hazard band (v in 0.72..0.92 -> y ~ 0.8..2.6m)
    in_band = (yy > int(sz * 0.74)) & (yy < int(sz * 0.92))
    stripe = (((xx + yy) // 24) % 2) == 0
    pole_rgb[in_band & stripe] = [234, 186, 24]
    pole_rgb[in_band & (~stripe)] = [28, 32, 36]
    pole_alb = encode_image(Image.fromarray(pole_rgb), "JPEG", 92)
    pole_nrm = height_to_normal_png(n, strength=1.8)
    pole_mr = make_metallic_roughness_png(np.full((sz, sz), 0.82, dtype=np.float32), 0.02)

    mats = {
        "mat_tw_taipower_concrete": MaterialSpec(
            name="mat_tw_taipower_concrete",
            metallic=1.0,
            roughness=1.0,
            base_color_img=pole_alb,
            normal_img=pole_nrm,
            normal_scale=0.85,
            mr_img=pole_mr,
            occlusion_img=ao_png,
            occlusion_strength=0.76,
        ),
        "mat_tw_taipower_hardware": MaterialSpec(
            name="mat_tw_taipower_hardware",
            base_color=(1.0, 1.0, 1.0, 1.0),
            metallic=0.58,
            roughness=0.42,
            occlusion_img=ao_png,
            occlusion_strength=0.74,
        ),
    }

    CONC = "mat_tw_taipower_concrete"
    HW = "mat_tw_taipower_hardware"
    white = (1.0, 1.0, 1.0)
    galv = hex_to_linear("#96A0AC")
    xfmr_grey = hex_to_linear("#64707C")
    ceramic = hex_to_linear("#5E3A2A")
    yellow = hex_to_linear("#FACC15")

    root = NodeBuilder("m13_tw_streetkit_utility", include_uv2=True)
    # Exact node name: sm_utility_pole_transformer_guyguard (<= 1,850 tris, poleHeight=10.5m, crossarm Y=9.2m)
    pole = root.child("sm_utility_pole_transformer_guyguard")
    # Tapered 10.5 m concrete pole (radius 0.19 m at base -> 0.11 m at top)
    add_cylinder(pole, CONC, 0.19, 0.11, 10.50, segs=16, center=(0, 5.25, 0), col=white, ao=0.86)
    # Main steel crossarm at EXACT Y = 9.20 m with 3 ceramic insulators at X = [-0.55, 0.0, +0.55] m!
    add_box(pole, HW, (1.56, 0.10, 0.10), (0, 9.20, 0), col=galv, ao=0.86)
    # Lower diagonal steel V-braces supporting crossarm
    for sx in (-1.0, 1.0):
        add_tube(pole, HW, [(0, 8.58, 0), (sx * 0.50, 9.18, 0)], 0.020, radial_segs=6, col=galv, ao=0.84)
    for ix in (-0.55, 0.0, 0.55):
        add_lathe(pole, HW, [(0.02, 0.0), (0.055, 0.04), (0.04, 0.08), (0.06, 0.12), (0.035, 0.18), (0.01, 0.20)], segs=10, center=(ix, 9.25, 0), col=ceramic, ao=0.90)
    # Secondary telecom crossarm at Y = 7.4 m
    add_box(pole, HW, (1.10, 0.08, 0.08), (0, 7.40, 0), col=galv, ao=0.84)
    # Cylindrical Taipower pole-mounted distribution transformer (桿上變壓器) at Y = 7.8 m!
    add_cylinder(pole, HW, 0.26, 0.26, 0.88, segs=14, center=(0.36, 7.85, 0.18), col=xfmr_grey, ao=0.80)
    for bx in (0.28, 0.44):
        add_cylinder(pole, HW, 0.035, 0.028, 0.22, segs=8, center=(bx, 8.38, 0.18), col=ceramic, ao=0.90)
    # Yellow guy-wire guard (2.4 m length angled from base into ground shoulder)
    add_tube(pole, HW, [(-0.14, 7.60, 0.0), (-0.75, 2.30, 0.0), (-1.05, 0.0, 0.0)], 0.012, radial_segs=6, col=galv, ao=0.82)
    add_tube(pole, HW, [(-0.75, 2.30, 0.0), (-1.05, 0.0, 0.0)], 0.036, radial_segs=8, col=yellow, ao=0.92)
    # Concrete base hazard collar band
    add_cylinder(pole, HW, 0.205, 0.192, 0.90, segs=14, center=(0, 1.25, 0), col=yellow, ao=0.92)
    add_cylinder(pole, HW, 0.208, 0.202, 0.22, segs=14, center=(0, 1.05, 0), col=hex_to_linear("#1E242B"), ao=0.86)
    add_cylinder(pole, HW, 0.200, 0.194, 0.22, segs=14, center=(0, 1.48, 0), col=hex_to_linear("#1E242B"), ao=0.86)

    out_path = OUT_DIR / "m13_tw_streetkit_utility.glb"
    res = export_glb(str(out_path), root, mats, generator="tools/m13_assets/build_m13_tw_streetkit.py")
    return {
        "file": str(out_path.relative_to(REPO_ROOT)),
        "bytes": res["bytes"],
        "archetypes": {c.name: c.total_tris() for c in root.children},
    }


# ---------------------------------------------------------------------------
# 4. m13_tw_streetkit_road.glb — Taiwanese Road Markings, Manhole & Painted Curbs
# ---------------------------------------------------------------------------
def build_streetkit_road() -> Dict[str, object]:
    ao_png = make_uv2_ao_gradient_png(128)

    # 1024x512 Transparent RGBA Decal Atlas for Taiwanese thermoplastic road markings!
    W, H = 1024, 512
    dm = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    dd = ImageDraw.Draw(dm)
    paint_w = (238, 240, 236, 232)
    paint_y = (238, 192, 42, 232)

    # Slot 0 (0..256, 0..256): 「停」
    dd.text((128, 128), "停", fill=paint_w, font=load_cjk_font(170, "sans"), anchor="mm")
    # Slot 1 (256..512, 0..256): 「慢」
    dd.text((384, 128), "慢", fill=paint_y, font=load_cjk_font(170, "sans"), anchor="mm")
    # Slot 2 (512..768, 0..512): Vertical 「機慢車優先道」
    for idx_ch, ch in enumerate("機慢車優先"):
        dd.text((640, 56 + idx_ch * 96), ch, fill=paint_w, font=load_cjk_font(78, "sans"), anchor="mm")
    # Slot 3 (768..1024, 0..512): Two-stage left-turn box 「待轉區」
    dd.rectangle([786, 20, 1006, 492], outline=paint_w, width=16)
    for idx_ch, ch in enumerate("待轉區"):
        dd.text((896, 130 + idx_ch * 124), ch, fill=paint_w, font=load_cjk_font(92, "sans"), anchor="mm")
    # Slot 4 (0..512, 256..512): Cast-iron round manhole cover
    cx, cy = 256, 384
    dd.ellipse([cx - 114, cy - 114, cx + 114, cy + 114], fill=(64, 70, 78, 255), outline=(42, 46, 52, 255), width=8)
    for r in (36, 68, 96):
        dd.ellipse([cx - r, cy - r, cx + r, cy + r], outline=(92, 98, 106, 255), width=4)
    dd.text((cx, cy), "雨水", fill=(116, 122, 130, 255), font=load_cjk_font(38, "sans"), anchor="mm")

    decal_alb = encode_image(dm, "PNG")
    # Curb concrete bump/roughness
    n256 = fbm_noise_2d(256, 256, seed=701, octaves=4)
    curb_nrm = height_to_normal_png(n256, strength=1.5)
    curb_mr = make_metallic_roughness_png(np.full((256, 256), 0.78, dtype=np.float32), 0.02)

    mats = {
        "mat_tw_road_markings": MaterialSpec(
            name="mat_tw_road_markings",
            metallic=0.02,
            roughness=0.72,
            alpha_mode="BLEND",
            base_color_img=decal_alb,
        ),
        "mat_tw_curb_concrete": MaterialSpec(
            name="mat_tw_curb_concrete",
            metallic=1.0,
            roughness=1.0,
            normal_img=curb_nrm,
            normal_scale=0.8,
            mr_img=curb_mr,
            occlusion_img=ao_png,
            occlusion_strength=0.75,
        ),
    }

    MARK = "mat_tw_road_markings"
    CURB = "mat_tw_curb_concrete"
    white = (1.0, 1.0, 1.0)

    root = NodeBuilder("m13_tw_streetkit_road", include_uv2=False)

    def add_ground_decal(name: str, w: float, d: float, u0: float, u1: float, v0: float, v1: float) -> None:
        n = root.child(name, include_uv2=False)
        hw, hd = w * 0.5, d * 0.5
        # Looking down from +Y toward ground, driver heading +Z sees top of glyph at +Z (v0)
        add_quad(
            n,
            MARK,
            [(-hw, 0.02, -hd), (hw, 0.02, -hd), (hw, 0.02, hd), (-hw, 0.02, hd)],
            (0, 1, 0),
            [(u0, v1), (u1, v1), (u1, v0), (u0, v0)],
            col=white,
            ao=1.0,
        )

    add_ground_decal("sm_decal_marking_ting", 1.80, 2.20, 0.01, 0.24, 0.01, 0.49)
    add_ground_decal("sm_decal_marking_man", 1.80, 2.20, 0.26, 0.49, 0.01, 0.49)
    add_ground_decal("sm_decal_scooter_priority_lane", 1.15, 4.40, 0.51, 0.74, 0.01, 0.99)
    add_ground_decal("sm_decal_two_stage_turn_box", 2.20, 3.60, 0.755, 0.995, 0.01, 0.99)

    # sm_manhole_cover_round (<= 96 tris)
    n_mh = root.child("sm_manhole_cover_round", include_uv2=False)
    add_quad(
        n_mh,
        MARK,
        [(-0.38, 0.018, -0.38), (0.38, 0.018, -0.38), (0.38, 0.018, 0.38), (-0.38, 0.018, 0.38)],
        (0, 1, 0),
        [(0.13, 0.98), (0.37, 0.98), (0.37, 0.52), (0.13, 0.52)],
        col=white,
        ao=0.90,
    )

    # Painted 4 m beveled curbs (red / yellow / white, requiresUv2Ao: true, <= 64 tris each!)
    for cname, hex_c in (
        ("sm_curb_red_4m", "#C82828"),
        ("sm_curb_yellow_4m", "#E2B01E"),
        ("sm_curb_white_4m", "#DCE2E6"),
    ):
        nc = root.child(cname, include_uv2=True)
        add_box(nc, CURB, (0.34, 0.19, 3.98), (0, 0.095, 0), col=hex_to_linear("#9AA2AA"), ao=0.76)
        add_box(nc, CURB, (0.28, 0.045, 3.98), (0, 0.20, 0), col=hex_to_linear(hex_c), ao=0.92)

    out_path = OUT_DIR / "m13_tw_streetkit_road.glb"
    res = export_glb(str(out_path), root, mats, generator="tools/m13_assets/build_m13_tw_streetkit.py")
    return {
        "file": str(out_path.relative_to(REPO_ROOT)),
        "bytes": res["bytes"],
        "archetypes": {c.name: c.total_tris() for c in root.children},
    }


# ---------------------------------------------------------------------------
# 5. m13_tw_streetkit_foliage.glb — Multi-Species East-Taiwan Coastal Foliage Kit (~7,000-8,500 tris!)
#    Shared 1024x1024 RGBA alpha-cutout botanical atlas (5.32 MB VRAM total):
#      - sm_foliage_silvergrass_clump (<= 380 tris contract): coastal 芒草 silvergrass
#      - sm_foliage_giant_taro_patch  (<= 460 tris contract): 姑婆芋 giant taro
#      - sm_foliage_coastal_banyan    (~2,700 tris): 榕樹 coastal banyan w/ gnarled trunk, aerial roots & hemisphere-normal canopy
#      - sm_foliage_screwpine_shrub   (~2,100 tris): 林投 screwpine & coastal subtropical shrub cluster
#      - sm_foliage_coastal_palm      (~1,800 tris): 椰子/檳榔 curved coastal palm w/ arching pinnate fronds
#    All primitives carry mandatory COLOR_0 wind weights (R=tipHeight, G=frondEdgeFlex, B=phaseOffset)
# ---------------------------------------------------------------------------
def build_streetkit_foliage() -> Dict[str, object]:
    W, H = 1024, 1024
    fg = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    fd = ImageDraw.Draw(fg)
    rng = np.random.default_rng(13579)

    # Quadrant 0 (0..512, 0..512): 芒草 coastal silvergrass blades + golden-silver feathery plumes
    for k in range(-6, 7):
        bx = 256 + k * 28
        tip_x = bx + k * 18
        fd.line([(bx, 508), (bx + k * 6, 315), (tip_x, 145)], fill=(64, 96, 42, 255), width=5)
        for t in range(26):
            py = 235 - t * 8
            px_c = tip_x + (t - 12) * (k * 0.35)
            spread = 6 + math.sin((t / 26.0) * math.pi) * 20
            fd.line([(px_c, py), (px_c - spread, py - 16)], fill=(208, 198, 174, 235), width=3)
            fd.line([(px_c, py), (px_c + spread, py - 16)], fill=(222, 214, 192, 235), width=3)

    # Quadrant 1 (512..1024, 0..512): 姑婆芋 Giant Heart-Shaped Taro Leaf
    fd.rectangle([758, 326, 778, 508], fill=(38, 86, 34, 255))
    leaf_pts = [
        (768, 32), (836, 92), (892, 178), (908, 272), (882, 352), (832, 392),
        (768, 342), (704, 392), (654, 352), (628, 272), (644, 178), (700, 92),
    ]
    fd.polygon(leaf_pts, fill=(36, 94, 40, 255))
    fd.line([(768, 344), (768, 56)], fill=(96, 152, 74, 255), width=8)
    for vy, vx_off in ((306, 98), (248, 114), (192, 102), (140, 74), (96, 44)):
        fd.line([(768, vy + 20), (768 - vx_off, vy - 14)], fill=(86, 140, 66, 255), width=5)
        fd.line([(768, vy + 20), (768 + vx_off, vy - 14)], fill=(86, 140, 66, 255), width=5)

    # Quadrant 2 (0..512, 512..1024): Lush Subtropical Banyan / Screwpine Canopy Foliage Cluster Sprig
    # Central woody branchlets radiating outward
    fd.line([(256, 1016), (256, 740)], fill=(74, 58, 42, 255), width=10)
    for bx, by in [(128, 720), (384, 720), (140, 845), (372, 845), (176, 610), (336, 610)]:
        fd.line([(256, 860 if by > 760 else 740), (bx, by)], fill=(78, 62, 44, 255), width=6)
    # 95 layered glossy tropical oval leaves with natural olive/emerald/sunlit-lime variation
    banyan_cols = [
        (34, 78, 34, 255), (42, 92, 38, 255), (52, 106, 42, 255),
        (28, 66, 30, 255), (66, 118, 48, 255), (46, 86, 36, 255),
    ]
    for _ in range(96):
        ang = float(rng.uniform(0, 2.0 * math.pi))
        rad = float(rng.uniform(25, 195))
        cx = int(256 + math.cos(ang) * rad)
        cy = int(760 + math.sin(ang) * rad * 0.95)
        rx_l = int(rng.integers(22, 44))
        ry_l = int(rng.integers(12, 22))
        col = banyan_cols[int(rng.integers(0, len(banyan_cols)))]
        # Rotated leaf polygon
        la = float(rng.uniform(0, math.pi))
        ca, sa = math.cos(la), math.sin(la)
        pts_l = []
        for s in range(8):
            ta = s * (2.0 * math.pi / 8.0)
            lx, ly = math.cos(ta) * rx_l, math.sin(ta) * ry_l
            pts_l.append((cx + lx * ca - ly * sa, cy + lx * sa + ly * ca))
        fd.polygon(pts_l, fill=col)
        # Subtle bright central leaf vein
        fd.line([(cx - rx_l * 0.65 * ca, cy - rx_l * 0.65 * sa), (cx + rx_l * 0.65 * ca, cy + rx_l * 0.65 * sa)], fill=(92, 138, 64, 220), width=2)

    # Quadrant 3 (512..1024, 512..1024): Arching Pinnate Coconut/Betel Palm Frond (left 512..896) + Bark Strip (896..1024)
    # Central palm frond rachis
    fd.line([(704, 1016), (704, 536)], fill=(86, 114, 48, 255), width=8)
    for py in range(548, 980, 14):
        frac = (py - 548) / 432.0
        span = 28 + math.sin(frac * math.pi) * 142
        lcol = (44, 96, 38, 255) if (py // 14) % 2 == 0 else (58, 112, 44, 255)
        fd.polygon([(704, py), (704 - span, py + 24), (704 - span * 0.92, py + 32), (704, py + 10)], fill=lcol)
        fd.polygon([(704, py), (704 + span, py + 24), (704 + span * 0.92, py + 32), (704, py + 10)], fill=lcol)
    # Fibrous grey-brown subtropical bark texture strip (x: 896..1024, y: 512..1024)
    fd.rectangle([896, 512, 1023, 1023], fill=(82, 70, 56, 255))
    for by in range(516, 1020, 12):
        shade = 64 + ((by * 17) % 34)
        fd.line([(896, by), (1023, by)], fill=(shade + 12, shade + 4, shade - 8, 255), width=4)
    for bx in range(902, 1020, 14):
        fd.line([(bx, 512), (bx + 4, 1023)], fill=(54, 46, 36, 255), width=2)

    fol_alb = encode_image(fg, "PNG")
    mats = {
        "mat_tw_foliage_wind": MaterialSpec(
            name="mat_tw_foliage_wind",
            metallic=0.0,
            roughness=0.72,
            alpha_mode="MASK",
            alpha_cutoff=0.38,
            double_sided=True,
            base_color_img=fol_alb,
        ),
    }

    FOL = "mat_tw_foliage_wind"
    root = NodeBuilder("m13_tw_streetkit_foliage", include_uv2=False)

    def add_bent_frond_card(
        node: NodeBuilder,
        angle_y: float,
        radius_offset: float,
        width: float,
        height: float,
        droop: float,
        u0: float,
        u1: float,
        v_top: float,
        v_bot: float,
        phase_b: float,
        segs_v: int = 4,
        base_pos: Tuple[float, float, float] = (0.0, 0.0, 0.0),
    ) -> None:
        """Emit an arched double-sided foliage frond card with exact COLOR_0 wind weights & hemisphere normals."""
        ca, sa = math.cos(angle_y), math.sin(angle_y)
        bx, by, bz = base_pos
        pos_l, nrm_l, uv_l, col_l = [], [], [], []
        for iv in range(segs_v + 1):
            t = iv / segs_v
            y = by + height * t - droop * (t * t) * 0.45
            out_r = radius_offset + droop * (t * t)
            w_cur = width * (0.48 + 0.52 * math.sin(t * math.pi * 0.85 + 0.2))
            for iu in (-1.0, 1.0):
                px = bx + sa * out_r + ca * (iu * w_cur * 0.5)
                pz = bz + ca * out_r - sa * (iu * w_cur * 0.5)
                nx, ny, nz = sa * 0.58, 0.78, ca * 0.58
                pos_l.append([px, y, pz])
                nrm_l.append([nx, ny, nz])
                uv_l.append([u0 if iu < 0 else u1, v_bot + (v_top - v_bot) * t])
                tip_r = float(np.clip(t, 0.0, 1.0))
                flex_g = float(np.clip(0.25 + 0.75 * abs(iu) * t, 0.0, 1.0))
                col_l.append([tip_r, flex_g, phase_b, 1.0])

        idx_l = []
        for iv in range(segs_v):
            r0 = iv * 2
            r1 = (iv + 1) * 2
            idx_l.extend([r0, r0 + 1, r1 + 1, r0, r1 + 1, r1])
        node.prim(FOL).append_arrays(
            np.asarray(pos_l, dtype=np.float32),
            np.asarray(nrm_l, dtype=np.float32),
            np.asarray(uv_l, dtype=np.float32),
            np.asarray(idx_l, dtype=np.uint32),
            col=np.asarray(col_l, dtype=np.float32),
        )

    def add_foliage_cluster_card(
        node: NodeBuilder,
        center: Tuple[float, float, float],
        canopy_center: Tuple[float, float, float],
        size: float,
        yaw: float,
        pitch: float,
        u0: float,
        u1: float,
        v0: float,
        v1: float,
        tip_r: float,
        phase_b: float,
    ) -> None:
        """Emit 2 crossed bent leaf cards with hemisphere-bent vertex normals radiating from canopy_center."""
        cx, cy, cz = center
        ccx, ccy, ccz = canopy_center
        hs = size * 0.5
        for cross_a in (0.0, math.pi * 0.5):
            a = yaw + cross_a
            ca, sa = math.cos(a), math.sin(a)
            cp, sp = math.cos(pitch), math.sin(pitch)
            # Local quad corners (BL, BR, TR, TL)
            corners = [(-hs, -hs), (hs, -hs), (hs, hs), (-hs, hs)]
            pos_l, nrm_l, uv_l, col_l = [], [], [], []
            uvs_q = [(u0, v1), (u1, v1), (u1, v0), (u0, v0)]
            for idx_c, (lx, ly) in enumerate(corners):
                # Tilt by pitch around local X then rotate around Y
                ry = ly * cp
                rz = ly * sp
                px = cx + lx * ca + rz * sa
                py = cy + ry
                pz = cz - lx * sa + rz * ca
                # Hemisphere-bent normal radiating outward/upward from canopy center for soft voluminous shading!
                nx, ny, nz = px - ccx, max(0.35, py - ccy + size * 0.45), pz - ccz
                nl = max(1e-5, math.sqrt(nx * nx + ny * ny + nz * nz))
                pos_l.append([px, py, pz])
                nrm_l.append([nx / nl, ny / nl, nz / nl])
                uv_l.append(uvs_q[idx_c])
                col_l.append([tip_r, 0.72, phase_b, 1.0])
            node.prim(FOL).append_arrays(
                np.asarray(pos_l, dtype=np.float32),
                np.asarray(nrm_l, dtype=np.float32),
                np.asarray(uv_l, dtype=np.float32),
                np.asarray([0, 1, 2, 0, 2, 3], dtype=np.uint32),
                col=np.asarray(col_l, dtype=np.float32),
            )

    def add_bark_tube(
        node: NodeBuilder,
        pts: List[Tuple[float, float, float]],
        r_start: float,
        r_end: float,
        radial_segs: int = 8,
    ) -> None:
        """Emit a woody trunk/branch tube mapped strictly into the bark strip (u: 0.885..0.99, v: 0.51..0.99) with COLOR_0 wind weights."""
        # Use add_tube into a temporary NodeBuilder then remap UVs to bark strip & wind weights!
        tmp = NodeBuilder("tmp", include_uv2=False)
        add_tube(tmp, FOL, pts, lambda t: r_start + (r_end - r_start) * t, radial_segs=radial_segs, col=(0.0, 0.0, 0.0))
        pos, nrm, uv0, _uv1, _col, idx = tmp.prim(FOL).finalize()
        uv_bark = np.stack([0.888 + uv0[:, 0] * 0.102, 0.51 + uv0[:, 1] * 0.48], axis=-1).astype(np.float32)
        h_max = max(0.5, float(pos[:, 1].max()))
        tip_w = np.clip((pos[:, 1] / h_max) * 0.25, 0.0, 0.35).astype(np.float32)
        col_w = np.stack([tip_w, np.full_like(tip_w, 0.12), np.full_like(tip_w, 0.35), np.ones_like(tip_w)], axis=-1).astype(np.float32)
        node.prim(FOL).append_arrays(pos, nrm, uv_bark, idx, col=col_w)

    # 1. sm_foliage_silvergrass_clump (<= 380 tris contract): 20 arching plume fronds (320 tris!)
    n_sg = root.child("sm_foliage_silvergrass_clump", include_uv2=False)
    for k in range(20):
        ang = (k / 20.0) * 2.0 * math.pi + (k % 3) * 0.14
        h = 1.40 + (k % 4) * 0.28
        add_bent_frond_card(n_sg, ang, 0.10 + (k % 3) * 0.08, 0.48, h, 0.58 + (k % 3) * 0.14, 0.01, 0.49, 0.01, 0.49, (k * 0.173) % 1.0, segs_v=4)

    # 2. sm_foliage_giant_taro_patch (<= 460 tris contract): 18 lush elephant-ear fronds (288 tris!)
    n_gt = root.child("sm_foliage_giant_taro_patch", include_uv2=False)
    for k in range(18):
        ang = (k / 18.0) * 2.0 * math.pi + (k % 2) * 0.19
        h = 1.00 + (k % 3) * 0.30
        add_bent_frond_card(n_gt, ang, 0.14 + (k % 3) * 0.12, 0.78, h, 0.65 + (k % 2) * 0.18, 0.51, 0.99, 0.01, 0.49, (k * 0.211) % 1.0, segs_v=4)

    # 3. sm_foliage_coastal_banyan (~3,200 tris) — Sculpted Taiwanese 榕樹 Coastal Banyan Tree!
    n_ban = root.child("sm_foliage_coastal_banyan", include_uv2=False)
    # Main gnarled multi-segment trunk + 6 buttress roots + 8 spreading boughs + secondary forks + drooping aerial roots
    add_bark_tube(n_ban, [(0.0, -0.45, 0.0), (0.10, 0.8, 0.06), (0.04, 1.8, 0.04), (-0.08, 2.8, -0.05), (0.04, 3.8, 0.06)], 0.54, 0.28, radial_segs=14)
    for k in range(6):
        a = k * (2.0 * math.pi / 6.0) + 0.30
        add_bark_tube(n_ban, [(math.cos(a) * 1.05, -0.45, math.sin(a) * 1.05), (math.cos(a) * 0.62, 0.45, math.sin(a) * 0.62), (math.cos(a) * 0.25, 1.25, math.sin(a) * 0.25), (0.0, 1.85, 0.0)], 0.24, 0.11, radial_segs=8)
    for k in range(8):
        a = k * (2.0 * math.pi / 8.0) + 0.18
        r_out = 2.8 + (k % 2) * 0.95
        h_tip = 4.6 + (k % 3) * 0.82
        p_mid = (math.cos(a) * r_out * 0.52, 3.7 + (k % 2) * 0.40, math.sin(a) * r_out * 0.52)
        p_tip = (math.cos(a) * r_out, h_tip, math.sin(a) * r_out)
        add_bark_tube(n_ban, [(0.0, 2.7, 0.0), p_mid, p_tip], 0.24, 0.072, radial_segs=10)
        # Secondary fork branchlets
        fa = a + 0.38
        add_bark_tube(n_ban, [p_mid, (p_mid[0] + math.cos(fa) * 1.35, h_tip + 0.35, p_mid[2] + math.sin(fa) * 1.35)], 0.13, 0.055, radial_segs=7)
        # Iconic hanging Taiwanese banyan aerial root curtains!
        add_bark_tube(n_ban, [p_mid, (p_mid[0] * 0.96, 1.9, p_mid[2] * 0.96), (p_mid[0] * 0.92, -0.35, p_mid[2] * 0.92)], 0.036, 0.020, radial_segs=6)
    # Dense dome of 260 crossed hemisphere-normal canopy leaf cluster cards (zero bare stick-tree silhouette!)
    canopy_c = (0.0, 5.2, 0.0)
    for ci in range(260):
        u_phi = (ci + 0.5) / 260.0
        theta = ci * 2.3999632
        rad_h = (0.30 + 0.70 * math.sqrt(u_phi)) * 4.4
        y_off = 3.6 + (1.0 - u_phi * 0.74) * 3.3 + math.sin(ci * 1.7) * 0.45
        cx = math.cos(theta) * rad_h
        cz = math.sin(theta) * rad_h
        card_sz = 1.65 + (ci % 4) * 0.28
        add_foliage_cluster_card(
            n_ban, (cx, y_off, cz), canopy_c, card_sz,
            yaw=theta + (ci % 5) * 0.3, pitch=(ci % 3 - 1) * 0.34,
            u0=0.02, u1=0.48, v0=0.52, v1=0.98,
            tip_r=float(np.clip((y_off - 2.5) / 4.5, 0.25, 1.0)),
            phase_b=(ci * 0.137) % 1.0,
        )

    # 4. sm_foliage_screwpine_shrub (~2,400 tris) — 林投 Coastal Pandanus & Subtropical Hillside Shrub Cluster!
    n_scr = root.child("sm_foliage_screwpine_shrub", include_uv2=False)
    for k in range(7):
        a = k * (2.0 * math.pi / 7.0) + 0.15
        ox, oz = math.cos(a) * 0.92, math.sin(a) * 0.92
        top_y = 1.35 + (k % 3) * 0.48
        add_bark_tube(n_scr, [(ox * 0.4, -0.35, oz * 0.4), (ox * 0.85, top_y * 0.55, oz * 0.85), (ox * 1.15, top_y, oz * 1.15)], 0.13, 0.065, radial_segs=8)
        for r_i in range(14):
            ra = (r_i / 14.0) * 2.0 * math.pi + k * 0.4
            add_bent_frond_card(
                n_scr, ra, 0.08, 0.45, 0.98 + (r_i % 3) * 0.20, 0.64,
                0.02, 0.48, 0.52, 0.98, (r_i * 0.19 + k * 0.2) % 1.0,
                segs_v=4, base_pos=(ox * 1.15, top_y - 0.15, oz * 1.15),
            )
    # Lush interlocking subtropical shrub foliage cards filling the hillside mound (zero gaps!)
    shrub_c = (0.0, 1.3, 0.0)
    for si in range(150):
        theta = si * 2.3999632
        rad_s = 0.35 + math.sqrt((si + 0.5) / 150.0) * 2.35
        sy = 0.50 + (1.0 - si / 180.0) * 1.80
        add_foliage_cluster_card(
            n_scr, (math.cos(theta) * rad_s, sy, math.sin(theta) * rad_s), shrub_c,
            1.38 + (si % 3) * 0.24, yaw=theta, pitch=(si % 3 - 1) * 0.35,
            u0=0.02, u1=0.48, v0=0.52, v1=0.98,
            tip_r=float(np.clip(sy / 2.3, 0.2, 0.95)), phase_b=(si * 0.17) % 1.0,
        )

    # 5. sm_foliage_coastal_palm (~1,450 tris) — Curved East-Taiwan Coastal Coconut/Betel Palm!
    n_plm = root.child("sm_foliage_coastal_palm", include_uv2=False)
    trunk_pts = [
        (0.0, -0.45, 0.0), (0.08, 0.8, 0.04), (0.20, 2.0, 0.09), (0.36, 3.2, 0.14),
        (0.52, 4.4, 0.20), (0.66, 5.6, 0.24), (0.76, 6.7, 0.27), (0.82, 7.6, 0.28),
    ]
    add_bark_tube(n_plm, trunk_pts, 0.27, 0.13, radial_segs=14)
    # Ringed trunk collars + coconut fruit cluster under crown
    crown = (0.82, 7.55, 0.28)
    for k_c in range(5):
        ca = k_c * (2.0 * math.pi / 5.0)
        add_bark_tube(n_plm, [(crown[0] + math.cos(ca) * 0.18, crown[1] - 0.36, crown[2] + math.sin(ca) * 0.18), (crown[0] + math.cos(ca) * 0.20, crown[1] - 0.10, crown[2] + math.sin(ca) * 0.20)], 0.11, 0.09, radial_segs=8)
    # 24 lush arching pinnate palm fronds in three staggered crown tiers!
    for tier_i, (n_fr, h_f, droop_f, w_f) in enumerate([(8, 2.5, 2.3, 1.15), (8, 1.8, 2.9, 1.25), (8, 1.1, 3.3, 1.20)]):
        for k in range(n_fr):
            ang = (k / n_fr) * 2.0 * math.pi + tier_i * (math.pi / (n_fr * 1.5))
            add_bent_frond_card(
                n_plm, ang, 0.12, w_f, h_f, droop_f,
                0.51, 0.87, 0.52, 0.99, ((k + tier_i * 4) * 0.14) % 1.0,
                segs_v=8, base_pos=crown,
            )

    out_path = OUT_DIR / "m13_tw_streetkit_foliage.glb"
    res = export_glb(str(out_path), root, mats, generator="tools/m13_assets/build_m13_tw_streetkit.py")
    return {
        "file": str(out_path.relative_to(REPO_ROOT)),
        "bytes": res["bytes"],
        "archetypes": {c.name: c.total_tris() for c in root.children},
    }


def main() -> None:
    results = [
        build_streetkit_buildings(),
        build_streetkit_props(),
        build_streetkit_utility(),
        build_streetkit_road(),
        build_streetkit_foliage(),
    ]
    print(json.dumps(results, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
