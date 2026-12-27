#!/usr/bin/env python3
"""
Milestone 16 (v3.1.0) — Deterministic Pure-Python glTF 2.0 Binary (.glb) Asset Compiler.

Synthesizes two game-ready binary glTF 2.0 assets using only Python stdlib + NumPy
(zero Blender / trimesh runtime dependencies, +Z forward, +Y up, right-handed):
  1. m16_hero_scooter_1p.glb      (<= 14,500 tris, <= 1.8 MB)
  2. m16_rockfall_control_kit.glb (<= 4,800 tris, <= 0.7 MB)
  3. m16_glb_manifest.json        (exact triangle counts, byte sizes, AABBs & pivot tree)

Usage:
  python3 scripts/build_m16_glbs.py --out-dir public/models/m16 [--atlas-path textures/m16/pbr_tw_scooter_topbox_atlas_2k_albedo.png]
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
from pathlib import Path
import struct
from typing import Any

import numpy as np


GLTF_MAGIC = 0x46546C67  # b"glTF"
GLTF_VERSION = 2
CHUNK_TYPE_JSON = 0x4E4F534A  # b"JSON"
CHUNK_TYPE_BIN = 0x004E4942  # b"BIN\x00"

ARRAY_BUFFER = 34962
ELEMENT_ARRAY_BUFFER = 34963
COMPONENT_UNSIGNED_SHORT = 5123
COMPONENT_UNSIGNED_INT = 5125
COMPONENT_FLOAT = 5126


class MeshPrimitiveData:
    """Holds indexed triangle geometry (positions, split/smooth normals, UV0, material)."""

    def __init__(
        self,
        positions: np.ndarray,
        normals: np.ndarray,
        uvs: np.ndarray,
        indices: np.ndarray,
        material_index: int,
    ) -> None:
        self.positions = np.asarray(positions, dtype=np.float32).reshape((-1, 3))
        self.normals = np.asarray(normals, dtype=np.float32).reshape((-1, 3))
        self.uvs = np.asarray(uvs, dtype=np.float32).reshape((-1, 2))
        self.indices = np.asarray(indices, dtype=np.uint32).reshape((-1,))
        self.material_index = int(material_index)

        if (
            self.positions.shape[0] != self.normals.shape[0]
            or self.positions.shape[0] != self.uvs.shape[0]
        ):
            raise ValueError("Mismatched vertex attribute counts in MeshPrimitiveData")
        if self.indices.shape[0] % 3 != 0:
            raise ValueError("Index buffer length must be a multiple of 3")

    @property
    def vertex_count(self) -> int:
        return int(self.positions.shape[0])

    @property
    def triangle_count(self) -> int:
        return int(self.indices.shape[0] // 3)


def merge_primitives(parts: list[tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]], material_index: int) -> MeshPrimitiveData:
    """Concatenates multiple (pos, norm, uv, idx) sub-parts sharing one material."""
    pos_list: list[np.ndarray] = []
    nrm_list: list[np.ndarray] = []
    uv_list: list[np.ndarray] = []
    idx_list: list[np.ndarray] = []
    v_offset = 0

    for p, n, u, idx in parts:
        p_arr = np.asarray(p, dtype=np.float32).reshape((-1, 3))
        n_arr = np.asarray(n, dtype=np.float32).reshape((-1, 3))
        u_arr = np.asarray(u, dtype=np.float32).reshape((-1, 2))
        i_arr = np.asarray(idx, dtype=np.uint32).reshape((-1,)) + np.uint32(v_offset)

        lengths = np.linalg.norm(n_arr, axis=1, keepdims=True)
        n_arr = np.where(lengths > 1e-6, n_arr / np.maximum(lengths, 1e-6), np.array([[0.0, 1.0, 0.0]], dtype=np.float32))

        pos_list.append(p_arr)
        nrm_list.append(n_arr)
        uv_list.append(u_arr)
        idx_list.append(i_arr)
        v_offset += int(p_arr.shape[0])

    return MeshPrimitiveData(
        np.vstack(pos_list),
        np.vstack(nrm_list),
        np.vstack(uv_list),
        np.concatenate(idx_list),
        material_index,
    )


def map_uv_region(uv: np.ndarray, u0: float, v0: float, u1: float, v1: float) -> np.ndarray:
    """Maps normalized [0, 1]^2 UVs into an atlas sub-rectangle [u0..u1, v0..v1]."""
    out = np.empty_like(uv, dtype=np.float32)
    out[:, 0] = u0 + uv[:, 0] * (u1 - u0)
    out[:, 1] = v0 + uv[:, 1] * (v1 - v0)
    return out


def make_quad(
    p0: tuple[float, float, float],
    p1: tuple[float, float, float],
    p2: tuple[float, float, float],
    p3: tuple[float, float, float],
    uv_rect: tuple[float, float, float, float] = (0.0, 0.0, 1.0, 1.0),
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Builds a planar quad (p0->p1->p2->p3 CCW outward) with exact split face normal."""
    pts = np.array([p0, p1, p2, p3], dtype=np.float32)
    e1 = pts[1] - pts[0]
    e2 = pts[3] - pts[0]
    n = np.cross(e1, e2)
    norm_len = float(np.linalg.norm(n))
    if norm_len > 1e-7:
        n = n / norm_len
    else:
        n = np.array([0.0, 1.0, 0.0], dtype=np.float32)
    normals = np.repeat(n.reshape((1, 3)), 4, axis=0).astype(np.float32)
    base_uv = np.array([[0.0, 1.0], [1.0, 1.0], [1.0, 0.0], [0.0, 0.0]], dtype=np.float32)
    uvs = map_uv_region(base_uv, *uv_rect)
    indices = np.array([0, 1, 2, 0, 2, 3], dtype=np.uint32)
    return pts, normals, uvs, indices


def make_beveled_box(
    center: tuple[float, float, float],
    size: tuple[float, float, float],
    bevel: float = 0.015,
    uv_rect: tuple[float, float, float, float] = (0.0, 0.0, 1.0, 1.0),
    top_taper_x: float = 1.0,
    front_taper_x: float = 1.0,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """
    Builds a 3-ring extruded beveled hull (zero sharp raw-box silhouette edges)
    with split-ring smooth normals and atlas-mapped UVs.
    """
    cx, cy, cz = center
    sx, sy, sz = size
    hx, hy, hz = sx * 0.5, sy * 0.5, sz * 0.5
    b = min(bevel, hx * 0.35, hy * 0.35, hz * 0.35)

    # 4 Z-slices from rear (-hz) to front (+hz) forming chamfered end caps
    z_slices = [
        (-hz, max(0.35, 1.0 - (b / max(hx, 1e-4))), max(0.35, 1.0 - (b / max(hy, 1e-4)))),
        (-hz + b, 1.0, 1.0),
        (hz - b, front_taper_x, 1.0),
        (hz, front_taper_x * max(0.35, 1.0 - (b / max(hx, 1e-4))), max(0.35, 1.0 - (b / max(hy, 1e-4)))),
    ]

    # 8-point chamfered octagon cross-section in XY (CCW when looking from +Z toward -Z)
    ix = max(0.001, hx - b)
    iy = max(0.001, hy - b)
    base_ring = [
        (hx, -iy),
        (hx, iy),
        (ix, hy),
        (-ix, hy),
        (-hx, iy),
        (-hx, -iy),
        (-ix, -hy),
        (ix, -hy),
    ]

    sub_parts: list[tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]] = []
    rings: list[list[tuple[float, float, float]]] = []
    for z_off, x_scale, y_scale in z_slices:
        ring_pts: list[tuple[float, float, float]] = []
        for rx, ry in base_ring:
            taper = top_taper_x if ry > 0.0 else 1.0
            px = cx + rx * x_scale * taper
            py = cy + ry * y_scale
            pz = cz + z_off
            ring_pts.append((px, py, pz))
        rings.append(ring_pts)

    n_seg = len(base_ring)
    for s_idx in range(len(rings) - 1):
        r_a = rings[s_idx]
        r_b = rings[s_idx + 1]
        for k in range(n_seg):
            k_next = (k + 1) % n_seg
            # Outward CCW quad from r_a -> r_b
            sub_parts.append(make_quad(r_a[k], r_b[k], r_b[k_next], r_a[k_next], uv_rect))

    # Rear cap (-Z outward) and front cap (+Z outward)
    rear = rings[0]
    rear_c = (cx, cy, cz - hz)
    for k in range(n_seg):
        k_next = (k + 1) % n_seg
        pts = np.array([rear_c, rear[k_next], rear[k]], dtype=np.float32)
        nrm = np.repeat(np.array([[0.0, 0.0, -1.0]], dtype=np.float32), 3, axis=0)
        uvs = map_uv_region(np.array([[0.5, 0.5], [1.0, 0.0], [0.0, 0.0]], dtype=np.float32), *uv_rect)
        idx = np.array([0, 1, 2], dtype=np.uint32)
        sub_parts.append((pts, nrm, uvs, idx))

    front = rings[-1]
    front_c = (cx, cy, cz + hz)
    for k in range(n_seg):
        k_next = (k + 1) % n_seg
        pts = np.array([front_c, front[k], front[k_next]], dtype=np.float32)
        nrm = np.repeat(np.array([[0.0, 0.0, 1.0]], dtype=np.float32), 3, axis=0)
        uvs = map_uv_region(np.array([[0.5, 0.5], [0.0, 1.0], [1.0, 1.0]], dtype=np.float32), *uv_rect)
        idx = np.array([0, 1, 2], dtype=np.uint32)
        sub_parts.append((pts, nrm, uvs, idx))

    merged = merge_primitives(sub_parts, 0)
    return merged.positions, merged.normals, merged.uvs, merged.indices


