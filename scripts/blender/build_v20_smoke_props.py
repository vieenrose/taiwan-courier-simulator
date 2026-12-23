#!/usr/bin/env python3
"""
WP20.1 — Parametric Headless Blender 4.2 LTS Hero Prop Builder
(`scripts/blender/build_v20_smoke_props.py` -> `public/assets/models-v2/jupi_locker_bank.glb`).

Builds a beveled, face-weighted multi-bay Taiwanese smart-locker bank (`橘皮智取店` style,
zero real corporate trademark logos baked):
  - Charcoal beveled steel plinth / kickplate with recessed anchor reveal
  - Cream-white & safety-orange modular locker cabinet carcass + clean recessed signboard bezel
  - Individually recessed beveled parcel cubby doors (small / medium / large heights) with
    dark shadow-gap reveals, recessed handles, status LED strips, and 1 open door holding a parcel
  - Recessed touchscreen payment kiosk pedestal with angled glare hood, receipt slot & QR pad
  - Sloped cantilevered corrugated rain canopy with tubular steel columns, gusset struts,
    fascia trim, rain gutter, and downspout
  - 5 beveled yellow/black painted steel safety bollards with bolted base flange plates

Coordinate convention:
  - Modeled in Blender Z-up, front facing -Y.
  - Exported with `export_yup=True` -> glTF Y-up, front facing +Z (matches Chuanguang bay!).
  - Base rests exactly at Z=0 (Y=0 in glTF).

Run:
  ~/.local/opt/blender/blender --background --python scripts/blender/build_v20_smoke_props.py
"""

import math
import os
import sys
import bpy
import bmesh
from mathutils import Matrix, Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
OUT_DIR = os.path.join(REPO_ROOT, "public", "assets", "models-v2")
OUT_GLB = os.path.join(OUT_DIR, "jupi_locker_bank.glb")
os.makedirs(OUT_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_pbr_mat(name, base_rgb, metallic=0.0, roughness=0.45, emission_rgb=None, emission_strength=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (base_rgb[0], base_rgb[1], base_rgb[2], 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.5
    if emission_rgb is not None and emission_strength > 0.0:
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (emission_rgb[0], emission_rgb[1], emission_rgb[2], 1.0)
            bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def add_box_uv(bm, scale=0.5):
    uv_layer = bm.loops.layers.uv.verify()
    for f in bm.faces:
        n = f.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in f.loops:
            co = loop.vert.co
            if az >= ax and az >= ay:
                loop[uv_layer].uv = (co.x * scale, co.y * scale)
            elif ax >= ay:
                loop[uv_layer].uv = (co.y * scale, co.z * scale)
            else:
                loop[uv_layer].uv = (co.x * scale, co.z * scale)


def create_beveled_box(name, size_xyz, loc_xyz, mat, bevel_width=0.018, segments=2, rot_xyz=(0.0, 0.0, 0.0)):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Diagonal((size_xyz[0], size_xyz[1], size_xyz[2], 1.0)))
    max_b = min(size_xyz) * 0.30
    bw = min(bevel_width, max_b)
    if bw > 0.001 and segments >= 1:
        bmesh.ops.bevel(
            bm,
            geom=list(bm.edges),
            offset=bw,
            segments=segments,
            profile=0.5,
            affect="EDGES",
            clamp_overlap=True,
        )
    add_box_uv(bm, scale=0.5)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    obj.location = Vector(loc_xyz)
    obj.rotation_euler = rot_xyz
    obj.data.materials.append(mat)
    for poly in obj.data.polygons:
        poly.use_smooth = True
    bpy.context.collection.objects.link(obj)
    return obj


def create_beveled_cylinder(name, radius, height, loc_xyz, mat, segs=16, rot_xyz=(0.0, 0.0, 0.0), cap_bevel=0.012):
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segs,
        radius1=radius,
        radius2=radius,
        depth=height,
    )
    if cap_bevel > 0.001:
        cap_edges = [e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) < 0.001]
        if cap_edges:
            bmesh.ops.bevel(
                bm,
                geom=cap_edges,
                offset=min(cap_bevel, radius * 0.35, height * 0.25),
                segments=2,
                profile=0.5,
                affect="EDGES",
                clamp_overlap=True,
            )
    add_box_uv(bm, scale=1.0)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    obj.location = Vector(loc_xyz)
    obj.rotation_euler = rot_xyz
    obj.data.materials.append(mat)
    for poly in obj.data.polygons:
        poly.use_smooth = True
    bpy.context.collection.objects.link(obj)
    return obj


