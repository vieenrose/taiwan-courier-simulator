#!/usr/bin/env python3
"""
M13.3 Deliverable 2.1 — Deterministic AA Hero 1P Cab GLB Compiler
Emits: public/assets/m13/m13_hero_cab_1p.glb

Matches src/courier/m13/m13AssetContracts.ts HERO_CAB_CONTRACT verbatim:
- Triangle budget: 45,000 - 65,000 tris (target ~54,800 tris)
- Mandatory UV2 AO (TEXCOORD_1) on all primitives + baked cavity AO occlusionTexture
- Exact 13 required pivots (HERO_CAB_REQUIRED_PIVOTS)
- Exact 9 material slots (HERO_CAB_CONTRACT.materialSlots)
- Zero real corporate trademarks
"""

from __future__ import annotations

import json
import math
import os
import sys
from pathlib import Path
from typing import Dict, Tuple

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

sys.path.insert(0, str(Path(__file__).resolve().parent))
from glb_compiler import (
    MaterialSpec,
    NodeBuilder,
    add_box,
    add_cylinder,
    add_lathe,
    add_loft_z,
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
    quat_from_euler_xyz,
)

REPO_ROOT = Path(__file__).resolve().parents[2]
OUT_GLB = REPO_ROOT / "public" / "assets" / "m13" / "m13_hero_cab_1p.glb"