def make_cylinder(
    p_start: tuple[float, float, float],
    p_end: tuple[float, float, float],
    r_start: float,
    r_end: float,
    radial_segments: int = 16,
    caps: bool = True,
    uv_rect: tuple[float, float, float, float] = (0.0, 0.0, 1.0, 1.0),
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Builds a smooth-shaded tapered cylinder/frustum between arbitrary 3D endpoints."""
    p0 = np.array(p_start, dtype=np.float32)
    p1 = np.array(p_end, dtype=np.float32)
    axis = p1 - p0
    length = float(np.linalg.norm(axis))
    if length < 1e-6:
        axis_dir = np.array([0.0, 1.0, 0.0], dtype=np.float32)
        length = 1e-4
    else:
        axis_dir = axis / length

    ref = np.array([0.0, 1.0, 0.0], dtype=np.float32)
    if abs(float(np.dot(axis_dir, ref))) > 0.92:
        ref = np.array([1.0, 0.0, 0.0], dtype=np.float32)
    u_vec = np.cross(ref, axis_dir)
    u_vec /= float(np.linalg.norm(u_vec))
    v_vec = np.cross(axis_dir, u_vec)
    v_vec /= float(np.linalg.norm(v_vec))

    slope = (r_start - r_end) / max(length, 1e-5)

    pos_list: list[np.ndarray] = []
    nrm_list: list[np.ndarray] = []
    uv_list: list[np.ndarray] = []
    idx_list: list[int] = []

    for ring_i, (center_pt, radius, v_coord) in enumerate(((p0, r_start, 0.0), (p1, r_end, 1.0))):
        for s in range(radial_segments + 1):
            theta = (2.0 * math.pi * s) / radial_segments
            ct, st = math.cos(theta), math.sin(theta)
            radial = ct * u_vec + st * v_vec
            pt = center_pt + radius * radial
            nrm = radial + slope * axis_dir
            nrm /= max(float(np.linalg.norm(nrm)), 1e-6)
            pos_list.append(pt)
            nrm_list.append(nrm)
            uv_list.append(np.array([s / radial_segments, v_coord], dtype=np.float32))
        _ = ring_i

    stride = radial_segments + 1
    for s in range(radial_segments):
        a = s
        b = s + 1
        c = stride + s + 1
        d = stride + s
        idx_list.extend([a, d, c, a, c, b])

    if caps:
        for is_end, center_pt, radius, cap_n in (
            (False, p0, r_start, -axis_dir),
            (True, p1, r_end, axis_dir),
        ):
            if radius <= 1e-5:
                continue
            c_idx = len(pos_list)
            pos_list.append(center_pt)
            nrm_list.append(cap_n)
            uv_list.append(np.array([0.5, 0.5], dtype=np.float32))
            ring_start = len(pos_list)
            for s in range(radial_segments):
                theta = (2.0 * math.pi * s) / radial_segments
                radial = math.cos(theta) * u_vec + math.sin(theta) * v_vec
                pos_list.append(center_pt + radius * radial)
                nrm_list.append(cap_n)
                uv_list.append(
                    np.array([0.5 + 0.5 * math.cos(theta), 0.5 + 0.5 * math.sin(theta)], dtype=np.float32)
                )
            for s in range(radial_segments):
                s_next = (s + 1) % radial_segments
                if is_end:
                    idx_list.extend([c_idx, ring_start + s_next, ring_start + s])
                else:
                    idx_list.extend([c_idx, ring_start + s, ring_start + s_next])

    raw_uv = np.vstack(uv_list).astype(np.float32)
    return (
        np.vstack(pos_list).astype(np.float32),
        np.vstack(nrm_list).astype(np.float32),
        map_uv_region(raw_uv, *uv_rect),
        np.array(idx_list, dtype=np.uint32),
    )


def make_torus_tire_x_axis(
    center: tuple[float, float, float],
    major_radius: float,
    tube_radius: float,
    major_segments: int = 24,
    tube_segments: int = 12,
    uv_rect: tuple[float, float, float, float] = (0.0, 0.0, 1.0, 1.0),
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Builds a smooth torus tire rolling in the YZ plane around the X axle."""
    cx, cy, cz = center
    pos_list: list[list[float]] = []
    nrm_list: list[list[float]] = []
    uv_list: list[list[float]] = []
    idx_list: list[int] = []

    for i in range(major_segments + 1):
        u_ang = (2.0 * math.pi * i) / major_segments
        cu, su = math.cos(u_ang), math.sin(u_ang)
        for j in range(tube_segments + 1):
            v_ang = (2.0 * math.pi * j) / tube_segments
            cv, sv = math.cos(v_ang), math.sin(v_ang)
            r = major_radius + tube_radius * cv
            px = cx + tube_radius * sv
            py = cy + r * su
            pz = cz + r * cu
            nx = sv
            ny = cv * su
            nz = cv * cu
            pos_list.append([px, py, pz])
            nrm_list.append([nx, ny, nz])
            uv_list.append([i / major_segments, j / tube_segments])

    stride = tube_segments + 1
    for i in range(major_segments):
        for j in range(tube_segments):
            a = i * stride + j
            b = (i + 1) * stride + j
            c = (i + 1) * stride + (j + 1)
            d = i * stride + (j + 1)
            idx_list.extend([a, d, c, a, c, b])

    raw_uv = np.array(uv_list, dtype=np.float32)
    return (
        np.array(pos_list, dtype=np.float32),
        np.array(nrm_list, dtype=np.float32),
        map_uv_region(raw_uv, *uv_rect),
        np.array(idx_list, dtype=np.uint32),
    )


def make_curved_windscreen(
    width: float,
    height: float,
    arch_depth: float,
    tilt_z: float,
    origin: tuple[float, float, float],
    cols: int = 14,
    rows: int = 10,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Builds a single-layer smooth double-sided-material curved polycarbonate scooter rain windscreen.

    A single continuous quad grid with analytic smooth vertex normals replaces the old duplicated
    front/back layers: two overlapping alpha-blended shells produced a hard diagonal polygon-edge
    seam and a horizontal refraction band in 1P captures (Carbon M16.3 P0-4).
    """
    ox, oy, oz = origin
    pos_list: list[list[float]] = []
    nrm_list: list[list[float]] = []
    uv_list: list[list[float]] = []
    idx_list: list[int] = []

    for r in range(rows + 1):
        vf = r / rows
        for c in range(cols + 1):
            uf = c / cols
            x_norm = (uf - 0.5) * 2.0
            taper = 1.0 - 0.30 * vf
            px = ox + x_norm * (width * 0.5) * taper
            py = oy + vf * height
            arch = (1.0 - x_norm * x_norm) * arch_depth
            pz = oz + arch - vf * tilt_z
            # Analytic surface tangents -> smooth outward vertex normal (zero hard-edge crease).
            du_x = (width * 0.5) * taper
            du_z = -2.0 * x_norm * arch_depth
            dv_x = -0.30 * x_norm * (width * 0.5)
            dv_y = height
            dv_z = -tilt_z
            nx = 0.0 * dv_z - du_z * dv_y
            ny = du_z * dv_x - du_x * dv_z
            nz = du_x * dv_y - 0.0 * dv_x
            inv_l = 1.0 / max(1e-6, math.sqrt(nx * nx + ny * ny + nz * nz))
            pos_list.append([px, py, pz])
            nrm_list.append([nx * inv_l, ny * inv_l, nz * inv_l])
            uv_list.append([uf, 1.0 - vf])

    stride = cols + 1
    for r in range(rows):
        for c in range(cols):
            a = r * stride + c
            b = a + 1
            c_idx = (r + 1) * stride + c + 1
            d = (r + 1) * stride + c
            idx_list.extend([a, b, c_idx, a, c_idx, d])

    merged = merge_primitives(
        [
            (
                np.array(pos_list, dtype=np.float32),
                np.array(nrm_list, dtype=np.float32),
                np.array(uv_list, dtype=np.float32),
                np.array(idx_list, dtype=np.uint32),
            )
        ],
        0,
    )
    return merged.positions, merged.normals, merged.uvs, merged.indices


class GlbSceneBuilder:
    """Pure-Python glTF 2.0 binary scene writer with node hierarchy & PBR materials."""

    def __init__(self, asset_generator: str = "M16 Pure-Python GLB Compiler v3.1.0") -> None:
        self.generator = asset_generator
        self.materials: list[dict[str, Any]] = []
        self.textures: list[dict[str, Any]] = []
        self.images: list[dict[str, Any]] = []
        self.samplers: list[dict[str, Any]] = []
        self.embedded_image_bytes: list[tuple[bytes, str]] = []
        self.meshes: list[tuple[str, list[MeshPrimitiveData]]] = []
        self.nodes: list[dict[str, Any]] = []
        self.root_node_indices: list[int] = []

    def add_embedded_png_texture(self, png_bytes: bytes, name: str) -> int:
        if not self.samplers:
            self.samplers.append(
                {
                    "magFilter": 9729,
                    "minFilter": 9987,
                    "wrapS": 10497,
                    "wrapT": 10497,
                }
            )
        img_index = len(self.images)
        self.embedded_image_bytes.append((png_bytes, name))
        self.images.append({"name": name, "mimeType": "image/png", "bufferView": -1})
        tex_index = len(self.textures)
        self.textures.append({"name": name, "sampler": 0, "source": img_index})
        return tex_index

    def add_material(
        self,
        name: str,
        base_color: tuple[float, float, float, float],
        metallic: float,
        roughness: float,
        emissive: tuple[float, float, float] | None = None,
        alpha_mode: str | None = None,
        double_sided: bool = False,
        base_color_texture_index: int | None = None,
        runtime_slot_tag: str | None = None,
    ) -> int:
        pbr: dict[str, Any] = {
            "baseColorFactor": [round(float(c), 5) for c in base_color],
            "metallicFactor": round(float(metallic), 5),
            "roughnessFactor": round(float(roughness), 5),
        }
        if base_color_texture_index is not None:
            pbr["baseColorTexture"] = {"index": int(base_color_texture_index)}

        mat: dict[str, Any] = {
            "name": name,
            "pbrMetallicRoughness": pbr,
        }
        if emissive is not None:
            mat["emissiveFactor"] = [round(float(c), 5) for c in emissive]
        if alpha_mode is not None:
            mat["alphaMode"] = alpha_mode
        if double_sided:
            mat["doubleSided"] = True
        if runtime_slot_tag is not None:
            mat["extras"] = {"m16RuntimeTextureSlot": runtime_slot_tag}

        idx = len(self.materials)
        self.materials.append(mat)
        return idx

    def add_mesh(self, name: str, primitives: list[MeshPrimitiveData]) -> int:
        idx = len(self.meshes)
        self.meshes.append((name, primitives))
        return idx

    def add_node(
        self,
        name: str,
        translation: tuple[float, float, float] = (0.0, 0.0, 0.0),
        rotation_xyzw: tuple[float, float, float, float] | None = None,
        mesh_index: int | None = None,
        parent_index: int | None = None,
    ) -> int:
        node: dict[str, Any] = {"name": name}
        if any(abs(v) > 1e-7 for v in translation):
            node["translation"] = [round(float(v), 6) for v in translation]
        if rotation_xyzw is not None:
            node["rotation"] = [round(float(v), 6) for v in rotation_xyzw]
        if mesh_index is not None:
            node["mesh"] = int(mesh_index)

        idx = len(self.nodes)
        self.nodes.append(node)
        if parent_index is None:
            self.root_node_indices.append(idx)
        else:
            children = self.nodes[parent_index].setdefault("children", [])
            children.append(idx)
        return idx

    def compile_glb_bytes(self) -> tuple[bytes, dict[str, Any]]:
        bin_chunks: list[bytes] = []
        buffer_views: list[dict[str, Any]] = []
        accessors: list[dict[str, Any]] = []
        gltf_meshes: list[dict[str, Any]] = []

        current_offset = 0
        total_tris = 0
        total_verts = 0
        global_min = np.array([np.inf, np.inf, np.inf], dtype=np.float64)
        global_max = np.array([-np.inf, -np.inf, -np.inf], dtype=np.float64)

        def append_buffer_view(raw: bytes, target: int | None = None) -> int:
            nonlocal current_offset
            pad = (4 - (len(raw) % 4)) % 4
            padded = raw + (b"\x00" * pad)
            bv: dict[str, Any] = {
                "buffer": 0,
                "byteOffset": current_offset,
                "byteLength": len(raw),
            }
            if target is not None:
                bv["target"] = target
            bv_idx = len(buffer_views)
            buffer_views.append(bv)
            bin_chunks.append(padded)
            current_offset += len(padded)
            return bv_idx

        for img_idx, (png_bytes, _img_name) in enumerate(self.embedded_image_bytes):
            bv_idx = append_buffer_view(png_bytes, None)
            self.images[img_idx]["bufferView"] = bv_idx

        for mesh_name, prim_list in self.meshes:
            gltf_prims: list[dict[str, Any]] = []
            for prim in prim_list:
                v_count = prim.vertex_count
                total_verts += v_count
                total_tris += prim.triangle_count

                p_min = prim.positions.min(axis=0)
                p_max = prim.positions.max(axis=0)
                global_min = np.minimum(global_min, p_min)
                global_max = np.maximum(global_max, p_max)

                pos_bv = append_buffer_view(prim.positions.astype("<f4").tobytes(), ARRAY_BUFFER)
                pos_acc = len(accessors)
                accessors.append(
                    {
                        "bufferView": pos_bv,
                        "componentType": COMPONENT_FLOAT,
                        "count": v_count,
                        "type": "VEC3",
                        "min": [float(x) for x in p_min],
                        "max": [float(x) for x in p_max],
                    }
                )

                nrm_bv = append_buffer_view(prim.normals.astype("<f4").tobytes(), ARRAY_BUFFER)
                nrm_acc = len(accessors)
                accessors.append(
                    {
                        "bufferView": nrm_bv,
                        "componentType": COMPONENT_FLOAT,
                        "count": v_count,
                        "type": "VEC3",
                    }
                )

                uv_bv = append_buffer_view(prim.uvs.astype("<f4").tobytes(), ARRAY_BUFFER)
                uv_acc = len(accessors)
                accessors.append(
                    {
                        "bufferView": uv_bv,
                        "componentType": COMPONENT_FLOAT,
                        "count": v_count,
                        "type": "VEC2",
                    }
                )

                if v_count <= 65535:
                    idx_bytes = prim.indices.astype("<u2").tobytes()
                    idx_comp = COMPONENT_UNSIGNED_SHORT
                else:
                    idx_bytes = prim.indices.astype("<u4").tobytes()
                    idx_comp = COMPONENT_UNSIGNED_INT

                idx_bv = append_buffer_view(idx_bytes, ELEMENT_ARRAY_BUFFER)
                idx_acc = len(accessors)
                accessors.append(
                    {
                        "bufferView": idx_bv,
                        "componentType": idx_comp,
                        "count": int(prim.indices.shape[0]),
                        "type": "SCALAR",
                    }
                )

                gltf_prims.append(
                    {
                        "attributes": {
                            "POSITION": pos_acc,
                            "NORMAL": nrm_acc,
                            "TEXCOORD_0": uv_acc,
                        },
                        "indices": idx_acc,
                        "material": prim.material_index,
                    }
                )
            gltf_meshes.append({"name": mesh_name, "primitives": gltf_prims})

        bin_blob = b"".join(bin_chunks)
        bin_pad = (4 - (len(bin_blob) % 4)) % 4
        bin_blob += b"\x00" * bin_pad

        gltf_doc: dict[str, Any] = {
            "asset": {"version": "2.0", "generator": self.generator},
            "scene": 0,
            "scenes": [{"name": "M16Scene", "nodes": self.root_node_indices}],
            "nodes": self.nodes,
            "meshes": gltf_meshes,
            "materials": self.materials,
            "accessors": accessors,
            "bufferViews": buffer_views,
            "buffers": [{"byteLength": len(bin_blob)}],
        }
        if self.textures:
            gltf_doc["textures"] = self.textures
            gltf_doc["images"] = self.images
            gltf_doc["samplers"] = self.samplers

        json_raw = json.dumps(gltf_doc, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
        json_pad = (4 - (len(json_raw) % 4)) % 4
        json_blob = json_raw + (b" " * json_pad)

        total_len = 12 + 8 + len(json_blob) + 8 + len(bin_blob)
        header = struct.pack("<III", GLTF_MAGIC, GLTF_VERSION, total_len)
        json_chunk_hdr = struct.pack("<II", len(json_blob), CHUNK_TYPE_JSON)
        bin_chunk_hdr = struct.pack("<II", len(bin_blob), CHUNK_TYPE_BIN)
        glb_bytes = header + json_chunk_hdr + json_blob + bin_chunk_hdr + bin_blob

        stats = {
            "triangleCount": total_tris,
            "vertexCount": total_verts,
            "byteSize": len(glb_bytes),
            "sha256": hashlib.sha256(glb_bytes).hexdigest(),
            "aabbMin": [round(float(x), 4) for x in global_min],
            "aabbMax": [round(float(x), 4) for x in global_max],
            "nodeNames": [n["name"] for n in self.nodes],
            "materialNames": [m["name"] for m in self.materials],
        }
        return glb_bytes, stats


def build_hero_scooter_1p_glb(atlas_png_bytes: bytes | None = None) -> tuple[bytes, dict[str, Any]]:
    """
    Synthesizes m16_hero_scooter_1p.glb (+Z forward, +Y up, wheelbase = 1.26 m):
      scooter_root -> scooter_lean_pivot -> scooter_fork_steer_pivot ->
        (handlebar_grip_L, handlebar_grip_R, brake_lever_L, brake_lever_R,
         dash_lcd_screen, mirror_rtt_L, mirror_rtt_R, windscreen_rain_mesh)
      scooter_lean_pivot -> rear_rack_pivot ->
        (topbox_body, topbox_lid_hinge, topbox_latch)
    """
    b = GlbSceneBuilder()
    atlas_tex_idx: int | None = None
    if atlas_png_bytes is not None:
        atlas_tex_idx = b.add_embedded_png_texture(atlas_png_bytes, "pbr_tw_scooter_topbox_atlas_2k")

    mat_atlas_body = b.add_material(
        "mat_scooter_atlas_body",
        (0.95, 0.96, 0.96, 1.0) if atlas_tex_idx is not None else (0.09, 0.36, 0.38, 1.0),
        metallic=0.10,
        roughness=0.26,
        base_color_texture_index=atlas_tex_idx,
        runtime_slot_tag="pbr_tw_scooter_topbox_atlas_2k",
    )
    mat_dark_trim = b.add_material("mat_scooter_dark_trim", (0.11, 0.12, 0.13, 1.0), 0.08, 0.62)
    mat_epe_foil = b.add_material(
        "mat_topbox_epe_foil",
        (0.84, 0.88, 0.91, 1.0),
        metallic=0.68,
        roughness=0.30,
        emissive=(0.10, 0.12, 0.14),
    )
    mat_seat_vinyl = b.add_material("mat_scooter_seat_vinyl", (0.08, 0.08, 0.09, 1.0), 0.02, 0.72)
    mat_tire_rubber = b.add_material("mat_scooter_tire_rubber", (0.07, 0.07, 0.08, 1.0), 0.0, 0.84)
    mat_chrome = b.add_material("mat_scooter_chrome_metal", (0.82, 0.84, 0.86, 1.0), 0.88, 0.20)
    mat_dash_lcd = b.add_material(
        "mat_scooter_dash_lcd",
        (0.06, 0.18, 0.22, 1.0),
        0.05,
        0.18,
        emissive=(0.10, 0.42, 0.48),
        runtime_slot_tag="scooter_dash_lcd_dynamic_texture",
    )
    mat_mirror_l = b.add_material(
        "mat_scooter_mirror_rtt_L",
        (0.88, 0.92, 0.95, 1.0),
        0.95,
        0.04,
        runtime_slot_tag="scooter_mirror_rtt_left",
    )
    mat_mirror_r = b.add_material(
        "mat_scooter_mirror_rtt_R",
        (0.88, 0.92, 0.95, 1.0),
        0.95,
        0.04,
        runtime_slot_tag="scooter_mirror_rtt_right",
    )
    mat_windscreen = b.add_material(
        "mat_scooter_windscreen_glass",
        (0.84, 0.93, 0.98, 0.34),
        0.05,
        0.09,
        alpha_mode="BLEND",
        double_sided=True,
        runtime_slot_tag="scooter_windscreen_rain_shader",
    )
    mat_taillight = b.add_material(
        "mat_scooter_led_taillight",
        (0.75, 0.06, 0.06, 1.0),
        0.05,
        0.22,
        emissive=(0.85, 0.05, 0.04),
    )

    # UV atlas sub-regions matching the REAL Nano Banana 3 pbr_tw_scooter_topbox_atlas_2k.png
    # top-down normalized (u, v_top) layout (glTF TEXCOORD_0 top-left origin).
    uv_teal_fairing = (0.025, 0.335, 0.490, 0.488)   # 東榮速配 panel A (dark teal + yellow chevron)
    uv_panel_b = (0.510, 0.508, 0.975, 0.662)        # 東榮速配 mirrored chevron panel B
    uv_shanmao = (0.025, 0.508, 0.490, 0.662)        # 山貓快遞 alternate carrier side panel
    uv_topbox_brand = (0.025, 0.785, 0.242, 0.870)   # 保溫快遞 INSULATED DELIVERY badge
    uv_topbox_shanmao = (0.025, 0.882, 0.242, 0.974) # 山貓快遞 · 專用配送箱 badge
    uv_chevron_strip = (0.025, 0.684, 0.552, 0.760)  # retroreflective red/white rear warning chevron
    uv_plain_teal = (0.032, 0.587, 0.108, 0.663)     # uniform dark-teal panel base (no duplicate badge text)
    # Lid badge is seen from the BACK of the double-sided quad when the lid is open (mirrored in geometry),
    # so flip U on the lid copy and preserve the atlas 2.55:1 aspect ratio.
    uv_topbox_brand_lid = (0.242, 0.785, 0.025, 0.870)
    uv_plate_m16 = (0.035, 0.035, 0.305, 0.178)      # 台灣省 M16-8829 white license plate
    uv_front_emblem = (0.672, 0.035, 0.812, 0.175)   # 東榮速配 125 front shield emblem
    uv_front_emblem_alt = (0.832, 0.035, 0.966, 0.178) # 山貓快遞 125cc hex emblem

    # Chassis & step-through cowling attached to scooter_lean_pivot (origin [0, 0, 0])
    body_atlas_parts = [
        # Sculpted front leg-shield apron (+Z front)
        make_beveled_box((0.0, 0.58, 0.35), (0.42, 0.56, 0.24), 0.035, uv_teal_fairing, 0.84, 0.78),
        # Lower aerodynamic chin nose & front mudguard
        make_beveled_box((0.0, 0.35, 0.56), (0.24, 0.14, 0.28), 0.028, uv_teal_fairing, 0.85, 0.70),
        # Rear side body cowlings (L & R tapered flanks)
        make_beveled_box((0.15, 0.56, -0.32), (0.14, 0.24, 0.66), 0.028, uv_teal_fairing, 0.86, 0.92),
        make_beveled_box((-0.15, 0.56, -0.32), (0.14, 0.24, 0.66), 0.028, uv_panel_b, 0.86, 0.92),
        # Taiwanese white license plate M16-8829 mounted clear behind the rear tire sweep (tire rear edge z=-0.867)
        # planar quad so characters are 100% sharp & unclipped from every rear camera angle.
        make_quad((0.125, 0.375, -0.886), (-0.125, 0.375, -0.886), (-0.125, 0.505, -0.886), (0.125, 0.505, -0.886), uv_plate_m16),
        # Front shield emblem `東榮速配 125` circle seated on the leg-shield apron (+Z front)
        make_quad((-0.095, 0.51, 0.474), (0.095, 0.51, 0.474), (0.095, 0.70, 0.474), (-0.095, 0.70, 0.474), uv_front_emblem),
    ]
    body_trim_parts = [
        # Step-through flat courier floorboard (腳踏板)
        make_beveled_box((0.0, 0.26, 0.04), (0.40, 0.07, 0.52), 0.015),
        # Inner knee shield & bag hook console
        make_beveled_box((0.0, 0.55, 0.23), (0.34, 0.46, 0.08), 0.016),
        # CVT transmission & airbox housing on left rear swingarm
        make_beveled_box((0.14, 0.24, -0.44), (0.11, 0.16, 0.42), 0.024),
        # Exhaust muffler canister on right rear
        make_cylinder((-0.16, 0.23, -0.26), (-0.17, 0.28, -0.68), 0.052, 0.058, 14),
        # Rear mudflap fender extension & license plate backing bracket (extends behind tire to carry the plate)
        make_beveled_box((0.0, 0.36, -0.80), (0.20, 0.20, 0.14), 0.012),
        make_beveled_box((0.0, 0.44, -0.876), (0.264, 0.142, 0.016), 0.003),
    ]
    seat_parts = [
        make_beveled_box((0.0, 0.72, -0.24), (0.33, 0.13, 0.58), 0.038, (0.0, 0.0, 1.0, 1.0), 0.88, 0.85),
    ]
    rear_wheel_tire_parts = [
        # Rear wheel axle at z = -0.63, y = 0.24 (wheelbase = 1.26 m -> front axle z = +0.63)
        make_torus_tire_x_axis((0.0, 0.24, -0.63), 0.175, 0.062, 22, 10),
    ]
    rear_wheel_metal_parts = [
        make_cylinder((-0.045, 0.24, -0.63), (0.045, 0.24, -0.63), 0.12, 0.12, 16),
        # Twin rear coil/damper struts
        make_cylinder((0.11, 0.26, -0.61), (0.11, 0.52, -0.52), 0.022, 0.022, 10),
        make_cylinder((-0.11, 0.26, -0.61), (-0.11, 0.52, -0.52), 0.022, 0.022, 10),
    ]
    tail_led_parts = [
        make_beveled_box((0.0, 0.60, -0.67), (0.24, 0.075, 0.04), 0.010),
    ]

    chassis_mesh_idx = b.add_mesh(
        "scooter_chassis_mesh",
        [
            merge_primitives(body_atlas_parts, mat_atlas_body),
            merge_primitives(body_trim_parts, mat_dark_trim),
            merge_primitives(seat_parts, mat_seat_vinyl),
            merge_primitives(rear_wheel_tire_parts, mat_tire_rubber),
            merge_primitives(rear_wheel_metal_parts, mat_chrome),
            merge_primitives(tail_led_parts, mat_taillight),
        ],
    )

    # Fork + handlebar cowling + front wheel local to scooter_fork_steer_pivot at (0, 0.76, 0.43)
    # Front axle world (0, 0.24, 0.63) -> local to (0, 0.76, 0.43) is (0, -0.52, +0.20)
    fork_cowling_parts = [
        make_beveled_box((0.0, 0.19, 0.02), (0.48, 0.15, 0.20), 0.028, uv_teal_fairing, 0.90, 0.82),
    ]
    fork_trim_parts = [
        make_beveled_box((0.0, 0.17, -0.06), (0.36, 0.13, 0.10), 0.018),
    ]
    fork_metal_parts = [
        # Left & right telescopic front fork tubes down to front axle (0, -0.52, 0.20)
        make_cylinder((0.09, 0.02, 0.03), (0.09, -0.52, 0.20), 0.022, 0.020, 12),
        make_cylinder((-0.09, 0.02, 0.03), (-0.09, -0.52, 0.20), 0.022, 0.020, 12),
        # Front wheel rim & brake rotor
        make_cylinder((-0.042, -0.52, 0.20), (0.042, -0.52, 0.20), 0.12, 0.12, 16),
        make_cylinder((0.048, -0.52, 0.20), (0.056, -0.52, 0.20), 0.095, 0.095, 16),
        # Exposed handlebar steel center bars
        make_cylinder((0.12, 0.18, -0.01), (0.25, 0.18, -0.03), 0.014, 0.014, 10),
        make_cylinder((-0.12, 0.18, -0.01), (-0.25, 0.18, -0.03), 0.014, 0.014, 10),
    ]
    fork_tire_parts = [
        make_torus_tire_x_axis((0.0, -0.52, 0.20), 0.175, 0.060, 22, 10),
    ]
    fork_mesh_idx = b.add_mesh(
        "scooter_fork_assembly_mesh",
        [
            merge_primitives(fork_cowling_parts, mat_atlas_body),
            merge_primitives(fork_trim_parts, mat_dark_trim),
            merge_primitives(fork_metal_parts, mat_chrome),
            merge_primitives(fork_tire_parts, mat_tire_rubber),
        ],
    )

    # Individual child meshes under scooter_fork_steer_pivot (exact 0.70 m total handlebar span: +/-0.35 m)
    grip_l_mesh = b.add_mesh(
        "handlebar_grip_L_mesh",
        [merge_primitives([make_cylinder((0.0, 0.0, 0.0), (0.11, 0.0, -0.015), 0.020, 0.021, 12)], mat_dark_trim)],
    )
    grip_r_mesh = b.add_mesh(
        "handlebar_grip_R_mesh",
        [merge_primitives([make_cylinder((0.0, 0.0, 0.0), (-0.11, 0.0, -0.015), 0.020, 0.021, 12)], mat_dark_trim)],
    )
    lever_l_mesh = b.add_mesh(
        "brake_lever_L_mesh",
        [merge_primitives([make_cylinder((0.0, 0.0, 0.0), (0.10, -0.008, 0.022), 0.008, 0.006, 8)], mat_chrome)],
    )
    lever_r_mesh = b.add_mesh(
        "brake_lever_R_mesh",
        [merge_primitives([make_cylinder((0.0, 0.0, 0.0), (-0.10, -0.008, 0.022), 0.008, 0.006, 8)], mat_chrome)],
    )

    # Diegetic LCD dash screen facing 1P rider (-Z / +Y tilt)
    lcd_quad = make_quad(
        (0.085, -0.032, -0.018),
        (-0.085, -0.032, -0.018),
        (-0.085, 0.032, 0.018),
        (0.085, 0.032, 0.018),
    )
    dash_lcd_mesh = b.add_mesh("dash_lcd_screen_mesh", [merge_primitives([lcd_quad], mat_dash_lcd)])

    # Dual live RTT side mirrors (stalk + housing + planar RTT reflective quad facing rider -Z)
    def build_mirror_mesh(side_x: float, rtt_mat: int, name: str) -> int:
        stalk = make_cylinder((0.0, 0.0, 0.0), (side_x * 0.08, 0.14, 0.02), 0.007, 0.006, 8)
        housing = make_beveled_box((side_x * 0.12, 0.16, 0.024), (0.13, 0.082, 0.026), 0.008)
        gx = side_x * 0.12
        mirror_face = make_quad(
            (gx + 0.056, 0.126, 0.009),
            (gx - 0.056, 0.126, 0.009),
            (gx - 0.056, 0.194, 0.009),
            (gx + 0.056, 0.194, 0.009),
        )
        return b.add_mesh(
            name,
            [
                merge_primitives([stalk], mat_chrome),
                merge_primitives([housing], mat_dark_trim),
                merge_primitives([mirror_face], rtt_mat),
            ],
        )

    mirror_l_mesh = build_mirror_mesh(1.0, mat_mirror_l, "mirror_rtt_L_mesh")
    mirror_r_mesh = build_mirror_mesh(-1.0, mat_mirror_r, "mirror_rtt_R_mesh")

    windscreen_geom = make_curved_windscreen(0.44, 0.26, 0.052, 0.085, (0.0, 0.0, 0.0), 16, 10)
    windscreen_mesh = b.add_mesh(
        "windscreen_rain_surface_mesh",
        [merge_primitives([windscreen_geom], mat_windscreen)],
    )

    # Rear tubular steel carrier rack & insulated delivery top-box (宅配保溫後箱)
    # Rear axle is at z = -0.63; statutory rear overhang <= 0.50 m -> box rear face at z = -1.00 (0.37 m <= 0.50 m!)
    # Includes diagonal tubular support struts anchoring the carrier firmly to the rear chassis subframe.
    rack_tubes = [
        make_cylinder((0.13, 0.0, 0.10), (0.13, 0.0, -0.38), 0.014, 0.014, 8),
        make_cylinder((-0.13, 0.0, 0.10), (-0.13, 0.0, -0.38), 0.014, 0.014, 8),
        make_cylinder((-0.14, 0.0, -0.06), (0.14, 0.0, -0.06), 0.013, 0.013, 8),
        make_cylinder((-0.14, 0.0, -0.32), (0.14, 0.0, -0.32), 0.013, 0.013, 8),
        make_cylinder((0.13, 0.0, -0.30), (0.14, -0.18, 0.02), 0.012, 0.012, 8),
        make_cylinder((-0.13, 0.0, -0.30), (-0.14, -0.18, 0.02), 0.012, 0.012, 8),
        make_cylinder((0.13, 0.0, 0.06), (0.14, -0.14, 0.14), 0.012, 0.012, 8),
        make_cylinder((-0.13, 0.0, 0.06), (-0.14, -0.14, 0.14), 0.012, 0.012, 8),
    ]
    rack_mesh = b.add_mesh("rear_rack_frame_mesh", [merge_primitives(rack_tubes, mat_chrome)])

    # Top-box hollow tub walls (so opening topbox_lid_hinge reveals genuine 3D insulated interior cavity!)
    tb_w, tb_h, tb_d, wall = 0.48, 0.34, 0.44, 0.026
    topbox_atlas_walls = [
        # Left, right, front (+Z), rear (-Z) insulated outer shells + retroreflective chevron strip
        make_beveled_box((tb_w * 0.5 - wall * 0.5, tb_h * 0.5, 0.0), (wall, tb_h, tb_d), 0.008, uv_teal_fairing),
        make_beveled_box((-tb_w * 0.5 + wall * 0.5, tb_h * 0.5, 0.0), (wall, tb_h, tb_d), 0.008, uv_panel_b),
        make_beveled_box((0.0, tb_h * 0.5, tb_d * 0.5 - wall * 0.5), (tb_w - wall, tb_h, wall), 0.008, uv_shanmao),
        make_beveled_box((0.0, tb_h * 0.5, -tb_d * 0.5 + wall * 0.5), (tb_w - wall, tb_h, wall), 0.008, uv_plain_teal),
        # Retroreflective red/white chevron band wrapping the lower rear shell
        make_beveled_box((0.0, 0.034, -tb_d * 0.5 - 0.002), (tb_w - wall, 0.045, 0.004), 0.001, uv_chevron_strip),
        # Single centered `保溫快遞 / INSULATED DELIVERY` plaque, seated ~4 cm below the latch and
        # clearly above the red/white chevron strip (latch bottom y=0.339 -> plaque top y=0.296).
        make_quad((0.165, 0.163, -tb_d * 0.5 - 0.006), (-0.165, 0.163, -tb_d * 0.5 - 0.006), (-0.165, 0.296, -tb_d * 0.5 - 0.006), (0.165, 0.296, -tb_d * 0.5 - 0.006), uv_topbox_brand),
    ]
    topbox_liner_floor = [
        make_beveled_box((0.0, 0.02, 0.0), (tb_w - wall, 0.04, tb_d - wall), 0.006),
    ]
    # Silver EPE thermal foil cavity liner (銀色保冷鋁箔內襯): floor + four inner walls visible with the lid open 92 deg.
    topbox_foil_liner = [
        make_beveled_box((0.0, 0.045, 0.0), (tb_w - wall * 1.9, 0.012, tb_d - wall * 1.9), 0.002),
        make_beveled_box((-tb_w * 0.5 + wall + 0.004, 0.19, 0.0), (0.008, 0.26, tb_d - wall * 1.9), 0.002),
        make_beveled_box((tb_w * 0.5 - wall - 0.004, 0.19, 0.0), (0.008, 0.26, tb_d - wall * 1.9), 0.002),
        make_beveled_box((0.0, 0.19, tb_d * 0.5 - wall - 0.004), (tb_w - wall * 1.9, 0.26, 0.008), 0.002),
        make_beveled_box((0.0, 0.19, -tb_d * 0.5 + wall + 0.004), (tb_w - wall * 1.9, 0.26, 0.008), 0.002),
    ]
    topbox_body_mesh = b.add_mesh(
        "topbox_body_mesh",
        [
            merge_primitives(topbox_atlas_walls, mat_atlas_body),
            merge_primitives(topbox_liner_floor, mat_dark_trim),
            merge_primitives(topbox_foil_liner, mat_epe_foil),
        ],
    )

    # Hinged insulated lid pivoted at front top edge of top-box (0, tb_h, +tb_d * 0.5)
    lid_shell = [
        make_beveled_box((0.0, 0.032, -tb_d * 0.5), (tb_w + 0.012, 0.064, tb_d + 0.012), 0.014, uv_panel_b),
        # Insulated top-box lid top badge (`保溫快遞 INSULATED DELIVERY`) — aspect-correct 0.34 x 0.133 m,
        # U-flipped so it reads correctly through the open lid's rear-facing backside.
        make_quad((0.17, 0.0645, -tb_d * 0.5 - 0.0665), (-0.17, 0.0645, -tb_d * 0.5 - 0.0665), (-0.17, 0.0645, -tb_d * 0.5 + 0.0665), (0.17, 0.0645, -tb_d * 0.5 + 0.0665), uv_topbox_brand_lid),
    ]
    lid_gasket = [
        make_beveled_box((0.0, 0.004, -tb_d * 0.5), (tb_w - 0.02, 0.012, tb_d - 0.02), 0.004),
    ]
    topbox_lid_mesh = b.add_mesh(
        "topbox_lid_mesh",
        [
            merge_primitives(lid_shell, mat_atlas_body),
            merge_primitives(lid_gasket, mat_dark_trim),
        ],
    )

    # Recessed stainless toggle latch on rear closure face
    latch_parts = [
        make_beveled_box((0.0, 0.0, 0.0), (0.068, 0.092, 0.022), 0.004),
    ]
    topbox_latch_mesh = b.add_mesh("topbox_latch_mesh", [merge_primitives(latch_parts, mat_chrome)])

    # Assemble EXACT required pivot hierarchy
    n_root = b.add_node("scooter_root", (0.0, 0.0, 0.0))
    n_lean = b.add_node("scooter_lean_pivot", (0.0, 0.0, 0.0), mesh_index=chassis_mesh_idx, parent_index=n_root)

    n_fork = b.add_node(
        "scooter_fork_steer_pivot",
        (0.0, 0.76, 0.43),
        mesh_index=fork_mesh_idx,
        parent_index=n_lean,
    )
    b.add_node("handlebar_grip_L", (0.24, 0.18, -0.025), mesh_index=grip_l_mesh, parent_index=n_fork)
    b.add_node("handlebar_grip_R", (-0.24, 0.18, -0.025), mesh_index=grip_r_mesh, parent_index=n_fork)
    b.add_node("brake_lever_L", (0.23, 0.175, 0.015), mesh_index=lever_l_mesh, parent_index=n_fork)
    b.add_node("brake_lever_R", (-0.23, 0.175, 0.015), mesh_index=lever_r_mesh, parent_index=n_fork)
    b.add_node("dash_lcd_screen", (0.0, 0.215, -0.032), mesh_index=dash_lcd_mesh, parent_index=n_fork)
    b.add_node("mirror_rtt_L", (0.18, 0.24, 0.01), mesh_index=mirror_l_mesh, parent_index=n_fork)
    b.add_node("mirror_rtt_R", (-0.18, 0.24, 0.01), mesh_index=mirror_r_mesh, parent_index=n_fork)
    b.add_node("windscreen_rain_mesh", (0.0, 0.255, 0.085), mesh_index=windscreen_mesh, parent_index=n_fork)

    n_rack = b.add_node(
        "rear_rack_pivot",
        (0.0, 0.72, -0.54),
        mesh_index=rack_mesh,
        parent_index=n_lean,
    )
    b.add_node("topbox_body", (0.0, 0.015, -0.22), mesh_index=topbox_body_mesh, parent_index=n_rack)
    b.add_node("topbox_lid_hinge", (0.0, 0.355, 0.0), mesh_index=topbox_lid_mesh, parent_index=n_rack)
    b.add_node("topbox_latch", (0.0, 0.385, -0.445), mesh_index=topbox_latch_mesh, parent_index=n_rack)

    return b.compile_glb_bytes()


def build_rockfall_control_kit_glb() -> tuple[bytes, dict[str, Any]]:
    """
    Synthesizes m16_rockfall_control_kit.glb (<= 4,800 tris, <= 0.7 MB):
      - Portable solar-powered wheeled LED signal trailer:
          signal_head_pivot -> (led_red_mesh, led_green_mesh, countdown_digit_mesh)
      - jersey_barrier_01 (sloped New Jersey concrete barrier with forklift drainage cutouts)
      - tw_cone_01 (orange PVC cone with weighted black base & dual retroreflective collars)
      - tripod_warning_board (前方落石 · 單線雙向管制 folding tripod sign)
    """
    b = GlbSceneBuilder()

    mat_galv_steel = b.add_material("mat_trailer_galvanized_steel", (0.64, 0.67, 0.69, 1.0), 0.78, 0.36)
    mat_safety_yellow = b.add_material("mat_trailer_safety_yellow", (0.90, 0.68, 0.08, 1.0), 0.15, 0.42)
    mat_signal_housing = b.add_material("mat_signal_black_housing", (0.09, 0.10, 0.11, 1.0), 0.10, 0.58)
    mat_solar_cell = b.add_material("mat_solar_pv_panel", (0.06, 0.11, 0.24, 1.0), 0.35, 0.18)
    mat_rubber = b.add_material("mat_kit_rubber_black", (0.08, 0.08, 0.09, 1.0), 0.0, 0.86)
    mat_led_red = b.add_material(
        "mat_signal_led_red",
        (0.92, 0.08, 0.06, 1.0),
        0.02,
        0.20,
        emissive=(0.95, 0.06, 0.04),
    )
    mat_led_green = b.add_material(
        "mat_signal_led_green",
        (0.06, 0.88, 0.32, 1.0),
        0.02,
        0.20,
        emissive=(0.05, 0.90, 0.30),
    )
    mat_countdown = b.add_material(
        "mat_signal_countdown_matrix",
        (0.08, 0.07, 0.04, 1.0),
        0.05,
        0.22,
        emissive=(0.88, 0.62, 0.08),
        runtime_slot_tag="rockfall_countdown_digit_dynamic_texture",
    )
    mat_concrete = b.add_material("mat_jersey_weathered_concrete", (0.58, 0.57, 0.55, 1.0), 0.0, 0.88)
    mat_cone_orange = b.add_material("mat_tw_cone_orange", (0.94, 0.30, 0.05, 1.0), 0.02, 0.44)
    mat_reflective_white = b.add_material("mat_retroreflective_white", (0.94, 0.95, 0.96, 1.0), 0.08, 0.18)
    mat_warning_face = b.add_material(
        "mat_tripod_warning_board_face",
        (0.95, 0.72, 0.10, 1.0),
        0.08,
        0.34,
        runtime_slot_tag="rockfall_warning_board_sign_texture",
    )

    # 1. Wheeled solar signal trailer base
    trailer_yellow_parts = [
        make_beveled_box((0.0, 0.36, 0.0), (1.06, 0.12, 1.32), 0.018),
        make_beveled_box((0.0, 0.66, -0.18), (0.68, 0.48, 0.56), 0.020),
    ]
    trailer_steel_parts = [
        # Tow drawbar (+Z) & telescoping vertical mast + 4 corner outrigger legs
        make_cylinder((0.0, 0.34, 0.66), (0.0, 0.34, 1.24), 0.032, 0.028, 8),
        make_cylinder((0.0, 0.42, 0.18), (0.0, 2.55, 0.18), 0.048, 0.038, 12),
        make_cylinder((0.0, 2.55, 0.18), (0.0, 2.98, 0.18), 0.034, 0.030, 10),
        make_cylinder((0.52, 0.02, 0.62), (0.52, 0.38, 0.62), 0.022, 0.022, 8),
        make_cylinder((-0.52, 0.02, 0.62), (-0.52, 0.38, 0.62), 0.022, 0.022, 8),
        make_cylinder((0.52, 0.02, -0.62), (0.52, 0.38, -0.62), 0.022, 0.022, 8),
        make_cylinder((-0.52, 0.02, -0.62), (-0.52, 0.38, -0.62), 0.022, 0.022, 8),
        # Wheel hubs
        make_cylinder((0.54, 0.24, -0.05), (0.62, 0.24, -0.05), 0.13, 0.13, 12),
        make_cylinder((-0.54, 0.24, -0.05), (-0.62, 0.24, -0.05), 0.13, 0.13, 12),
        # Tilted solar array frame backing at mast apex
        make_beveled_box((0.0, 3.04, 0.18), (0.94, 0.035, 0.68), 0.008),
    ]
    trailer_tire_parts = [
        make_torus_tire_x_axis((0.58, 0.24, -0.05), 0.18, 0.058, 18, 8),
        make_torus_tire_x_axis((-0.58, 0.24, -0.05), 0.18, 0.058, 18, 8),
    ]
    solar_face = make_quad(
        (-0.44, 3.062, -0.13),
        (0.44, 3.062, -0.13),
        (0.44, 3.062, 0.49),
        (-0.44, 3.062, 0.49),
    )

    trailer_mesh = b.add_mesh(
        "signal_trailer_chassis_mesh",
        [
            merge_primitives(trailer_yellow_parts, mat_safety_yellow),
            merge_primitives(trailer_steel_parts, mat_galv_steel),
            merge_primitives(trailer_tire_parts, mat_rubber),
            merge_primitives([solar_face], mat_solar_cell),
        ],
    )

    # Signal head housing & sun hoods local to signal_head_pivot at (0.0, 2.15, 0.24)
    head_housing_parts = [
        make_beveled_box((0.0, 0.0, 0.0), (0.44, 1.06, 0.18), 0.020),
        # Sun visors above Red (+0.34 Y), Countdown (0.0 Y), Green (-0.34 Y)
        make_cylinder((0.0, 0.34, 0.09), (0.0, 0.34, 0.22), 0.135, 0.135, 14, caps=False),
        make_cylinder((0.0, -0.34, 0.09), (0.0, -0.34, 0.22), 0.135, 0.135, 14, caps=False),
    ]
    head_mesh = b.add_mesh("signal_head_housing_mesh", [merge_primitives(head_housing_parts, mat_signal_housing)])

    red_disc = make_cylinder((0.0, 0.0, 0.0), (0.0, 0.0, 0.018), 0.118, 0.118, 16)
    led_red_mesh_idx = b.add_mesh("led_red_lens_mesh", [merge_primitives([red_disc], mat_led_red)])

    green_disc = make_cylinder((0.0, 0.0, 0.0), (0.0, 0.0, 0.018), 0.118, 0.118, 16)
    led_green_mesh_idx = b.add_mesh("led_green_lens_mesh", [merge_primitives([green_disc], mat_led_green)])

    digit_quad = make_quad(
        (-0.13, -0.13, 0.012),
        (0.13, -0.13, 0.012),
        (0.13, 0.13, 0.012),
        (-0.13, 0.13, 0.012),
    )
    countdown_mesh_idx = b.add_mesh("countdown_digit_panel_mesh", [merge_primitives([digit_quad], mat_countdown)])

    # 2. Sloped precast New Jersey concrete barrier (2.0 m modular segment)
    jersey_parts = [
        # Wide lower footing
        make_beveled_box((0.0, 0.11, 0.0), (0.60, 0.22, 1.98), 0.018, top_taper_x=0.72),
        # Tapered upper stem wall
        make_beveled_box((0.0, 0.54, 0.0), (0.38, 0.66, 1.98), 0.018, top_taper_x=0.48),
    ]
    jersey_mesh_idx = b.add_mesh("jersey_barrier_01_mesh", [merge_primitives(jersey_parts, mat_concrete)])

    # 3. 72 cm Taiwanese reflective PVC traffic cone (tw_cone_01)
    cone_base = [make_beveled_box((0.0, 0.022, 0.0), (0.36, 0.044, 0.36), 0.008)]
    cone_orange = [
        make_cylinder((0.0, 0.04, 0.0), (0.0, 0.28, 0.0), 0.135, 0.098, 14, caps=False),
        make_cylinder((0.0, 0.39, 0.0), (0.0, 0.47, 0.0), 0.081, 0.068, 14, caps=False),
        make_cylinder((0.0, 0.58, 0.0), (0.0, 0.72, 0.0), 0.052, 0.032, 14, caps=True),
    ]
    cone_collars = [
        make_cylinder((0.0, 0.28, 0.0), (0.0, 0.39, 0.0), 0.099, 0.082, 14, caps=False),
        make_cylinder((0.0, 0.47, 0.0), (0.0, 0.58, 0.0), 0.069, 0.053, 14, caps=False),
    ]
    cone_mesh_idx = b.add_mesh(
        "tw_cone_01_mesh",
        [
            merge_primitives(cone_base, mat_rubber),
            merge_primitives(cone_orange, mat_cone_orange),
            merge_primitives(cone_collars, mat_reflective_white),
        ],
    )

    # 4. Folding tripod advance warning board (前方落石 · 單線雙向管制)
    tripod_legs = [
        make_cylinder((-0.38, 0.0, 0.24), (0.0, 1.38, 0.0), 0.015, 0.013, 8),
        make_cylinder((0.38, 0.0, 0.24), (0.0, 1.38, 0.0), 0.015, 0.013, 8),
        make_cylinder((0.0, 0.0, -0.46), (0.0, 1.38, 0.0), 0.015, 0.013, 8),
        make_beveled_box((0.0, 1.02, 0.11), (0.76, 0.76, 0.024), 0.008),
    ]
    board_face = make_quad(
        (-0.35, 0.67, 0.125),
        (0.35, 0.67, 0.125),
        (0.35, 1.37, 0.125),
        (-0.35, 1.37, 0.125),
    )
    tripod_mesh_idx = b.add_mesh(
        "tripod_warning_board_mesh",
        [
            merge_primitives(tripod_legs, mat_galv_steel),
            merge_primitives([board_face], mat_warning_face),
        ],
    )

    n_kit_root = b.add_node("rockfall_control_kit_root", (0.0, 0.0, 0.0))
    n_trailer = b.add_node("signal_trailer_root", (0.0, 0.0, 0.0), mesh_index=trailer_mesh, parent_index=n_kit_root)
    n_head = b.add_node("signal_head_pivot", (0.0, 2.15, 0.24), mesh_index=head_mesh, parent_index=n_trailer)
    b.add_node("led_red_mesh", (0.0, 0.34, 0.092), mesh_index=led_red_mesh_idx, parent_index=n_head)
    b.add_node("led_green_mesh", (0.0, -0.34, 0.092), mesh_index=led_green_mesh_idx, parent_index=n_head)
    b.add_node("countdown_digit_mesh", (0.0, 0.0, 0.088), mesh_index=countdown_mesh_idx, parent_index=n_head)

    b.add_node("jersey_barrier_01", (2.2, 0.0, 0.0), mesh_index=jersey_mesh_idx, parent_index=n_kit_root)
    b.add_node("tw_cone_01", (-1.8, 0.0, 0.0), mesh_index=cone_mesh_idx, parent_index=n_kit_root)
    b.add_node("tripod_warning_board", (-3.2, 0.0, 0.0), mesh_index=tripod_mesh_idx, parent_index=n_kit_root)

    return b.compile_glb_bytes()


REQUIRED_SCOOTER_NODES = (
    "scooter_root",
    "scooter_lean_pivot",
    "scooter_fork_steer_pivot",
    "handlebar_grip_L",
    "handlebar_grip_R",
    "brake_lever_L",
    "brake_lever_R",
    "dash_lcd_screen",
    "mirror_rtt_L",
    "mirror_rtt_R",
    "windscreen_rain_mesh",
    "rear_rack_pivot",
    "topbox_body",
    "topbox_lid_hinge",
    "topbox_latch",
)

REQUIRED_ROCKFALL_NODES = (
    "signal_head_pivot",
    "led_red_mesh",
    "led_green_mesh",
    "countdown_digit_mesh",
    "jersey_barrier_01",
    "tw_cone_01",
    "tripod_warning_board",
)


def main() -> int:
    parser = argparse.ArgumentParser(description="Compile M16 glTF 2.0 binary (.glb) hero scooter & rockfall kit.")
    parser.add_argument("--out-dir", type=Path, required=True, help="Output directory for .glb files and manifest.")
    parser.add_argument(
        "--atlas-path",
        type=Path,
        default=None,
        help="Optional PNG path for pbr_tw_scooter_topbox_atlas_2k to embed directly inside hero scooter GLB.",
    )
    args = parser.parse_args()

    out_dir: Path = args.out_dir
    out_dir.mkdir(parents=True, exist_ok=True)

    atlas_bytes: bytes | None = None
    if args.atlas_path is not None and args.atlas_path.is_file():
        atlas_bytes = args.atlas_path.read_bytes()

    scooter_bytes, scooter_stats = build_hero_scooter_1p_glb(atlas_bytes)
    rockfall_bytes, rockfall_stats = build_rockfall_control_kit_glb()

    if scooter_stats["triangleCount"] > 14500:
        raise RuntimeError(f"Scooter triangle budget exceeded: {scooter_stats['triangleCount']} > 14500")
    if scooter_stats["byteSize"] > int(1.8 * 1024 * 1024):
        raise RuntimeError(f"Scooter byte budget exceeded: {scooter_stats['byteSize']} > 1.8 MiB")
    for req in REQUIRED_SCOOTER_NODES:
        if req not in scooter_stats["nodeNames"]:
            raise RuntimeError(f"Missing required scooter pivot node: {req}")

    if rockfall_stats["triangleCount"] > 4800:
        raise RuntimeError(f"Rockfall kit triangle budget exceeded: {rockfall_stats['triangleCount']} > 4800")
    if rockfall_stats["byteSize"] > int(0.7 * 1024 * 1024):
        raise RuntimeError(f"Rockfall kit byte budget exceeded: {rockfall_stats['byteSize']} > 0.7 MiB")
    for req in REQUIRED_ROCKFALL_NODES:
        if req not in rockfall_stats["nodeNames"]:
            raise RuntimeError(f"Missing required rockfall kit node: {req}")

    scooter_path = out_dir / "m16_hero_scooter_1p.glb"
    rockfall_path = out_dir / "m16_rockfall_control_kit.glb"
    manifest_path = out_dir / "m16_glb_manifest.json"

    scooter_path.write_bytes(scooter_bytes)
    rockfall_path.write_bytes(rockfall_bytes)

    manifest = {
        "schemaVersion": "m16.glb-manifest.v1",
        "coordinateConvention": "+Z forward, +Y up, right-handed meters",
        "assets": {
            "m16_hero_scooter_1p.glb": {
                **scooter_stats,
                "maxTrianglesCap": 14500,
                "maxBytesCap": int(1.8 * 1024 * 1024),
                "embeddedAtlas": atlas_bytes is not None,
                "requiredNodesVerified": list(REQUIRED_SCOOTER_NODES),
            },
            "m16_rockfall_control_kit.glb": {
                **rockfall_stats,
                "maxTrianglesCap": 4800,
                "maxBytesCap": int(0.7 * 1024 * 1024),
                "requiredNodesVerified": list(REQUIRED_ROCKFALL_NODES),
            },
        },
    }
    manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    print(
        f"[M16 GLB] Wrote {scooter_path.name} ({scooter_stats['triangleCount']} tris, {scooter_stats['byteSize']} B) "
        f"and {rockfall_path.name} ({rockfall_stats['triangleCount']} tris, {rockfall_stats['byteSize']} B)"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