def build_corrugated_canopy(width, depth, z_rear, z_front, y_center, mat_roof, mat_trim, mat_dark):
    objs = []
    # Sloped corrugated metal roof sheet built from sinusoidal ribs
    bm = bmesh.new()
    n_ribs = 36
    n_y = 2
    pitch_dz = z_front - z_rear
    for j in range(n_y + 1):
        ty = j / n_y
        y = y_center + (0.5 - ty) * depth  # j=0 rear (+Y), j=n_y front (-Y)
        z_base = z_rear + pitch_dz * ty
        for i in range(n_ribs * 2 + 1):
            tx = i / (n_ribs * 2)
            x = (tx - 0.5) * width
            rib = 0.032 * math.sin(tx * n_ribs * math.pi * 2.0)
            bm.verts.new((x, y, z_base + rib))
    bm.verts.ensure_lookup_table()
    row_len = n_ribs * 2 + 1
    # Top surface
    for j in range(n_y):
        for i in range(row_len - 1):
            a = bm.verts[j * row_len + i]
            b = bm.verts[j * row_len + i + 1]
            c = bm.verts[(j + 1) * row_len + i + 1]
            d = bm.verts[(j + 1) * row_len + i]
            bm.faces.new((a, d, c, b))
    # Extrude downward slightly for crisp solid thickness
    res = bmesh.ops.extrude_face_region(bm, geom=list(bm.faces))
    ext_verts = [e for e in res["geom"] if isinstance(e, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, verts=ext_verts, vec=(0.0, 0.0, -0.055))
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    add_box_uv(bm, scale=0.45)

    mesh = bpy.data.meshes.new("canopy_corrugated_sheet")
    bm.to_mesh(mesh)
    bm.free()
    roof_obj = bpy.data.objects.new("canopy_corrugated_sheet", mesh)
    roof_obj.data.materials.append(mat_roof)
    for p in roof_obj.data.polygons:
        p.use_smooth = True
    bpy.context.collection.objects.link(roof_obj)
    objs.append(roof_obj)

    # Wrap-around orange fascia trim (front, back, left, right)
    tilt = math.atan2(z_rear - z_front, depth)
    z_mid = (z_rear + z_front) * 0.5
    objs.append(create_beveled_box(
        "canopy_fascia_front",
        (width + 0.14, 0.12, 0.34),
        (0.0, y_center - depth * 0.5 - 0.03, z_front - 0.08),
        mat_trim,
        bevel_width=0.02,
        segments=2,
    ))
    objs.append(create_beveled_box(
        "canopy_fascia_rear",
        (width + 0.14, 0.12, 0.30),
        (0.0, y_center + depth * 0.5 + 0.03, z_rear - 0.08),
        mat_trim,
        bevel_width=0.02,
        segments=2,
    ))
    for side in (-1, 1):
        objs.append(create_beveled_box(
            f"canopy_fascia_side_{side}",
            (0.11, depth + 0.12, 0.30),
            (side * (width * 0.5 + 0.03), y_center, z_mid - 0.08),
            mat_trim,
            bevel_width=0.018,
            segments=2,
            rot_xyz=(-tilt, 0.0, 0.0),
        ))

    # Front rain gutter channel (dark charcoal steel)
    objs.append(create_beveled_box(
        "canopy_gutter_front",
        (width + 0.18, 0.13, 0.10),
        (0.0, y_center - depth * 0.5 - 0.12, z_front - 0.22),
        mat_dark,
        bevel_width=0.016,
        segments=2,
    ))
    # Vertical downspout pipe at right edge
    objs.append(create_beveled_cylinder(
        "canopy_downspout",
        0.048,
        z_front - 0.24,
        (width * 0.485, y_center - depth * 0.5 + 0.04, (z_front - 0.24) * 0.5),
        mat_dark,
        segs=12,
        cap_bevel=0.008,
    ))
    return objs


def build_bollard(idx, x, y, mat_yellow, mat_black, mat_steel):
    objs = []
    # Base anchor flange plate
    objs.append(create_beveled_box(
        f"bollard_flange_{idx}",
        (0.28, 0.28, 0.028),
        (x, y, 0.014),
        mat_steel,
        bevel_width=0.006,
        segments=1,
    ))
    # 4 corner anchor bolts
    for bx in (-0.095, 0.095):
        for by in (-0.095, 0.095):
            objs.append(create_beveled_cylinder(
                f"bollard_bolt_{idx}_{bx:.2f}_{by:.2f}",
                0.013,
                0.026,
                (x + bx, y + by, 0.036),
                mat_steel,
                segs=6,
                cap_bevel=0.003,
            ))
    # Lower yellow shaft
    objs.append(create_beveled_cylinder(
        f"bollard_y0_{idx}",
        0.072,
        0.42,
        (x, y, 0.028 + 0.21),
        mat_yellow,
        segs=14,
        cap_bevel=0.006,
    ))
    # Black caution stripe band
    objs.append(create_beveled_cylinder(
        f"bollard_blk_{idx}",
        0.074,
        0.18,
        (x, y, 0.028 + 0.42 + 0.09),
        mat_black,
        segs=14,
        cap_bevel=0.006,
    ))
    # Upper yellow shaft + domed top cap
    objs.append(create_beveled_cylinder(
        f"bollard_y1_{idx}",
        0.072,
        0.30,
        (x, y, 0.028 + 0.60 + 0.15),
        mat_yellow,
        segs=14,
        cap_bevel=0.024,
    ))
    return objs


def build_locker_bank():
    clear_scene()

    # Materials (calibrated Principled BSDF PBR values)
    mat_cream = make_pbr_mat("Jupi_CreamMetal", (0.91, 0.87, 0.80), metallic=0.18, roughness=0.38)
    mat_orange = make_pbr_mat("Jupi_SafetyOrange", (0.90, 0.34, 0.06), metallic=0.22, roughness=0.32)
    mat_charcoal = make_pbr_mat("Jupi_CharcoalSteel", (0.11, 0.13, 0.16), metallic=0.68, roughness=0.42)
    mat_recess = make_pbr_mat("Jupi_ShadowGap", (0.04, 0.045, 0.055), metallic=0.25, roughness=0.72)
    mat_roof = make_pbr_mat("Jupi_GalvCorrugated", (0.58, 0.61, 0.64), metallic=0.78, roughness=0.36)
    mat_screen = make_pbr_mat(
        "Jupi_KioskScreen",
        (0.08, 0.45, 0.72),
        metallic=0.10,
        roughness=0.10,
        emission_rgb=(0.22, 0.74, 0.96),
        emission_strength=1.45,
    )
    mat_led_green = make_pbr_mat(
        "Jupi_LedReady",
        (0.18, 0.85, 0.48),
        metallic=0.05,
        roughness=0.18,
        emission_rgb=(0.18, 0.92, 0.50),
        emission_strength=1.6,
    )
    mat_led_amber = make_pbr_mat(
        "Jupi_LedOpen",
        (0.98, 0.68, 0.12),
        metallic=0.05,
        roughness=0.18,
        emission_rgb=(1.0, 0.68, 0.14),
        emission_strength=1.8,
    )
    mat_yellow = make_pbr_mat("Jupi_BollardYellow", (0.95, 0.74, 0.08), metallic=0.18, roughness=0.36)
    mat_steel = make_pbr_mat("Jupi_GalvSteel", (0.48, 0.51, 0.54), metallic=0.82, roughness=0.34)
    mat_cardboard = make_pbr_mat("Jupi_ParcelCarton", (0.64, 0.44, 0.24), metallic=0.0, roughness=0.82)

    all_objs = []

    # 1. Plinth / base kickplate (7.20 m × 1.16 m × 0.18 m)
    all_objs.append(create_beveled_box("base_plinth", (7.20, 1.16, 0.18), (0.0, 0.0, 0.09), mat_charcoal, 0.022, 2))

    # 2. Main cabinet carcass (depth 0.92 m, back at Y=+0.48, front recess face at Y=-0.44)
    cab_y_center = 0.06
    cab_depth = 0.92
    cab_front_y = cab_y_center - cab_depth * 0.5  # -0.40
    all_objs.append(create_beveled_box("cabinet_carcass", (6.94, cab_depth, 2.38), (0.0, cab_y_center, 0.18 + 1.19), mat_cream, 0.024, 2))

    # Recessed dark shadow-gap backing plate on front face
    all_objs.append(create_beveled_box("cabinet_recess_back", (6.64, 0.08, 2.12), (0.0, cab_front_y - 0.01, 0.18 + 1.18), mat_recess, 0.008, 1))

    # Orange framing side pilasters & header bezel (recessed area ready for parody signboard above)
    for sx in (-3.41, 3.41):
        all_objs.append(create_beveled_box(f"side_pilaster_{sx:.1f}", (0.18, 1.00, 2.42), (sx, cab_y_center - 0.04, 0.18 + 1.21), mat_orange, 0.022, 2))
    all_objs.append(create_beveled_box("cabinet_top_cap", (7.14, 1.06, 0.18), (0.0, cab_y_center - 0.05, 0.18 + 2.44), mat_orange, 0.022, 2))

    # Clean vertical mullions separating locker banks & central kiosk bay
    for mx in (-1.38, 1.38, -0.32, 0.72):
        all_objs.append(create_beveled_box(f"bay_mullion_{mx:.2f}", (0.075, 0.12, 2.16), (mx, cab_front_y - 0.05, 0.18 + 1.18), mat_orange, 0.014, 2))

    # 3. Individually recessed beveled parcel cubby doors (Small / Medium / Large heights!)
    # Column definitions: (x_center, width, row_heights_from_bottom)
    columns = [
        (-2.96, 0.70, [0.68, 0.48, 0.44, 0.36]),
        (-2.22, 0.70, [0.68, 0.48, 0.44, 0.36]),
        (-1.62, 0.42, [0.46, 0.34, 0.34, 0.34, 0.44]),
        (-0.85, 0.94, [0.76, 0.56, 0.62]),  # Large parcel bay next to kiosk
        (1.05,  0.56, [0.56, 0.40, 0.40, 0.56]),
        (1.90,  0.86, [0.74, 0.54, 0.66]),
        (2.86,  0.86, [0.68, 0.48, 0.44, 0.36]),
    ]
    door_idx = 0
    for cx, cw, heights in columns:
        z_cursor = 0.28
        for r_i, ch in enumerate(heights):
            door_idx += 1
            dh = ch - 0.032
            dw = cw - 0.032
            is_open = (cx < -2.9 and r_i == 1)  # One hinged open parcel door revealing box!
            door_mat = mat_orange if ((door_idx + r_i) % 5 == 0 or is_open) else mat_cream

            if is_open:
                # Recessed interior box cavity + corrugated parcel sitting inside
                all_objs.append(create_beveled_box(
                    f"cubby_parcel_{door_idx}",
                    (dw * 0.68, 0.34, dh * 0.66),
                    (cx, cab_front_y - 0.04, z_cursor + dh * 0.38),
                    mat_cardboard,
                    0.012,
                    1,
                ))
                # Hinged open door swung outward ~52 deg
                ang = -0.90
                hx = cx + dw * 0.48
                hy = cab_front_y - 0.07
                all_objs.append(create_beveled_box(
                    f"cubby_door_open_{door_idx}",
                    (dw, 0.042, dh),
                    (hx - math.cos(ang) * dw * 0.5, hy - math.sin(abs(ang)) * dw * 0.5, z_cursor + dh * 0.5),
                    door_mat,
                    0.010,
                    2,
                    rot_xyz=(0.0, 0.0, ang),
                ))
                led_mat = mat_led_amber
            else:
                all_objs.append(create_beveled_box(
                    f"cubby_door_{door_idx}",
                    (dw, 0.042, dh),
                    (cx, cab_front_y - 0.07, z_cursor + dh * 0.5),
                    door_mat,
                    0.010,
                    2,
                ))
                # Recessed vertical door handle bar
                all_objs.append(create_beveled_box(
                    f"cubby_handle_{door_idx}",
                    (0.022, 0.024, min(0.14, dh * 0.38)),
                    (cx - dw * 0.36, cab_front_y - 0.10, z_cursor + dh * 0.5),
                    mat_charcoal,
                    0.005,
                    1,
                ))
                led_mat = mat_led_green

            # Tiny glowing locker status LED strip along top edge
            if door_idx % 2 == 0 or is_open:
                all_objs.append(create_beveled_box(
                    f"cubby_led_{door_idx}",
                    (0.085, 0.018, 0.018),
                    (cx + dw * 0.28, cab_front_y - 0.092, z_cursor + dh - 0.045),
                    led_mat,
                    0.004,
                    1,
                ))
            z_cursor += ch

    # 4. Recessed touchscreen payment kiosk pedestal (centered at X = +0.20)
    kx = 0.20
    all_objs.append(create_beveled_box("kiosk_housing", (0.86, 0.16, 2.02), (kx, cab_front_y - 0.09, 0.28 + 1.01), mat_charcoal, 0.020, 2))
    # Protective angled glare/rain hood over touchscreen
    all_objs.append(create_beveled_box("kiosk_hood_top", (0.76, 0.34, 0.06), (kx, cab_front_y - 0.24, 1.88), mat_orange, 0.014, 2, rot_xyz=(0.14, 0.0, 0.0)))
    for hs in (-0.36, 0.36):
        all_objs.append(create_beveled_box(f"kiosk_hood_side_{hs:.2f}", (0.045, 0.26, 0.56), (kx + hs, cab_front_y - 0.22, 1.59), mat_charcoal, 0.010, 1))
    # Touchscreen recessed bezel + glowing panel
    all_objs.append(create_beveled_box("kiosk_screen_glow", (0.58, 0.032, 0.44), (kx, cab_front_y - 0.175, 1.58), mat_screen, 0.006, 1))
    # QR / card scanner pad + thermal receipt slot + pickup tray
    all_objs.append(create_beveled_box("kiosk_qr_shelf", (0.64, 0.24, 0.065), (kx, cab_front_y - 0.24, 1.18), mat_steel, 0.014, 2))
    all_objs.append(create_beveled_box("kiosk_receipt_slot", (0.18, 0.04, 0.035), (kx + 0.16, cab_front_y - 0.175, 0.96), mat_recess, 0.006, 1))
    all_objs.append(create_beveled_box("kiosk_card_reader", (0.16, 0.045, 0.22), (kx - 0.18, cab_front_y - 0.18, 0.96), mat_orange, 0.010, 2))

    # 5. Angled cantilevered corrugated rain canopy + steel columns + diagonal gusset struts
    all_objs.extend(build_corrugated_canopy(
        width=7.80,
        depth=2.85,
        z_rear=3.26,
        z_front=2.88,
        y_center=-0.78,
        mat_roof=mat_roof,
        mat_trim=mat_orange,
        mat_dark=mat_charcoal,
    ))
    for cx in (-3.68, -1.25, 1.25, 3.68):
        # Front support columns positioned cleanly clear of locker doors (Y = -1.96)
        if abs(cx) > 3.0:
            col_h = 2.84
            all_objs.append(create_beveled_cylinder(f"canopy_col_{cx:.1f}", 0.068, col_h, (cx, -1.92, col_h * 0.5), mat_charcoal, 14, cap_bevel=0.010))
            all_objs.append(create_beveled_box(f"canopy_col_base_{cx:.1f}", (0.24, 0.24, 0.04), (cx, -1.92, 0.02), mat_steel, 0.008, 1))
            # Diagonal gusset brace back to top rear cabinet beam
            all_objs.append(create_beveled_box(
                f"canopy_gusset_{cx:.1f}",
                (0.08, 1.15, 0.08),
                (cx, -1.32, 2.66),
                mat_charcoal,
                0.012,
                1,
                rot_xyz=(0.36, 0.0, 0.0),
            ))
        else:
            # Rear cantilevered roof struts anchored atop cabinet header
            all_objs.append(create_beveled_box(
                f"canopy_arm_{cx:.1f}",
                (0.09, 1.75, 0.11),
                (cx, -0.78, 2.94),
                mat_charcoal,
                0.014,
                1,
                rot_xyz=(-0.13, 0.0, 0.0),
            ))

    # 6. Five beveled yellow/black safety bollards protecting the locker apron edge
    for idx, bx in enumerate((-3.25, -1.80, -0.15, 1.80, 3.25)):
        all_objs.extend(build_bollard(idx, bx, -2.35, mat_yellow, mat_charcoal, mat_steel))

    # Ensure weighted smooth normals on beveled meshes & apply transforms
    for obj in all_objs:
        bpy.context.view_layer.objects.active = obj
        if len(obj.data.polygons) > 12:
            mod = obj.modifiers.new(name="WeightedNormal", type="WEIGHTED_NORMAL")
            mod.keep_sharp = True
            bpy.ops.object.modifier_apply(modifier=mod.name)

    # Export Y-up GLB (clean self-contained binary glTF 2.0)
    total_verts = sum(len(o.data.vertices) for o in all_objs)
    total_polys = sum(len(o.data.polygons) for o in all_objs)
    print(f"[blender] jupi_locker_bank: {len(all_objs)} objects, {total_verts} verts, {total_polys} polys")

    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(
        filepath=OUT_GLB,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
        export_texcoords=True,
        export_normals=True,
        export_tangents=False,
        export_extras=False,
    )
    size_kb = os.path.getsize(OUT_GLB) / 1024.0
    print(f"[blender] Exported -> {OUT_GLB} ({size_kb:.1f} KB)")
    if size_kb > 1536.0:
        raise RuntimeError(f"jupi_locker_bank.glb exceeds 1.5 MB budget: {size_kb:.1f} KB")


if __name__ == "__main__":
    build_locker_bank()