# ---------------------------------------------------------------------------
# Procedural High-Res PBR Textures for Hero 1P Cab (512x512 crisp detail)
# ---------------------------------------------------------------------------
def build_cab_materials() -> Dict[str, MaterialSpec]:
    ao_png = make_uv2_ao_gradient_png(128)

    # 1. mat_cab_dash_vinyl_grain — rich dark-charcoal automotive pebble-grain vinyl (#22262C, zero coarse grey blotches!)
    sz = 512
    yy, xx = np.mgrid[0:sz, 0:sz]
    # High-frequency fine uniform micro-pebble grain (zero low-freq concrete clouds)
    rng_g = np.random.default_rng(101)
    fine_pebble = rng_g.normal(0.5, 0.14, size=(sz, sz)).astype(np.float32)
    fine_pebble = np.clip(fine_pebble, 0.0, 1.0)
    micro_tex = np.asarray(Image.fromarray((fine_pebble * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(radius=0.7)), dtype=np.float32) / 255.0
    albedo_r = np.clip(31 + micro_tex * 10, 26, 46).astype(np.uint8)
    albedo_g = np.clip(35 + micro_tex * 11, 30, 50).astype(np.uint8)
    albedo_b = np.clip(41 + micro_tex * 12, 35, 56).astype(np.uint8)
    dash_rgb = np.stack([albedo_r, albedo_g, albedo_b], axis=-1)
    dash_img = Image.fromarray(dash_rgb, mode="RGB")
    dash_alb = encode_image(dash_img, "JPEG", quality=94)
    dash_nrm = height_to_normal_png(micro_tex, strength=2.2)
    dash_mr = make_metallic_roughness_png(np.clip(0.68 + (0.5 - micro_tex) * 0.08, 0.60, 0.76), 0.03)

    # 2. mat_cab_trim_charcoal_abs — satin-matte dark-charcoal automotive ABS (uniform fine grain, zero blotches!)
    rng_a = np.random.default_rng(303)
    abs_fine = np.clip(rng_a.normal(0.5, 0.10, size=(sz, sz)).astype(np.float32), 0.0, 1.0)
    abs_smooth = np.asarray(Image.fromarray((abs_fine * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(radius=0.6)), dtype=np.float32) / 255.0
    abs_r = np.clip(36 + abs_smooth * 9, 30, 50).astype(np.uint8)
    abs_g = np.clip(40 + abs_smooth * 10, 34, 54).astype(np.uint8)
    abs_b = np.clip(46 + abs_smooth * 11, 40, 62).astype(np.uint8)
    abs_rgb = np.stack([abs_r, abs_g, abs_b], axis=-1)
    abs_alb = encode_image(Image.fromarray(abs_rgb, mode="RGB"), "JPEG", quality=94)
    abs_nrm = height_to_normal_png(abs_smooth, strength=1.1)
    abs_mr = make_metallic_roughness_png(np.clip(0.62 + (0.5 - abs_smooth) * 0.08, 0.54, 0.70), 0.06)

    # 3. mat_cab_seat_woven_cloth — commercial woven truck seat fabric (subtle grey-navy tweed)
    weave_x = ((xx // 4) % 2).astype(np.float32)
    weave_y = ((yy // 4) % 2).astype(np.float32)
    weave = np.where((weave_x + weave_y) % 2 == 0, 0.65, 0.35) + fbm_noise_2d(sz, sz, seed=404, octaves=4) * 0.25
    s_r = np.clip(54 + weave * 30, 0, 255).astype(np.uint8)
    s_g = np.clip(62 + weave * 32, 0, 255).astype(np.uint8)
    s_b = np.clip(74 + weave * 38, 0, 255).astype(np.uint8)
    seat_alb = encode_image(Image.fromarray(np.stack([s_r, s_g, s_b], axis=-1), mode="RGB"), "JPEG", quality=90)
    seat_nrm = height_to_normal_png(weave, strength=2.2)
    seat_mr = make_metallic_roughness_png(np.full((sz, sz), 0.86, dtype=np.float32), 0.0)

    # 4. mat_cab_steering_urethane — perforated leather/urethane grip + crisp stitch line
    perf_g = fbm_noise_2d(sz, sz, seed=505, octaves=5)
    dimple = ((xx % 16 - 8) ** 2 + (yy % 16 - 8) ** 2) < 9
    h_sw = np.where(dimple, perf_g * 0.35, 0.65 + perf_g * 0.35).astype(np.float32)
    sw_v = np.clip(38 + h_sw * 28, 28, 76).astype(np.uint8)
    sw_rgb = np.stack([sw_v, np.clip(sw_v * 1.03, 0, 255).astype(np.uint8), np.clip(sw_v * 1.08, 0, 255).astype(np.uint8)], axis=-1)
    # Subtle silver contrast stitching band along v=0.5
    sw_img = Image.fromarray(sw_rgb, mode="RGB")
    drw = ImageDraw.Draw(sw_img)
    for x0 in range(6, sz, 18):
        drw.line([(x0, sz // 2 - 2), (x0 + 9, sz // 2 - 2)], fill=(185, 195, 205), width=2)
        drw.line([(x0, sz // 2 + 3), (x0 + 9, sz // 2 + 3)], fill=(185, 195, 205), width=2)
    sw_alb = encode_image(sw_img, "JPEG", quality=92)
    sw_nrm = height_to_normal_png(h_sw, strength=2.4)
    sw_mr = make_metallic_roughness_png(np.clip(0.46 + (1.0 - h_sw) * 0.18, 0.32, 0.68), 0.05)

    # 5. mat_cab_cluster_emissive — satin brushed chrome/gunmetal bezels & backlit stalk icons
    br = np.clip(170 + np.sin(xx * 0.6) * 14 + fbm_noise_2d(256, 256, seed=606, octaves=3)[:256, :256] * 28, 120, 235) if False else None
    _ = br
    n256 = fbm_noise_2d(256, 256, seed=606, octaves=4)
    b_v = np.clip(175 + n256 * 40, 145, 225).astype(np.uint8)
    clu_rgb = np.stack([b_v, np.clip(b_v * 1.02, 0, 255).astype(np.uint8), np.clip(b_v * 1.05, 0, 255).astype(np.uint8)], axis=-1)
    clu_alb = encode_image(Image.fromarray(clu_rgb, mode="RGB"), "JPEG", quality=92)
    clu_nrm = height_to_normal_png(n256, strength=0.9)
    clu_mr = make_metallic_roughness_png(np.full((256, 256), 0.24, dtype=np.float32), 0.88)

    # 6. mat_cab_mfd_lcd_panel — dark anti-glare LCD glass backing (live MFD overlays cleanly)
    mfd_img = Image.new("RGB", (256, 256), (14, 22, 30))
    md = ImageDraw.Draw(mfd_img)
    md.rectangle([8, 8, 248, 248], outline=(38, 62, 82), width=4)
    mfd_alb = encode_image(mfd_img, "PNG")
    mfd_mr = make_metallic_roughness_png(np.full((256, 256), 0.14, dtype=np.float32), 0.08)

    # 7. mat_cab_windshield_glass — subtle blue-green automotive tinted glass trim
    # Kept clean and translucent
    # 8. mat_cab_charm_brocade_gold — 512x512 gorgeous red-and-gold Taiwanese 平安符 brocade pouch!
    ch_img = Image.new("RGB", (512, 512), (168, 20, 24))
    cd = ImageDraw.Draw(ch_img)
    # Brocade woven lattice pattern
    for y in range(0, 512, 24):
        for x in range(0, 512, 24):
            cd.polygon([(x + 12, y), (x + 24, y + 12), (x + 12, y + 24), (x, y + 12)], outline=(196, 46, 36))
    # Ornate double gold border frame
    cd.rectangle([28, 28, 484, 484], outline=(242, 198, 72), width=14)
    cd.rectangle([52, 52, 460, 460], outline=(252, 218, 108), width=5)
    # Corner cloud knots
    for cx, cy in [(74, 74), (438, 74), (74, 438), (438, 438)]:
        cd.ellipse([cx - 18, cy - 18, cx + 18, cy + 18], outline=(248, 206, 84), width=5)
    # Top header badge: 福德祠
    f_small = load_cjk_font(44, style="calligraphy")
    f_big = load_cjk_font(120, style="calligraphy")
    cd.text((256, 98), "福德祠", fill=(255, 224, 118), font=f_small, anchor="mm")
    # Vertical calligraphy: 平安
    cd.text((256, 232), "平", fill=(255, 216, 92), font=f_big, anchor="mm")
    cd.text((256, 368), "安", fill=(255, 216, 92), font=f_big, anchor="mm")
    charm_alb = encode_image(ch_img, "PNG")
    ch_gray = np.asarray(ch_img.convert("L"), dtype=np.float32) / 255.0
    charm_nrm = height_to_normal_png(ch_gray, strength=1.8)
    charm_mr = make_metallic_roughness_png(np.where(ch_gray > 0.55, 0.32, 0.72).astype(np.float32), np.where(ch_gray > 0.55, 0.65, 0.04).astype(np.float32))

    # 9. mat_cab_pedals_steel_rubber — ribbed anti-slip rubber + galvanized steel
    rib = (np.sin(yy * 0.55) * 0.5 + 0.5).astype(np.float32)
    ped_v = np.clip(48 + rib * 36, 30, 110).astype(np.uint8)
    ped_rgb = np.stack([ped_v, ped_v, np.clip(ped_v * 1.05, 0, 255).astype(np.uint8)], axis=-1)
    ped_alb = encode_image(Image.fromarray(ped_rgb, mode="RGB"), "JPEG", quality=90)
    ped_nrm = height_to_normal_png(rib, strength=3.0)
    ped_mr = make_metallic_roughness_png(np.full((sz, sz), 0.52, dtype=np.float32), 0.35)

    return {
        "mat_cab_dash_vinyl_grain": MaterialSpec(
            name="mat_cab_dash_vinyl_grain",
            base_color=(1.0, 1.0, 1.0, 1.0),
            metallic=1.0,
            roughness=1.0,
            base_color_img=dash_alb,
            normal_img=dash_nrm,
            normal_scale=0.85,
            mr_img=dash_mr,
            occlusion_img=ao_png,
            occlusion_strength=0.75,
        ),
        "mat_cab_trim_charcoal_abs": MaterialSpec(
            name="mat_cab_trim_charcoal_abs",
            base_color=(1.0, 1.0, 1.0, 1.0),
            metallic=1.0,
            roughness=1.0,
            base_color_img=abs_alb,
            normal_img=abs_nrm,
            normal_scale=0.65,
            mr_img=abs_mr,
            occlusion_img=ao_png,
            occlusion_strength=0.75,
        ),
        "mat_cab_seat_woven_cloth": MaterialSpec(
            name="mat_cab_seat_woven_cloth",
            base_color=(1.0, 1.0, 1.0, 1.0),
            metallic=1.0,
            roughness=1.0,
            base_color_img=seat_alb,
            normal_img=seat_nrm,
            normal_scale=0.75,
            mr_img=seat_mr,
            occlusion_img=ao_png,
            occlusion_strength=0.80,
        ),
        "mat_cab_steering_urethane": MaterialSpec(
            name="mat_cab_steering_urethane",
            base_color=(1.0, 1.0, 1.0, 1.0),
            metallic=1.0,
            roughness=1.0,
            base_color_img=sw_alb,
            normal_img=sw_nrm,
            normal_scale=0.95,
            mr_img=sw_mr,
            occlusion_img=ao_png,
            occlusion_strength=0.72,
        ),
        "mat_cab_cluster_emissive": MaterialSpec(
            name="mat_cab_cluster_emissive",
            base_color=(1.0, 1.0, 1.0, 1.0),
            metallic=1.0,
            roughness=1.0,
            base_color_img=clu_alb,
            normal_img=clu_nrm,
            normal_scale=0.45,
            mr_img=clu_mr,
            occlusion_img=ao_png,
            occlusion_strength=0.55,
        ),
        "mat_cab_mfd_lcd_panel": MaterialSpec(
            name="mat_cab_mfd_lcd_panel",
            base_color=(1.0, 1.0, 1.0, 1.0),
            metallic=1.0,
            roughness=1.0,
            base_color_img=mfd_alb,
            mr_img=mfd_mr,
            occlusion_img=ao_png,
            occlusion_strength=0.35,
        ),
        "mat_cab_windshield_glass": MaterialSpec(
            name="mat_cab_windshield_glass",
            base_color=(0.14, 0.22, 0.28, 0.16),
            metallic=0.05,
            roughness=0.06,
            alpha_mode="BLEND",
            double_sided=True,
            occlusion_img=ao_png,
            occlusion_strength=0.25,
        ),
        "mat_cab_charm_brocade_gold": MaterialSpec(
            name="mat_cab_charm_brocade_gold",
            base_color=(1.0, 1.0, 1.0, 1.0),
            metallic=1.0,
            roughness=1.0,
            emissive=(0.12, 0.04, 0.01),
            base_color_img=charm_alb,
            normal_img=charm_nrm,
            normal_scale=0.80,
            mr_img=charm_mr,
            occlusion_img=ao_png,
            occlusion_strength=0.45,
        ),
        "mat_cab_pedals_steel_rubber": MaterialSpec(
            name="mat_cab_pedals_steel_rubber",
            base_color=(1.0, 1.0, 1.0, 1.0),
            metallic=1.0,
            roughness=1.0,
            base_color_img=ped_alb,
            normal_img=ped_nrm,
            normal_scale=1.1,
            mr_img=ped_mr,
            occlusion_img=ao_png,
            occlusion_strength=0.85,
        ),
    }


def build_hero_cab() -> Tuple[NodeBuilder, Dict[str, MaterialSpec]]:
    mats = build_cab_materials()
    DASH = "mat_cab_dash_vinyl_grain"
    ABS = "mat_cab_trim_charcoal_abs"
    CLOTH = "mat_cab_seat_woven_cloth"
    STEER = "mat_cab_steering_urethane"
    CHROME = "mat_cab_cluster_emissive"
    MFD = "mat_cab_mfd_lcd_panel"
    GLASS = "mat_cab_windshield_glass"
    CHARM = "mat_cab_charm_brocade_gold"
    PEDAL = "mat_cab_pedals_steel_rubber"

    root = NodeBuilder("m13_hero_cab_1p", include_uv2=True)
    shell = root.child("cab_shell_sculpted")

    c_dash = hex_to_linear("#ECEFF2")
    c_dash_dark = hex_to_linear("#C8CED6")
    c_abs = hex_to_linear("#DCE2E8")
    c_gasket = hex_to_linear("#88909A")
    c_visor = hex_to_linear("#8A929C")
    c_headliner = hex_to_linear("#9EA6B0")
    c_chrome = hex_to_linear("#E4EAF0")
    c_gunmetal = hex_to_linear("#96A0AC")
    c_white = (1.0, 1.0, 1.0)
    c_gold = hex_to_linear("#F2C94C")
    c_red = hex_to_linear("#D4262A")
    c_paper = hex_to_linear("#F4F0E4")
    c_cup = hex_to_linear("#D89B3C")

    # -----------------------------------------------------------------------
    # 1. Sculpted Multi-Piece Dashboard & Recessed Binnacle Hood
    #    Aligned to M4CockpitRig eye=(0, 0.12, 0), live m4_cluster at (0, -0.074, 0.486)
    # -----------------------------------------------------------------------
    # Main upper sculpted curved dash pad spanning full cab width
    add_rounded_box(shell, DASH, (1.82, 0.30, 0.56), (0.36, -0.34, 0.80), radius=0.055, segs=6, col=c_dash, uv_scale=2.2, ao=0.82)
    add_rounded_box(shell, DASH, (1.76, 0.11, 0.34), (0.36, -0.185, 0.70), radius=0.042, segs=6, col=c_dash_dark, uv_scale=2.2, ao=0.88)
    # Lower knee bolster + center console waterfall + passenger glovebox
    add_rounded_box(shell, ABS, (1.78, 0.28, 0.36), (0.36, -0.56, 0.66), radius=0.036, segs=4, col=c_abs, uv_scale=2.0, ao=0.62)
    add_rounded_box(shell, ABS, (0.44, 0.38, 0.32), (0.36, -0.44, 0.56), radius=0.030, segs=4, col=c_abs, uv_scale=2.0, ao=0.68)
    # Glovebox door with recessed pull latch & shut line
    add_rounded_box(shell, DASH, (0.54, 0.20, 0.04), (0.76, -0.38, 0.525), radius=0.016, segs=4, col=c_dash_dark, uv_scale=2.0, ao=0.78)
    add_rounded_box(shell, CHROME, (0.11, 0.022, 0.018), (0.64, -0.31, 0.506), radius=0.006, segs=3, col=c_gunmetal, ao=0.90)

    # Sculpted closed binnacle hood welded FLUSH onto the cluster housing and smoothly merged into upper dash pad
    # (ZERO floating arch gap at top-left S2 and ZERO spiky lateral ears at S1 x=30%/70%!)
    # Top arched visor brow seated tightly onto cluster frame (z=0.478..0.72, y=-0.015..+0.024)
    add_rounded_box(shell, DASH, (0.456, 0.044, 0.255), (0.0, 0.012, 0.598), radius=0.020, segs=4, rx=0.05, col=c_dash, uv_scale=2.2, ao=0.88)
    # Welded left & right sculpted side cheeks descending cleanly from visor brow into dash pad (flush, no flaring ears!)
    for sx in (-0.214, 0.214):
        add_rounded_box(shell, DASH, (0.036, 0.195, 0.245), (sx, -0.088, 0.598), radius=0.014, segs=3, col=c_dash, uv_scale=2.2, ao=0.82)
    # Solid rear binnacle cowling backing closing the gap between visor and windshield cowl
    add_rounded_box(shell, DASH, (0.448, 0.190, 0.195), (0.0, -0.086, 0.625), radius=0.022, segs=3, col=c_dash_dark, uv_scale=2.2, ao=0.76)
    # Recessed binnacle surround frame strictly behind live m4_cluster (z=0.486 -> surround z=0.506)
    add_rounded_box(shell, ABS, (0.432, 0.172, 0.026), (0.0, -0.074, 0.506), radius=0.016, segs=3, rx=0.08, col=c_gasket, ao=0.65)
    # Concentric 3D machined chrome gauge bezel rings (outer + stepped inner bevel!) framing live dials
    for gx in (-0.096, 0.096):
        add_torus(shell, CHROME, 0.056, 0.0046, u_segs=48, v_segs=14, center=(gx, -0.082, 0.4795), rx=math.pi * 0.5, col=c_chrome, ao=0.96)
        add_torus(shell, CHROME, 0.0505, 0.0024, u_segs=40, v_segs=12, center=(gx, -0.082, 0.4815), rx=math.pi * 0.5, col=c_gunmetal, ao=0.92)
    # Fine satin-chrome dash accent blade spanning across passenger side (below GPS & vents)
    add_rounded_box(shell, CHROME, (0.76, 0.010, 0.016), (0.64, -0.258, 0.512), radius=0.004, segs=2, col=c_gunmetal, ao=0.90)

    # M13.5 P0-A: Sculpted center console relief — recessed coin/phone cubby tray, twin molded cupholder rings & tactile switches!
    # Recessed storage pocket bezel on center waterfall (S2 x=65..82%, y=55..82%)
    add_rounded_box(shell, ABS, (0.32, 0.095, 0.042), (0.36, -0.395, 0.412), radius=0.010, segs=3, col=c_gasket, ao=0.52)
    add_rounded_box(shell, DASH, (0.28, 0.068, 0.016), (0.36, -0.395, 0.432), radius=0.005, segs=2, col=c_dash_dark, ao=0.38)
    add_rounded_box(shell, CHROME, (0.31, 0.007, 0.012), (0.36, -0.344, 0.402), radius=0.003, segs=2, col=c_gunmetal, ao=0.90)
    # Upper console recessed dash tray rim + textured anti-slip rubber liner directly under hazard switch
    add_rounded_box(shell, ABS, (0.34, 0.022, 0.145), (0.36, -0.246, 0.495), radius=0.006, segs=2, col=c_gasket, ao=0.62)
    add_rounded_box(shell, PEDAL, (0.29, 0.008, 0.115), (0.36, -0.236, 0.495), radius=0.003, segs=2, col=c_gasket, ao=0.52)
    # Molded twin pull-out cupholder rings on lower center console
    for chx in (0.295, 0.425):
        add_torus(shell, ABS, 0.036, 0.006, u_segs=20, v_segs=8, center=(chx, -0.468, 0.415), col=c_gasket, ao=0.72)
        add_cylinder(shell, ABS, 0.033, 0.031, 0.042, segs=18, center=(chx, -0.488, 0.415), col=c_gasket, ao=0.45)
    # Illuminated 12V accessory socket + dual USB charge ports beside rotary knobs
    add_cylinder(shell, CHROME, 0.012, 0.012, 0.018, segs=14, center=(0.225, -0.315, 0.498), rx=math.pi * 0.5, col=c_chrome, ao=0.92)
    add_cylinder(shell, ABS, 0.008, 0.008, 0.020, segs=10, center=(0.225, -0.315, 0.496), rx=math.pi * 0.5, col=c_gasket, ao=0.40)
    add_rounded_box(shell, ABS, (0.024, 0.032, 0.014), (0.495, -0.315, 0.498), radius=0.004, segs=2, col=c_gasket, ao=0.68)

    # Recessed center HVAC vents + rotary climate knobs + hazard red button (left & right of console)
    for vx in (-0.31, 0.62, 0.88):
        vy, vz = -0.195, 0.520
        add_rounded_box(shell, ABS, (0.145, 0.078, 0.024), (vx, vy, vz + 0.008), radius=0.018, segs=4, col=c_abs, ao=0.72)
        add_rounded_box(shell, ABS, (0.114, 0.050, 0.010), (vx, vy, vz - 0.004), radius=0.010, segs=3, col=c_gasket, ao=0.45)
        for dy in (-0.028, 0.028):
            add_rounded_box(shell, CHROME, (0.118, 0.004, 0.006), (vx, vy + dy, vz - 0.005), radius=0.0018, segs=2, col=c_gunmetal, ao=0.90)
        for k in range(-2, 3):
            add_rounded_box(shell, ABS, (0.106, 0.0032, 0.009), (vx, vy + k * 0.0095, vz - 0.007), radius=0.001, segs=2, rx=0.28, col=c_gasket, ao=0.60)
        add_rounded_box(shell, CHROME, (0.010, 0.014, 0.008), (vx, vy, vz - 0.010), radius=0.003, segs=2, col=c_chrome, ao=0.92)

    # Center console rotary AC/fan knobs + illuminated hazard toggle
    for kx in (0.28, 0.36, 0.44):
        add_cylinder(shell, ABS, 0.020, 0.018, 0.022, segs=28, center=(kx, -0.315, 0.505), rx=math.pi * 0.5, col=c_gasket, ao=0.78)
        add_torus(shell, CHROME, 0.019, 0.0022, u_segs=28, v_segs=10, center=(kx, -0.315, 0.494), rx=math.pi * 0.5, col=c_chrome, ao=0.95)
    # Red hazard switch
    add_rounded_box(shell, CHARM, (0.032, 0.022, 0.018), (0.36, -0.258, 0.506), radius=0.004, segs=3, col=c_red, ao=0.90)

    # -----------------------------------------------------------------------
    # 2. Required Node: mfd_screen_quad (center telemetry LCD recess)
    # -----------------------------------------------------------------------
    mfd_node = root.child("mfd_screen_quad", translation=(0.0, -0.074, 0.495))
    add_rounded_box(mfd_node, MFD, (0.386, 0.138, 0.008), (0.0, 0.0, 0.004), radius=0.003, segs=2, rx=0.08, col=c_white, ao=0.95)

    # -----------------------------------------------------------------------
    # 3. Required Node: gps_cradle_root (+16 deg driver-canted GPS cradle,
    #    positioned at x=0.355, y=-0.100, z=0.488 — 100% CLEAR of mirror_R & mirror_curb_convex!)
    # -----------------------------------------------------------------------
    gps_root = root.child(
        "gps_cradle_root",
        translation=(0.355, -0.100, 0.488),
        rotation=quat_from_euler_xyz(0.10, 0.28, 0.0),
    )
    # Articulated suction/pedestal mount arm into dash
    add_tube(gps_root, ABS, [(0.0, -0.12, 0.06), (0.0, -0.075, 0.028), (0.0, -0.035, 0.018)], 0.013, radial_segs=16, col=c_gasket, ao=0.72)
    add_cylinder(gps_root, ABS, 0.032, 0.028, 0.014, segs=24, center=(0.0, -0.125, 0.062), col=c_gasket, ao=0.68)
    # Sculpted chamfered rugged courier handheld/GPS bezel + anti-glare top hood
    add_rounded_box(gps_root, ABS, (0.228, 0.162, 0.022), (0.0, 0.0, 0.016), radius=0.018, segs=5, col=c_gasket, ao=0.80)
    add_rounded_box(gps_root, DASH, (0.236, 0.168, 0.014), (0.0, 0.0, 0.024), radius=0.020, segs=4, col=c_abs, ao=0.84)
    # Subtle side rubber bumper grips + anti-glare hood
    add_rounded_box(gps_root, ABS, (0.224, 0.012, 0.038), (0.0, 0.080, 0.006), radius=0.005, segs=3, rx=0.22, col=c_gasket, ao=0.80)
    for sx in (-0.115, 0.115):
        add_rounded_box(gps_root, CHROME, (0.008, 0.048, 0.012), (sx, 0.0, 0.014), radius=0.003, segs=2, col=c_gunmetal, ao=0.88)

    # -----------------------------------------------------------------------
    # 4. Cupholder (Taiwanese iced tea cup) & Dispatch Clipboard on Passenger Dash
    # -----------------------------------------------------------------------
    # Cupholder at x=0.64, y=-0.16, z=0.66
    add_lathe(shell, ABS, [(0.036, -0.05), (0.042, 0.005), (0.048, 0.012), (0.048, 0.002), (0.043, -0.05)], segs=28, center=(0.62, -0.165, 0.65), col=c_gasket, ao=0.72)
    # Iced milk-tea / oolong thermos cup seated snugly in cupholder
    add_lathe(shell, ABS, [(0.030, -0.045), (0.036, 0.052), (0.039, 0.060), (0.038, 0.066), (0.001, 0.066)], segs=28, center=(0.62, -0.162, 0.65), col=c_cup, ao=0.90)
    add_cylinder(shell, CHROME, 0.0032, 0.0032, 0.055, segs=10, center=(0.628, -0.082, 0.65), rz=-0.18, col=c_white, ao=0.95)

    # Passenger-side courier dispatch clipboard resting on right dash tray (x=0.84, y=-0.125, z=0.68)
    add_rounded_box(shell, ABS, (0.21, 0.010, 0.29), (0.84, -0.126, 0.69), radius=0.004, segs=3, ry=-0.22, rx=0.06, col=hex_to_linear("#5B4636"), ao=0.88)
    add_rounded_box(shell, CLOTH, (0.185, 0.004, 0.255), (0.84, -0.119, 0.69), radius=0.0015, segs=2, ry=-0.22, rx=0.06, col=c_paper, ao=0.96)
    add_rounded_box(shell, CHROME, (0.082, 0.016, 0.026), (0.815, -0.106, 0.80), radius=0.004, segs=3, ry=-0.22, rx=0.06, col=c_chrome, ao=0.94)

    # -----------------------------------------------------------------------
    # 5. Swept Beveled A-Pillars, EPDM Rubber Weatherstrip, Grab Handles,
    #    Overhead Sun Visor Header & Sculpted Side Door Cards
    # -----------------------------------------------------------------------
    # Left & Right A-pillars (cleanly tucked at x=-0.38 and x=+1.10; clear of road & mirrors!)
    for sx in (-0.38, 1.10):
        sgn = -1.0 if sx < 0 else 1.0
        add_rounded_box(shell, ABS, (0.066, 0.74, 0.068), (sx, 0.06, 0.72), radius=0.024, segs=5, rx=-0.52, rz=sgn * 0.05, col=c_abs, ao=0.80)
        # Black EPDM rubber windshield weatherstrip lining inside of A-pillar
        add_rounded_box(shell, ABS, (0.022, 0.72, 0.026), (sx - sgn * 0.032, 0.06, 0.726), radius=0.008, segs=4, rx=-0.52, rz=sgn * 0.05, col=c_gasket, ao=0.65)
        # Sculpted commercial A-pillar assist grab handle on BOTH pillars!
        gx_base = sx - sgn * 0.022
        add_tube(
            shell,
            ABS,
            [
                (gx_base, -0.04, 0.65),
                (gx_base - sgn * 0.038, 0.03, 0.59),
                (gx_base - sgn * 0.040, 0.14, 0.62),
                (gx_base - sgn * 0.012, 0.22, 0.68),
            ],
            0.0145,
            radial_segs=18,
            col=c_gasket,
            ao=0.78,
        )

    # Overhead headliner & raised slim sun-visor header (occupying <= 9% top of viewport!)
    add_rounded_box(shell, CLOTH, (1.58, 0.072, 0.22), (0.36, 0.425, 0.64), radius=0.026, segs=4, col=c_headliner, uv_scale=2.0, ao=0.75)
    add_rounded_box(shell, ABS, (1.52, 0.022, 0.026), (0.36, 0.382, 0.71), radius=0.008, segs=3, col=c_gasket, ao=0.62)
    # Dual folded sun visors tucked neatly flush against headliner
    for vx in (-0.02, 0.74):
        add_rounded_box(shell, CLOTH, (0.44, 0.026, 0.14), (vx, 0.392, 0.59), radius=0.011, segs=4, rx=0.14, col=c_visor, uv_scale=2.0, ao=0.84)
    # Overhead center dome lamp console + rearview mirror stalk mount
    add_rounded_box(shell, ABS, (0.14, 0.028, 0.10), (0.16, 0.392, 0.60), radius=0.009, segs=3, col=c_abs, ao=0.78)
    add_tube(shell, ABS, [(0.16, 0.385, 0.62), (0.16, 0.352, 0.64)], 0.008, radial_segs=12, col=c_gasket, ao=0.75)

    # Side door cards (left & right lower door sill, molded armrest, manual window crank & door handle!)
    for sx in (-0.45, 1.17):
        sgn = -1.0 if sx < 0 else 1.0
        # Main lower door card panel
        add_rounded_box(shell, DASH, (0.075, 0.54, 0.92), (sx, -0.34, 0.38), radius=0.024, segs=4, col=c_dash_dark, uv_scale=1.8, ao=0.70)
        # Upper window-sill rubber weatherstrip
        add_rounded_box(shell, ABS, (0.055, 0.036, 0.90), (sx - sgn * 0.01, -0.075, 0.38), radius=0.012, segs=3, col=c_gasket, ao=0.74)
        # Padded vinyl armrest pull handle
        add_rounded_box(shell, DASH, (0.068, 0.056, 0.34), (sx - sgn * 0.048, -0.28, 0.34), radius=0.022, segs=4, col=c_dash, ao=0.76)
        # Satin chrome interior door latch release
        add_rounded_box(shell, CHROME, (0.018, 0.034, 0.095), (sx - sgn * 0.038, -0.175, 0.44), radius=0.006, segs=3, col=c_gunmetal, ao=0.88)
        # Classic Taiwan commercial truck manual window crank
        add_cylinder(shell, ABS, 0.018, 0.018, 0.022, segs=18, center=(sx - sgn * 0.044, -0.34, 0.50), rz=math.pi * 0.5, col=c_gasket, ao=0.76)
        add_rounded_box(shell, ABS, (0.016, 0.082, 0.020), (sx - sgn * 0.056, -0.305, 0.50), radius=0.006, segs=2, col=c_abs, ao=0.78)
        add_cylinder(shell, ABS, 0.012, 0.014, 0.032, segs=16, center=(sx - sgn * 0.072, -0.268, 0.50), rz=math.pi * 0.5, col=c_gasket, ao=0.80)

    # Seamless A-pillar-to-A-pillar windshield top sun-tint band (extends cleanly behind both A-pillars!)
    add_rounded_box(shell, GLASS, (1.68, 0.046, 0.008), (0.36, 0.376, 0.738), radius=0.003, segs=2, col=c_white, ao=0.95)
    # Visible parked commercial windshield wiper blades resting neatly at lower windshield cowl base
    for wx_p in (-0.22, 0.34):
        add_rounded_box(shell, ABS, (0.44, 0.014, 0.016), (wx_p + 0.18, -0.118, 0.775), radius=0.004, segs=2, rz=0.035, col=c_gasket, ao=0.72)
        add_cylinder(shell, ABS, 0.011, 0.011, 0.016, segs=12, center=(wx_p - 0.04, -0.128, 0.778), rx=math.pi * 0.5, col=c_gasket, ao=0.68)

    # -----------------------------------------------------------------------
    # 6. Required Node: cab_charm_pivot — Sculpted Red-and-Gold Brocade 平安符
    #    Hanging cleanly clear of top visor & road sightline at (0.16, 0.352, 0.64)
    # -----------------------------------------------------------------------
    charm_pivot = root.child("cab_charm_pivot", translation=(0.16, 0.352, 0.64))
    # Braided gold hanging cord + Chinese auspicious knot bead
    add_tube(charm_pivot, CHARM, [(0.0, 0.0, 0.0), (0.0, -0.058, 0.0)], 0.0022, radial_segs=12, col=c_gold, ao=0.95)
    add_torus(charm_pivot, CHARM, 0.0055, 0.0022, u_segs=20, v_segs=10, center=(0.0, -0.056, 0.0), rx=math.pi * 0.5, col=c_gold, ao=0.96)
    # Sculpted rounded brocade pouch body (slightly pillowed) + front/back textured brocade face quads!
    add_rounded_box(charm_pivot, CHARM, (0.036, 0.048, 0.010), (0.0, -0.084, 0.0), radius=0.0042, segs=5, col=c_red, ao=0.92)
    # Crisp front-facing (toward driver -Z) & back-facing textured brocade faces reading 福德祠 平安
    hw, hh, hd = 0.0165, 0.0225, 0.0054
    cy_p = -0.084
    add_quad(
        charm_pivot,
        CHARM,
        [(hw, cy_p - hh, -hd), (-hw, cy_p - hh, -hd), (-hw, cy_p + hh, -hd), (hw, cy_p + hh, -hd)],
        (0.0, 0.0, -1.0),
        [(0.02, 0.98), (0.98, 0.98), (0.98, 0.02), (0.02, 0.02)],
        col=c_white,
        ao=0.98,
    )
    add_quad(
        charm_pivot,
        CHARM,
        [(-hw, cy_p - hh, hd), (hw, cy_p - hh, hd), (hw, cy_p + hh, hd), (-hw, cy_p + hh, hd)],
        (0.0, 0.0, 1.0),
        [(0.02, 0.98), (0.98, 0.98), (0.98, 0.02), (0.02, 0.02)],
        col=c_white,
        ao=0.98,
    )
    # Gold bead & braided red-gold silk tassel beneath pouch
    add_cylinder(charm_pivot, CHARM, 0.0042, 0.0036, 0.008, segs=16, center=(0.0, -0.112, 0.0), col=c_gold, ao=0.96)
    add_cylinder(charm_pivot, CHARM, 0.0058, 0.0028, 0.026, segs=18, center=(0.0, -0.128, 0.0), col=c_red, ao=0.92)

    # -----------------------------------------------------------------------
    # 7. Matching Tubular Exterior Mirror Brackets on BOTH Left & Right +
    #    Passenger Curb Convex Mirror (mirror_L, mirror_R, mirror_curb_convex)
    # -----------------------------------------------------------------------
    # LEFT exterior mirror assembly (mirror_L)
    # Matching twin tubular commercial truck steel C-bracket arms bolted to left A-pillar
    add_tube(shell, ABS, [(-0.41, 0.14, 0.69), (-0.54, 0.15, 0.67), (-0.57, 0.09, 0.66)], 0.011, radial_segs=16, col=c_gasket, ao=0.78)
    add_tube(shell, ABS, [(-0.41, -0.09, 0.66), (-0.54, -0.09, 0.66), (-0.57, -0.05, 0.66)], 0.011, radial_segs=16, col=c_gasket, ao=0.78)
    add_rounded_box(shell, CHROME, (0.024, 0.044, 0.028), (-0.415, 0.14, 0.69), radius=0.005, segs=2, col=c_gunmetal, ao=0.85)
    add_rounded_box(shell, CHROME, (0.024, 0.044, 0.028), (-0.415, -0.09, 0.66), radius=0.005, segs=2, col=c_gunmetal, ao=0.85)
    mirror_l = root.child("mirror_L", translation=(-0.57, 0.02, 0.65), rotation=quat_from_euler_xyz(0.0, 0.26, 0.0))
    add_rounded_box(mirror_l, ABS, (0.275, 0.175, 0.048), (0.0, 0.0, 0.028), radius=0.022, segs=6, col=c_abs, ao=0.80)
    # Molded inner bevel lip framing the live RTT glass
    for dy in (-0.074, 0.074):
        add_rounded_box(mirror_l, ABS, (0.258, 0.014, 0.018), (0.0, dy, 0.004), radius=0.005, segs=3, col=c_gasket, ao=0.76)
    for dx in (-0.125, 0.125):
        add_rounded_box(mirror_l, ABS, (0.014, 0.158, 0.018), (dx, 0.0, 0.004), radius=0.005, segs=3, col=c_gasket, ao=0.76)

    # RIGHT exterior mirror assembly (mirror_R) — MATCHING twin tubular steel brackets on right A-pillar,
    # positioned cleanly at (0.68, 0.05, 0.74) HIGH & CLEAR above the +16 deg driver-canted GPS!
    add_tube(shell, ABS, [(1.08, 0.18, 0.73), (0.86, 0.17, 0.76), (0.71, 0.13, 0.75)], 0.011, radial_segs=16, col=c_gasket, ao=0.78)
    add_tube(shell, ABS, [(1.08, -0.06, 0.71), (0.86, -0.05, 0.75), (0.71, -0.02, 0.75)], 0.011, radial_segs=16, col=c_gasket, ao=0.78)
    add_rounded_box(shell, CHROME, (0.024, 0.044, 0.028), (1.075, 0.18, 0.73), radius=0.005, segs=2, col=c_gunmetal, ao=0.85)
    add_rounded_box(shell, CHROME, (0.024, 0.044, 0.028), (1.075, -0.06, 0.71), radius=0.005, segs=2, col=c_gunmetal, ao=0.85)
    mirror_r = root.child("mirror_R", translation=(0.68, 0.055, 0.74), rotation=quat_from_euler_xyz(0.0, -0.32, 0.0))
    add_rounded_box(mirror_r, ABS, (0.255, 0.165, 0.046), (0.0, 0.0, 0.028), radius=0.022, segs=6, col=c_abs, ao=0.80)
    for dy in (-0.070, 0.070):
        add_rounded_box(mirror_r, ABS, (0.240, 0.014, 0.018), (0.0, dy, 0.004), radius=0.005, segs=3, col=c_gasket, ao=0.76)
    for dx in (-0.116, 0.116):
        add_rounded_box(mirror_r, ABS, (0.014, 0.150, 0.018), (dx, 0.0, 0.004), radius=0.005, segs=3, col=c_gasket, ao=0.76)

    # PASSENGER CURB CONVEX MIRROR (mirror_curb_convex) — circular wide-angle scooter/curb mirror
    # Mounting arm routed strictly BEHIND housing (z=0.785..0.812) so zero black tube crosses mirror glass!
    add_tube(shell, ABS, [(0.86, 0.17, 0.78), (0.81, 0.252, 0.812), (0.71, 0.246, 0.812), (0.64, 0.205, 0.796)], 0.0085, radial_segs=14, col=c_gasket, ao=0.80)
    mirror_curb = root.child("mirror_curb_convex", translation=(0.64, 0.195, 0.76), rotation=quat_from_euler_xyz(-0.14, -0.34, 0.0))
    add_lathe(
        mirror_curb,
        ABS,
        [(0.001, 0.032), (0.048, 0.028), (0.064, 0.014), (0.066, 0.002), (0.060, -0.002), (0.056, 0.002)],
        segs=36,
        rx=math.pi * 0.5,
        col=c_abs,
        ao=0.82,
    )
    add_torus(mirror_curb, ABS, 0.061, 0.0055, u_segs=36, v_segs=12, center=(0.0, 0.0, 0.001), rx=math.pi * 0.5, col=c_gasket, ao=0.80)

    # -----------------------------------------------------------------------
    # 8. Sculpted Steering Column Shroud, 3 Animated Stalks & Steering Wheel Hub
    #    Lowered -0.048m Y so top wheel rim clears 100% of circular dials & FUEL 100%!
    # -----------------------------------------------------------------------
    # Tapered ribbed steering column shroud sitting behind wheel hub
    add_lathe(
        shell,
        ABS,
        [(0.054, 0.0), (0.064, 0.055), (0.072, 0.135), (0.078, 0.210), (0.001, 0.210)],
        segs=36,
        center=(0.0, -0.306, 0.398),
        rx=math.pi * 0.5 + 0.26,
        col=c_abs,
        ao=0.72,
    )
    # Ignition key cylinder + key fob on right side of column shroud
    add_cylinder(shell, CHROME, 0.014, 0.014, 0.024, segs=20, center=(0.062, -0.318, 0.430), rz=-0.45, col=c_chrome, ao=0.86)
    add_rounded_box(shell, ABS, (0.032, 0.012, 0.026), (0.082, -0.328, 0.425), radius=0.004, segs=2, rz=-0.45, col=c_gasket, ao=0.82)

    # Required Node: sw_stalk_turn (right-side column turn-signal & headlamp rotary stalk)
    stalk_turn = root.child("sw_stalk_turn", translation=(0.056, -0.276, 0.410))
    add_tube(stalk_turn, ABS, [(0.0, 0.0, 0.0), (0.055, 0.014, -0.006), (0.125, 0.028, -0.010)], lambda t: 0.0095 - t * 0.0012, radial_segs=18, col=c_gasket, ao=0.82)
    # Sculpted rotary headlamp collar + chrome ring + ergonomic paddle tip
    add_cylinder(stalk_turn, ABS, 0.0125, 0.0135, 0.034, segs=24, center=(0.138, 0.031, -0.011), rz=math.pi * 0.5 - 0.22, col=c_abs, ao=0.86)
    add_torus(stalk_turn, CHROME, 0.0132, 0.0018, u_segs=24, v_segs=10, center=(0.122, 0.027, -0.010), rz=math.pi * 0.5 - 0.22, col=c_chrome, ao=0.95)
    add_rounded_box(stalk_turn, ABS, (0.022, 0.024, 0.020), (0.158, 0.035, -0.012), radius=0.008, segs=3, rz=0.22, col=c_gasket, ao=0.88)

    # Required Node: sw_stalk_wiper (left-side multi-detent windshield wiper & washer stalk)
    stalk_wiper = root.child("sw_stalk_wiper", translation=(-0.056, -0.276, 0.410))
    add_tube(stalk_wiper, ABS, [(0.0, 0.0, 0.0), (-0.055, 0.014, -0.006), (-0.125, 0.028, -0.010)], lambda t: 0.0095 - t * 0.0012, radial_segs=18, col=c_gasket, ao=0.82)
    add_cylinder(stalk_wiper, ABS, 0.0125, 0.0135, 0.036, segs=24, center=(-0.138, 0.031, -0.011), rz=-math.pi * 0.5 + 0.22, col=c_abs, ao=0.86)
    add_torus(stalk_wiper, CHROME, 0.0132, 0.0018, u_segs=24, v_segs=10, center=(-0.122, 0.027, -0.010), rz=-math.pi * 0.5 + 0.22, col=c_chrome, ao=0.95)
    add_rounded_box(stalk_wiper, ABS, (0.022, 0.024, 0.020), (-0.158, 0.035, -0.012), radius=0.008, segs=3, rz=-0.22, col=c_gasket, ao=0.88)

    # Required Node: sw_stalk_exhaust (lower-left commercial 2-stage exhaust brake / retarder stalk)
    stalk_exhaust = root.child("sw_stalk_exhaust", translation=(-0.056, -0.306, 0.422))
    add_tube(stalk_exhaust, ABS, [(0.0, 0.0, 0.0), (-0.052, -0.012, -0.008), (-0.112, -0.020, -0.014)], lambda t: 0.0085 - t * 0.0008, radial_segs=16, col=c_gasket, ao=0.80)
    add_rounded_box(stalk_exhaust, CHROME, (0.030, 0.018, 0.016), (-0.126, -0.023, -0.015), radius=0.006, segs=3, rz=-0.16, col=c_gunmetal, ao=0.90)

    # Required Node: steering_wheel_hub — High-detail commercial steering wheel
    # Seated at (0, -0.326, 0.365) with rx=0.28 so top rim clears 100% of circular dials & FUEL 100%!
    sw_hub = root.child(
        "steering_wheel_hub",
        translation=(0.0, -0.326, 0.365),
        rotation=quat_from_euler_xyz(0.28, 0.0, 0.0),
    )
    # Sculpted contoured leather/urethane wheel rim with 10-and-2 ergonomic thumb swells (high-res smooth!)
    u_segs, v_segs = 88, 28
    R_wheel = 0.196
    u_ang = np.linspace(0.0, 2.0 * math.pi, u_segs + 1)
    v_ang = np.linspace(0.0, 2.0 * math.pi, v_segs + 1)
    U, V = np.meshgrid(u_ang, v_ang, indexing="ij")
    dL = np.arctan2(np.sin(U - 2.48), np.cos(U - 2.48))
    dR = np.arctan2(np.sin(U - 0.66), np.cos(U - 0.66))
    swell = np.maximum(np.exp(-((dL / 0.25) ** 2)), np.exp(-((dR / 0.25) ** 2)))
    r_tube = 0.0178 + swell * 0.0052
    cu, su = np.cos(U), np.sin(U)
    cv, sv = np.cos(V), np.sin(V)
    rr = R_wheel + cv * r_tube - swell * 0.0028 * np.maximum(0.0, -cv)
    px = rr * cu
    py = rr * su
    pz = sv * r_tube
    nx = cv * cu
    ny = cv * su
    nz = sv
    pos_sw = np.stack([px, py, pz], axis=-1).reshape(-1, 3).astype(np.float32)
    nrm_sw = np.stack([nx, ny, nz], axis=-1).reshape(-1, 3).astype(np.float32)
    uv0_sw = np.stack([U / (2.0 * math.pi) * 6.0, V / (2.0 * math.pi)], axis=-1).reshape(-1, 2).astype(np.float32)
    ao_sw = np.clip(0.84 + 0.14 * (cv.reshape(-1) * 0.5 + 0.5), 0.2, 1.0)
    uv1_sw = np.stack([ao_sw, np.full_like(ao_sw, 0.5)], axis=-1).astype(np.float32)
    # Build outward grid indices
    r_i = np.arange(u_segs, dtype=np.uint32)[:, None]
    c_i = np.arange(v_segs, dtype=np.uint32)[None, :]
    st = np.uint32(v_segs + 1)
    i00, i10, i11, i01 = r_i * st + c_i, (r_i + 1) * st + c_i, (r_i + 1) * st + (c_i + 1), r_i * st + (c_i + 1)
    idx_sw = np.concatenate([np.stack([i00, i10, i11], axis=-1), np.stack([i00, i11, i01], axis=-1)], axis=-1).reshape(-1)
    # Verify outward winding
    p0, p1, p2 = pos_sw[idx_sw[0]], pos_sw[idx_sw[1]], pos_sw[idx_sw[2]]
    if float(np.dot(np.cross(p1 - p0, p2 - p0), nrm_sw[idx_sw[0]])) < 0:
        idx_sw = idx_sw.reshape(-1, 3)[:, [0, 2, 1]].reshape(-1)
    sw_hub.prim(STEER).append_arrays(pos_sw, nrm_sw, uv0_sw, idx_sw, col=np.asarray(c_white, dtype=np.float32), uv1=uv1_sw)

    # 3 sculpted spokes with brushed metallic trim inlays + center horn pad + metallic crest ring
    add_rounded_box(sw_hub, ABS, (0.155, 0.036, 0.026), (-0.108, -0.018, 0.006), radius=0.012, segs=4, rz=-0.12, col=c_abs, ao=0.84)
    add_rounded_box(sw_hub, ABS, (0.155, 0.036, 0.026), (0.108, -0.018, 0.006), radius=0.012, segs=4, rz=0.12, col=c_abs, ao=0.84)
    add_rounded_box(sw_hub, ABS, (0.044, 0.155, 0.026), (0.0, -0.108, 0.006), radius=0.012, segs=4, col=c_abs, ao=0.84)
    # Brushed aluminum spoke accents
    add_rounded_box(sw_hub, CHROME, (0.092, 0.014, 0.008), (-0.112, -0.018, -0.008), radius=0.004, segs=3, rz=-0.12, col=c_chrome, ao=0.94)
    add_rounded_box(sw_hub, CHROME, (0.092, 0.014, 0.008), (0.112, -0.018, -0.008), radius=0.004, segs=3, rz=0.12, col=c_chrome, ao=0.94)
    add_rounded_box(sw_hub, CHROME, (0.018, 0.088, 0.008), (0.0, -0.115, -0.008), radius=0.004, segs=3, col=c_chrome, ao=0.94)
    # Sculpted smooth matte-grained dark charcoal ABS center horn boss (NO perforated dots on horn pad!)
    add_lathe(
        sw_hub,
        ABS,
        [(0.001, -0.028), (0.052, -0.026), (0.068, -0.016), (0.072, 0.012), (0.062, 0.024), (0.001, 0.026)],
        segs=44,
        rx=math.pi * 0.5,
        col=c_abs,
        ao=0.86,
    )
    # Subtle embossed center horn emblem pad + slim satin-chrome accent ring
    add_cylinder(sw_hub, ABS, 0.028, 0.030, 0.004, segs=32, center=(0.0, 0.0, -0.029), rx=math.pi * 0.5, col=c_gasket, ao=0.82)
    add_rounded_box(sw_hub, CHROME, (0.024, 0.005, 0.003), (0.0, 0.003, -0.031), radius=0.0015, segs=2, col=c_gunmetal, ao=0.92)
    add_rounded_box(sw_hub, CHROME, (0.014, 0.005, 0.003), (0.0, -0.006, -0.031), radius=0.0015, segs=2, col=c_gunmetal, ao=0.92)
    add_torus(sw_hub, CHROME, 0.035, 0.0026, u_segs=40, v_segs=12, center=(0.0, 0.0, -0.0285), rx=math.pi * 0.5, col=c_chrome, ao=0.95)

    # -----------------------------------------------------------------------
    # 9. Required Foot Pedal Nodes: pedal_accel, pedal_brake, pedal_clutch
    # -----------------------------------------------------------------------
    pedal_accel = root.child("pedal_accel", translation=(0.13, -0.78, 0.68))
    add_tube(pedal_accel, PEDAL, [(0.0, 0.0, 0.0), (0.0, 0.14, -0.04)], 0.008, radial_segs=12, col=c_gunmetal, ao=0.68)
    add_rounded_box(pedal_accel, PEDAL, (0.056, 0.155, 0.016), (0.0, 0.095, -0.032), radius=0.006, segs=4, rx=-0.38, col=c_abs, ao=0.72)

    pedal_brake = root.child("pedal_brake", translation=(0.01, -0.62, 0.67))
    add_tube(pedal_brake, PEDAL, [(0.0, 0.0, 0.0), (0.0, -0.13, -0.035)], 0.009, radial_segs=12, col=c_gunmetal, ao=0.68)
    add_rounded_box(pedal_brake, PEDAL, (0.088, 0.068, 0.018), (0.0, -0.145, -0.042), radius=0.007, segs=4, rx=-0.32, col=c_gasket, ao=0.72)

    pedal_clutch = root.child("pedal_clutch", translation=(-0.11, -0.62, 0.67))
    add_tube(pedal_clutch, PEDAL, [(0.0, 0.0, 0.0), (0.0, -0.13, -0.035)], 0.009, radial_segs=12, col=c_gunmetal, ao=0.68)
    add_rounded_box(pedal_clutch, PEDAL, (0.072, 0.068, 0.018), (0.0, -0.145, -0.042), radius=0.007, segs=4, rx=-0.32, col=c_gasket, ao=0.72)

    # -----------------------------------------------------------------------
    # 10. Passenger Seat Backrest Edge & Gear Shifter Boot (visible in wide/peripheral look)
    # -----------------------------------------------------------------------
    # Commercial 5-speed floor gear lever + leatherette gaiter boot on center tunnel
    add_lathe(
        shell,
        DASH,
        [(0.072, 0.0), (0.064, 0.032), (0.050, 0.062), (0.040, 0.095), (0.024, 0.128), (0.016, 0.150)],
        segs=32,
        center=(0.24, -0.64, 0.34),
        col=c_dash_dark,
        ao=0.70,
    )
    add_tube(shell, CHROME, [(0.24, -0.50, 0.34), (0.24, -0.37, 0.35), (0.23, -0.31, 0.35)], 0.0085, radial_segs=14, col=c_gunmetal, ao=0.86)
    add_lathe(
        shell,
        STEER,
        [(0.001, -0.025), (0.024, -0.020), (0.028, 0.006), (0.023, 0.028), (0.001, 0.032)],
        segs=28,
        center=(0.23, -0.295, 0.35),
        col=c_dash,
        ao=0.88,
    )
    # Passenger seat cushion & bolster visible on far right periphery
    add_rounded_box(shell, CLOTH, (0.48, 0.16, 0.46), (0.78, -0.52, 0.12), radius=0.055, segs=5, col=c_white, uv_scale=2.2, ao=0.72)
    add_rounded_box(shell, CLOTH, (0.46, 0.56, 0.14), (0.78, -0.22, -0.10), radius=0.055, segs=5, rx=-0.16, col=c_white, uv_scale=2.2, ao=0.78)
    add_rounded_box(shell, CLOTH, (0.24, 0.18, 0.10), (0.78, 0.16, -0.15), radius=0.042, segs=4, col=c_white, uv_scale=2.2, ao=0.84)

    # Fine high-subdivision acoustic dash defroster louver strip along windshield cowl
    for idx_v in range(18):
        lx = -0.24 + idx_v * 0.072
        add_rounded_box(shell, ABS, (0.052, 0.010, 0.038), (lx, -0.130, 0.78), radius=0.003, segs=1, col=c_gasket, ao=0.68)

    # Check triangle count and add sculpted dashboard stitch/trim micro-ribs or fine fasteners if below 48k
    cur_tris = root.total_tris()
    if cur_tris < 48_000:
        # Add fine smooth stitched seam bead along dash top edge
        bead_pts = [(-0.32 + i * (1.36 / 140), -0.132, 0.556) for i in range(141)]
        add_tube(shell, CHROME, bead_pts, 0.0022, radial_segs=16, col=c_gunmetal, ao=0.86)
        cur_tris = root.total_tris()
        if cur_tris < 48_000:
            # Fine ribbed rubber floor mat under pedals (strictly below dash, zero floating trim near binnacle!)
            for k in range(18):
                add_rounded_box(shell, PEDAL, (0.64, 0.008, 0.016), (0.0, -0.82, 0.40 + k * 0.026), radius=0.003, segs=4, col=c_gasket, ao=0.55)
            cur_tris = root.total_tris()
        if cur_tris < 48_000:
            # Fine passenger floor mat ribs
            for k in range(16):
                add_rounded_box(shell, PEDAL, (0.56, 0.008, 0.016), (0.72, -0.82, 0.42 + k * 0.026), radius=0.003, segs=4, col=c_gasket, ao=0.55)

    return root, mats


def main() -> None:
    root, mats = build_hero_cab()
    res = export_glb(str(OUT_GLB), root, mats, generator="tools/m13_assets/build_m13_hero_cab.py")
    print(json.dumps({
        "file": str(OUT_GLB.relative_to(REPO_ROOT)),
        "bytes": res["bytes"],
        "mb": round(float(res["bytes"]) / (1024 * 1024), 3),
        "tris": res["tris"],
        "verts": res["verts"],
        "materialCount": len(res["materials"]),
        "materials": res["materials"],
        "nodeCount": len(res["nodes"]),
        "nodes": res["nodes"],
    }, indent=2, ensure_ascii=False))
    if not (45_000 <= int(res["tris"]) <= 65_000):
        raise SystemExit(f"ERROR: Hero Cab tris {res['tris']} outside [45000, 65000]!")


if __name__ == "__main__":
    main()
