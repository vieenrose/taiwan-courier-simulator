#!/usr/bin/env python3
"""
Deterministic glTF 2.0 (.glb) Compiler & Procedural PBR Toolkit for M13.3 AA Assets.
Pure Python + numpy + PIL (zero Blender / zero external runtime deps).

Coordinate convention:
- Author all geometry in Babylon.js Left-Handed coordinates (+X right, +Y up, +Z forward).
- On export, glTF mirroring applies (-x, y, z), swaps triangle winding (a, c, b),
  and mirrors quaternions (qx, -qy, -qz, qw) so Babylon.js glTF loader restores
  the exact authored coordinates and node transforms.
"""

from __future__ import annotations

import io
import json
import math
import os
import struct
from dataclasses import dataclass, field
from typing import Callable, Dict, List, Optional, Sequence, Tuple

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

# ---------------------------------------------------------------------------
# Font discovery (local Noto CJK TC / AR PL UKai TW for crisp Taiwan signage)
# ---------------------------------------------------------------------------
FONT_CANDIDATES_SANS = [
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
    "/usr/share/fonts/truetype/droid/DroidSansFallbackFull.ttf",
]
FONT_CANDIDATES_SERIF = [
    "/usr/share/fonts/opentype/noto/NotoSerifCJK-Bold.ttc",
    "/usr/share/fonts/truetype/arphic/uming.ttc",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
]
FONT_CANDIDATES_CALLIGRAPHY = [
    "/usr/share/fonts/truetype/arphic/ukai.ttc",
    "/usr/share/fonts/opentype/noto/NotoSerifCJK-Bold.ttc",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
]


def load_cjk_font(size: int, style: str = "sans") -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    cands = (
        FONT_CANDIDATES_CALLIGRAPHY
        if style == "calligraphy"
        else FONT_CANDIDATES_SERIF
        if style == "serif"
        else FONT_CANDIDATES_SANS
    )
    for path in cands:
        if os.path.exists(path):
            try:
                # TTC index 1 is often TC in Noto CJK; index 0 works everywhere
                idx = 1 if path.endswith("NotoSansCJK-Bold.ttc") or path.endswith("NotoSerifCJK-Bold.ttc") else 0
                try:
                    return ImageFont.truetype(path, size=size, index=idx)
                except Exception:
                    return ImageFont.truetype(path, size=size, index=0)
            except Exception:
                continue
    return ImageFont.load_default()


# ---------------------------------------------------------------------------
# Color & Math helpers
# ---------------------------------------------------------------------------
def hex_to_linear(h: str, scale: float = 1.0) -> Tuple[float, float, float]:
    h = h.lstrip("#")
    r = ((int(h[0:2], 16) / 255.0) ** 2.2) * scale
    g = ((int(h[2:4], 16) / 255.0) ** 2.2) * scale
    b = ((int(h[4:6], 16) / 255.0) ** 2.2) * scale
    return (r, g, b)


def quat_from_euler_xyz(rx: float, ry: float, rz: float) -> Tuple[float, float, float, float]:
    cx, sx = math.cos(rx * 0.5), math.sin(rx * 0.5)
    cy, sy = math.cos(ry * 0.5), math.sin(ry * 0.5)
    cz, sz = math.cos(rz * 0.5), math.sin(rz * 0.5)
    return (
        sx * cy * cz + cx * sy * sz,
        cx * sy * cz - sx * cy * sz,
        cx * cy * sz + sx * sy * cz,
        cx * cy * cz - sx * sy * sz,
    )


def mirror_quat_x(q: Tuple[float, float, float, float]) -> List[float]:
    return [float(q[0]), float(-q[1]), float(-q[2]), float(q[3])]


def rot_matrix_xyz(rx: float, ry: float, rz: float) -> np.ndarray:
    cx, sx = math.cos(rx), math.sin(rx)
    cy, sy = math.cos(ry), math.sin(ry)
    cz, sz = math.cos(rz), math.sin(rz)
    Rx = np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]], dtype=np.float64)
    Ry = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]], dtype=np.float64)
    Rz = np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]], dtype=np.float64)
    return Rz @ Ry @ Rx


# ---------------------------------------------------------------------------
# Procedural PBR Image Generators (PIL + numpy -> PNG/JPEG bytes)
# ---------------------------------------------------------------------------
def encode_image(img: Image.Image, fmt: str = "PNG", quality: int = 90) -> Tuple[bytes, str]:
    buf = io.BytesIO()
    if fmt.upper() == "JPEG":
        img.convert("RGB").save(buf, format="JPEG", quality=quality, optimize=True)
        return buf.getvalue(), "image/jpeg"
    img.save(buf, format="PNG", optimize=True)
    return buf.getvalue(), "image/png"


def height_to_normal_png(height: np.ndarray, strength: float = 2.0) -> Tuple[bytes, str]:
    """Convert 2D float32 heightfield [0..1] into tangent-space normal map PNG."""
    h = height.astype(np.float32)
    dx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * 0.5 * strength
    dy = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * 0.5 * strength
    nx = -dx
    ny = -dy
    nz = np.ones_like(h)
    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    r = np.clip((nx * inv_len * 0.5 + 0.5) * 255.0, 0, 255).astype(np.uint8)
    g = np.clip((ny * inv_len * 0.5 + 0.5) * 255.0, 0, 255).astype(np.uint8)
    b = np.clip((nz * inv_len * 0.5 + 0.5) * 255.0, 0, 255).astype(np.uint8)
    rgb = np.stack([r, g, b], axis=-1)
    return encode_image(Image.fromarray(rgb, mode="RGB"), "PNG")


def make_metallic_roughness_png(
    roughness: np.ndarray, metallic: np.ndarray | float = 0.0
) -> Tuple[bytes, str]:
    """glTF metallicRoughnessTexture: G = roughness, B = metallic."""
    r_ch = np.zeros_like(roughness, dtype=np.uint8)
    g_ch = np.clip(roughness * 255.0, 0, 255).astype(np.uint8)
    if isinstance(metallic, (int, float)):
        b_ch = np.full_like(g_ch, int(np.clip(metallic * 255.0, 0, 255)))
    else:
        b_ch = np.clip(metallic * 255.0, 0, 255).astype(np.uint8)
    rgb = np.stack([r_ch, g_ch, b_ch], axis=-1)
    return encode_image(Image.fromarray(rgb, mode="RGB"), "PNG")


def make_uv2_ao_gradient_png(size: int = 128) -> Tuple[bytes, str]:
    """
    1D/2D baked cavity AO lookup map indexed by TEXCOORD_1 (UV2.x = cavity AO factor in [0..1]).
    glTF occlusionTexture reads R channel from TEXCOORD_1.
    """
    x = np.linspace(0.28, 1.0, size, dtype=np.float32)
    grid = np.tile(x[None, :], (size, 1))
    val = np.clip(grid * 255.0, 0, 255).astype(np.uint8)
    rgb = np.stack([val, val, val], axis=-1)
    return encode_image(Image.fromarray(rgb, mode="RGB"), "PNG")


def fbm_noise_2d(h: int, w: int, seed: int = 42, octaves: int = 4) -> np.ndarray:
    rng = np.random.default_rng(seed)
    out = np.zeros((h, w), dtype=np.float32)
    amp = 0.5
    total_amp = 0.0
    for o in range(octaves):
        sh = max(2, h >> (octaves - 1 - o))
        sw = max(2, w >> (octaves - 1 - o))
        base = rng.random((sh, sw), dtype=np.float32)
        im = Image.fromarray((base * 255).astype(np.uint8), mode="L").resize((w, h), Image.Resampling.BILINEAR)
        out += (np.asarray(im, dtype=np.float32) / 255.0) * amp
        total_amp += amp
        amp *= 0.5
    return out / max(1e-6, total_amp)


# ---------------------------------------------------------------------------
# Material & Primitive Data Structures
# ---------------------------------------------------------------------------
@dataclass
class MaterialSpec:
    name: str
    base_color: Tuple[float, float, float, float] = (1.0, 1.0, 1.0, 1.0)
    metallic: float = 0.0
    roughness: float = 0.55
    emissive: Optional[Tuple[float, float, float]] = None
    alpha_mode: str = "OPAQUE"  # OPAQUE | MASK | BLEND
    alpha_cutoff: float = 0.45
    double_sided: bool = False
    base_color_img: Optional[Tuple[bytes, str]] = None
    normal_img: Optional[Tuple[bytes, str]] = None
    normal_scale: float = 1.0
    mr_img: Optional[Tuple[bytes, str]] = None
    occlusion_img: Optional[Tuple[bytes, str]] = None
    occlusion_strength: float = 0.85
    occlusion_texcoord: int = 1
    emissive_img: Optional[Tuple[bytes, str]] = None


class PrimBuilder:
    """Fast numpy-backed mesh primitive accumulator supporting UV0, UV2 (AO), COLOR_0."""

    def __init__(self, material_name: str, tag: str = "", include_uv2: bool = True):
        self.material_name = material_name
        self.tag = tag
        self.include_uv2 = include_uv2
        self._pos: List[np.ndarray] = []
        self._nrm: List[np.ndarray] = []
        self._uv0: List[np.ndarray] = []
        self._uv1: List[np.ndarray] = []
        self._col: List[np.ndarray] = []
        self._idx: List[np.ndarray] = []
        self._vcount = 0

    @property
    def vcount(self) -> int:
        return self._vcount

    @property
    def tri_count(self) -> int:
        return sum(a.size for a in self._idx) // 3

    def append_arrays(
        self,
        pos: np.ndarray,
        nrm: np.ndarray,
        uv0: np.ndarray,
        idx: np.ndarray,
        col: Optional[np.ndarray] = None,
        uv1: Optional[np.ndarray] = None,
        ao_scalar: float = 1.0,
    ) -> None:
        pos = np.asarray(pos, dtype=np.float32).reshape(-1, 3)
        n = pos.shape[0]
        if n == 0:
            return
        nrm = np.asarray(nrm, dtype=np.float32).reshape(n, 3)
        uv0 = np.asarray(uv0, dtype=np.float32).reshape(n, 2)
        idx = np.asarray(idx, dtype=np.uint32).reshape(-1) + np.uint32(self._vcount)
        if col is None:
            col_arr = np.ones((n, 4), dtype=np.float32)
        else:
            col_arr = np.asarray(col, dtype=np.float32)
            if col_arr.ndim == 1:
                if col_arr.size == 3:
                    col_arr = np.tile(np.array([col_arr[0], col_arr[1], col_arr[2], 1.0], dtype=np.float32), (n, 1))
                else:
                    col_arr = np.tile(col_arr.astype(np.float32), (n, 1))
            elif col_arr.shape[1] == 3:
                col_arr = np.concatenate([col_arr, np.ones((n, 1), dtype=np.float32)], axis=1)
        if uv1 is None:
            # Default UV2 encodes cavity AO in u coordinate [0..1]
            ao_u = np.clip(ao_scalar, 0.05, 1.0)
            uv1_arr = np.full((n, 2), [ao_u, 0.5], dtype=np.float32)
        else:
            uv1_arr = np.asarray(uv1, dtype=np.float32).reshape(n, 2)

        self._pos.append(pos)
        self._nrm.append(nrm)
        self._uv0.append(uv0)
        self._uv1.append(uv1_arr)
        self._col.append(col_arr)
        self._idx.append(idx)
        self._vcount += n

    def finalize(self) -> Tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
        if self._vcount == 0:
            empty3 = np.zeros((0, 3), dtype=np.float32)
            empty2 = np.zeros((0, 2), dtype=np.float32)
            empty4 = np.zeros((0, 4), dtype=np.float32)
            return empty3, empty3, empty2, empty2, empty4, np.zeros((0,), dtype=np.uint32)
        return (
            np.concatenate(self._pos, axis=0),
            np.concatenate(self._nrm, axis=0),
            np.concatenate(self._uv0, axis=0),
            np.concatenate(self._uv1, axis=0),
            np.concatenate(self._col, axis=0),
            np.concatenate(self._idx, axis=0),
        )


class NodeBuilder:
    def __init__(
        self,
        name: str,
        translation: Sequence[float] = (0.0, 0.0, 0.0),
        rotation: Sequence[float] = (0.0, 0.0, 0.0, 1.0),
        scale: Sequence[float] = (1.0, 1.0, 1.0),
        include_uv2: bool = True,
    ):
        self.name = name
        self.translation = (float(translation[0]), float(translation[1]), float(translation[2]))
        self.rotation = (float(rotation[0]), float(rotation[1]), float(rotation[2]), float(rotation[3]))
        self.scale = (float(scale[0]), float(scale[1]), float(scale[2]))
        self.include_uv2 = include_uv2
        self.prims: Dict[str, PrimBuilder] = {}
        self.children: List[NodeBuilder] = []

    def child(
        self,
        name: str,
        translation: Sequence[float] = (0.0, 0.0, 0.0),
        rotation: Sequence[float] = (0.0, 0.0, 0.0, 1.0),
        scale: Sequence[float] = (1.0, 1.0, 1.0),
        include_uv2: Optional[bool] = None,
    ) -> "NodeBuilder":
        c = NodeBuilder(
            name,
            translation=translation,
            rotation=rotation,
            scale=scale,
            include_uv2=self.include_uv2 if include_uv2 is None else include_uv2,
        )
        self.children.append(c)
        return c

    def prim(self, mat_name: str, tag: str = "") -> PrimBuilder:
        key = f"{mat_name}#{tag}" if tag else mat_name
        p = self.prims.get(key)
        if p is None:
            p = PrimBuilder(mat_name, tag=tag, include_uv2=self.include_uv2)
            self.prims[key] = p
        return p

    def total_tris(self) -> int:
        return sum(p.tri_count for p in self.prims.values()) + sum(c.total_tris() for c in self.children)


# ---------------------------------------------------------------------------
# High-Detail Parametric Geometry Primitives (Babylon LH +X right, +Y up, +Z fwd)
# ---------------------------------------------------------------------------
def _apply_xform(
    pos: np.ndarray,
    nrm: np.ndarray,
    center: Sequence[float],
    rx: float = 0.0,
    ry: float = 0.0,
    rz: float = 0.0,
) -> Tuple[np.ndarray, np.ndarray]:
    if rx != 0.0 or ry != 0.0 or rz != 0.0:
        R = rot_matrix_xyz(rx, ry, rz)
        pos = (pos @ R.T).astype(np.float32)
        nrm = (nrm @ R.T).astype(np.float32)
    pos = pos + np.asarray(center, dtype=np.float32)[None, :]
    nlen = np.linalg.norm(nrm, axis=1, keepdims=True)
    nrm = nrm / np.maximum(nlen, 1e-6)
    return pos, nrm


def _grid_indices(rows: int, cols: int) -> np.ndarray:
    """Emit CCW outward triangle indices for a (rows+1) x (cols+1) vertex grid."""
    r = np.arange(rows, dtype=np.uint32)[:, None]
    c = np.arange(cols, dtype=np.uint32)[None, :]
    stride = np.uint32(cols + 1)
    i00 = r * stride + c
    i10 = (r + 1) * stride + c
    i11 = (r + 1) * stride + (c + 1)
    i01 = r * stride + (c + 1)
    t1 = np.stack([i00, i10, i11], axis=-1)
    t2 = np.stack([i00, i11, i01], axis=-1)
    return np.concatenate([t1, t2], axis=-1).reshape(-1)


def add_rounded_box(
    node: NodeBuilder,
    mat: str,
    size: Sequence[float],
    center: Sequence[float],
    radius: float = 0.02,
    segs: int = 3,
    rx: float = 0.0,
    ry: float = 0.0,
    rz: float = 0.0,
    col: Sequence[float] = (1.0, 1.0, 1.0),
    uv_scale: float = 1.0,
    ao: float = 0.85,
    tag: str = "",
) -> None:
    """
    100% watertight, bit-exact symmetric SDF-beveled rounded box built from a
    subdivided 6-face cube projected onto the Minkowski sum of inner box + sphere(r).
    Zero polar singularities, zero np.sign(0) seam holes!
    """
    w, h, d = float(size[0]), float(size[1]), float(size[2])
    hw, hh, hd = w * 0.5, h * 0.5, d * 0.5
    r = min(float(radius), hw * 0.90, hh * 0.90, hd * 0.90)
    ix = max(0.0, hw - r)
    iy = max(0.0, hh - r)
    iz = max(0.0, hd - r)

    # Grid resolution per face: segs=1 -> 3x3 (108 tris), segs=2 -> 4x4 (192 tris),
    # segs=3 -> 5x5 (300 tris), segs=4 -> 6x6 (432 tris), segs=5 -> 7x7 (588 tris), segs=6 -> 8x8 (768 tris)
    n_div = max(2, segs + 2)
    # Non-uniform spacing concentrating subdivisions cleanly on the rounded bevel margins!
    t_lin = np.linspace(-1.0, 1.0, n_div + 1, dtype=np.float64)
    # Slight cosine clustering near ±1 so bevel corners stay ultra smooth
    t_bevel = np.sin(t_lin * (math.pi * 0.5)) * 0.35 + t_lin * 0.65

    U, V = np.meshgrid(t_bevel, t_bevel, indexing="xy")
    uf = U.reshape(-1)
    vf = V.reshape(-1)
    base_idx = _grid_indices(n_div, n_div).reshape(-1, 3)[:, [0, 2, 1]].reshape(-1)

    # 6 faces: (origin_dir, u_dir, v_dir, face_normal, u_span, v_span)
    faces = [
        (np.array([0.0, 0.0, hd]), np.array([hw, 0.0, 0.0]), np.array([0.0, hh, 0.0]), np.array([0.0, 0.0, 1.0]), w, h),
        (np.array([0.0, 0.0, -hd]), np.array([-hw, 0.0, 0.0]), np.array([0.0, hh, 0.0]), np.array([0.0, 0.0, -1.0]), w, h),
        (np.array([hw, 0.0, 0.0]), np.array([0.0, 0.0, -hd]), np.array([0.0, hh, 0.0]), np.array([1.0, 0.0, 0.0]), d, h),
        (np.array([-hw, 0.0, 0.0]), np.array([0.0, 0.0, hd]), np.array([0.0, hh, 0.0]), np.array([-1.0, 0.0, 0.0]), d, h),
        (np.array([0.0, hh, 0.0]), np.array([hw, 0.0, 0.0]), np.array([0.0, 0.0, -hd]), np.array([0.0, 1.0, 0.0]), w, d),
        (np.array([0.0, -hh, 0.0]), np.array([hw, 0.0, 0.0]), np.array([0.0, 0.0, hd]), np.array([0.0, -1.0, 0.0]), w, d),
    ]

    p_list, n_list, uv_list, uv1_list, idx_list = [], [], [], [], []
    base_v = 0
    for orig, uvec, vvec, f_nrm, ulen, vlen in faces:
        pts_box = orig[None, :] + uf[:, None] * uvec[None, :] + vf[:, None] * vvec[None, :]
        core = np.stack(
            [
                np.clip(pts_box[:, 0], -ix, ix),
                np.clip(pts_box[:, 1], -iy, iy),
                np.clip(pts_box[:, 2], -iz, iz),
            ],
            axis=-1,
        )
        diff = pts_box - core
        dlen = np.linalg.norm(diff, axis=1, keepdims=True)
        nrm_f = np.where(dlen > 1e-7, diff / np.maximum(dlen, 1e-7), f_nrm[None, :])
        pts_rnd = core + nrm_f * r

        uvs = np.stack([(uf * 0.5 + 0.5) * ulen * uv_scale, (0.5 - vf * 0.5) * vlen * uv_scale], axis=-1)
        y_norm = np.clip((pts_rnd[:, 1] + hh) / max(1e-5, h), 0.0, 1.0)
        uv1s = np.stack([np.clip(ao * (0.72 + 0.28 * y_norm), 0.1, 1.0), np.full_like(y_norm, 0.5)], axis=-1)

        p_list.append(pts_rnd)
        n_list.append(nrm_f)
        uv_list.append(uvs)
        uv1_list.append(uv1s)
        idx_list.append(base_idx + base_v)
        base_v += pts_rnd.shape[0]

    pos = np.concatenate(p_list, axis=0).astype(np.float32)
    nrm = np.concatenate(n_list, axis=0).astype(np.float32)
    uv0 = np.concatenate(uv_list, axis=0).astype(np.float32)
    uv1 = np.concatenate(uv1_list, axis=0).astype(np.float32)
    idx = np.concatenate(idx_list, axis=0).astype(np.uint32)
    pos, nrm = _apply_xform(pos, nrm, center, rx, ry, rz)
    node.prim(mat, tag).append_arrays(pos, nrm, uv0, idx, col=np.asarray(col, dtype=np.float32), uv1=uv1)


def add_box(
    node: NodeBuilder,
    mat: str,
    size: Sequence[float],
    center: Sequence[float],
    rx: float = 0.0,
    ry: float = 0.0,
    rz: float = 0.0,
    col: Sequence[float] = (1.0, 1.0, 1.0),
    uv_scale: float = 1.0,
    ao: float = 0.85,
    subdiv: int = 1,
    tag: str = "",
) -> None:
    """Hard-edged 6-face box with crisp per-face normals and tiled UVs."""
    w, h, d = float(size[0]), float(size[1]), float(size[2])
    hw, hh, hd = w * 0.5, h * 0.5, d * 0.5
    faces = [
        # (origin, u_vec, v_vec, normal, u_len, v_len)
        (np.array([-hw, -hh, hd]), np.array([w, 0, 0]), np.array([0, h, 0]), np.array([0, 0, 1]), w, h),
        (np.array([hw, -hh, -hd]), np.array([-w, 0, 0]), np.array([0, h, 0]), np.array([0, 0, -1]), w, h),
        (np.array([hw, -hh, hd]), np.array([0, 0, -d]), np.array([0, h, 0]), np.array([1, 0, 0]), d, h),
        (np.array([-hw, -hh, -hd]), np.array([0, 0, d]), np.array([0, h, 0]), np.array([-1, 0, 0]), d, h),
        (np.array([-hw, hh, hd]), np.array([w, 0, 0]), np.array([0, 0, -d]), np.array([0, 1, 0]), w, d),
        (np.array([-hw, -hh, -hd]), np.array([w, 0, 0]), np.array([0, 0, d]), np.array([0, -1, 0]), w, d),
    ]
    p_list, n_list, uv_list, uv1_list, idx_list = [], [], [], [], []
    base_v = 0
    s = max(1, int(subdiv))
    t = np.linspace(0.0, 1.0, s + 1)
    U, V = np.meshgrid(t, t, indexing="xy")
    uf = U.reshape(-1)
    vf = V.reshape(-1)
    base_idx = _grid_indices(s, s)
    # Grid indexing: row=v, col=u -> check winding: cross(u, v) = outward normal!
    # In _grid_indices: (i00, i10, i11) = ((u,v), (u,v+1), (u+1,v+1)) -> cross(v, u) = -nrm, so swap (0,2,1)
    base_idx = base_idx.reshape(-1, 3)[:, [0, 2, 1]].reshape(-1)

    for origin, uvec, vvec, nvec, ulen, vlen in faces:
        pts = origin[None, :] + uf[:, None] * uvec[None, :] + vf[:, None] * vvec[None, :]
        nrms = np.tile(nvec[None, :], (pts.shape[0], 1))
        uvs = np.stack([uf * ulen * uv_scale, (1.0 - vf) * vlen * uv_scale], axis=-1)
        face_ao = ao * (0.65 if nvec[1] < -0.5 else 1.0 if nvec[1] > 0.5 else 0.88)
        uv1s = np.full((pts.shape[0], 2), [np.clip(face_ao, 0.1, 1.0), 0.5], dtype=np.float32)
        p_list.append(pts)
        n_list.append(nrms)
        uv_list.append(uvs)
        uv1_list.append(uv1s)
        idx_list.append(base_idx + base_v)
        base_v += pts.shape[0]

    pos = np.concatenate(p_list, axis=0).astype(np.float32)
    nrm = np.concatenate(n_list, axis=0).astype(np.float32)
    uv0 = np.concatenate(uv_list, axis=0).astype(np.float32)
    uv1 = np.concatenate(uv1_list, axis=0).astype(np.float32)
    idx = np.concatenate(idx_list, axis=0).astype(np.uint32)
    pos, nrm = _apply_xform(pos, nrm, center, rx, ry, rz)
    node.prim(mat, tag).append_arrays(pos, nrm, uv0, idx, col=np.asarray(col, dtype=np.float32), uv1=uv1)


def add_quad(
    node: NodeBuilder,
    mat: str,
    pts: Sequence[Sequence[float]],
    normal: Sequence[float],
    uvs: Sequence[Sequence[float]],
    col: Sequence[float] = (1.0, 1.0, 1.0),
    ao: float = 0.95,
    double_sided: bool = False,
    tag: str = "",
) -> None:
    """Single quad (pts ordered BL, BR, TR, TL looking at front face)."""
    pos = np.asarray(pts, dtype=np.float32).reshape(4, 3)
    nvec = np.asarray(normal, dtype=np.float32)
    nvec = nvec / max(1e-6, float(np.linalg.norm(nvec)))
    nrm = np.tile(nvec[None, :], (4, 1))
    uv0 = np.asarray(uvs, dtype=np.float32).reshape(4, 2)
    # Check winding against normal: cross(p1-p0, p2-p0) . n
    e1 = pos[1] - pos[0]
    e2 = pos[2] - pos[0]
    cr = np.cross(e1, e2)
    if float(np.dot(cr, nvec)) >= 0:
        idx = np.array([0, 1, 2, 0, 2, 3], dtype=np.uint32)
    else:
        idx = np.array([0, 2, 1, 0, 3, 2], dtype=np.uint32)
    node.prim(mat, tag).append_arrays(pos, nrm, uv0, idx, col=np.asarray(col, dtype=np.float32), ao_scalar=ao)
    if double_sided:
        idx_b = idx.reshape(-1, 3)[:, [0, 2, 1]].reshape(-1)
        node.prim(mat, tag).append_arrays(pos, -nrm, uv0, idx_b, col=np.asarray(col, dtype=np.float32), ao_scalar=ao)


def add_torus(
    node: NodeBuilder,
    mat: str,
    major_r: float,
    minor_r: float,
    u_segs: int = 32,
    v_segs: int = 12,
    center: Sequence[float] = (0.0, 0.0, 0.0),
    rx: float = 0.0,
    ry: float = 0.0,
    rz: float = 0.0,
    a0: float = 0.0,
    a1: float = 2.0 * math.pi,
    col: Sequence[float] = (1.0, 1.0, 1.0),
    ao: float = 0.88,
    tag: str = "",
) -> None:
    """Torus lying in the XZ plane by default (axis = +Y)."""
    u = np.linspace(a0, a1, u_segs + 1)
    v = np.linspace(0.0, 2.0 * math.pi, v_segs + 1)
    U, V = np.meshgrid(u, v, indexing="ij")
    cu, su = np.cos(U), np.sin(U)
    cv, sv = np.cos(V), np.sin(V)
    rr = major_r + minor_r * cv
    px = rr * cu
    py = minor_r * sv
    pz = rr * su
    nx = cv * cu
    ny = sv
    nz = cv * su

    pos = np.stack([px, py, pz], axis=-1).reshape(-1, 3).astype(np.float32)
    nrm = np.stack([nx, ny, nz], axis=-1).reshape(-1, 3).astype(np.float32)
    uv0 = np.stack([(U - a0) / max(1e-5, abs(a1 - a0)), V / (2.0 * math.pi)], axis=-1).reshape(-1, 2).astype(np.float32)
    ao_v = np.clip(ao * (0.78 + 0.22 * (cv.reshape(-1) * 0.5 + 0.5)), 0.1, 1.0)
    uv1 = np.stack([ao_v, np.full_like(ao_v, 0.5)], axis=-1).astype(np.float32)

    pos, nrm = _apply_xform(pos, nrm, center, rx, ry, rz)
    idx = _grid_indices(u_segs, v_segs)
    if idx.size >= 3:
        p0, p1, p2 = pos[idx[0]], pos[idx[1]], pos[idx[2]]
        if float(np.dot(np.cross(p1 - p0, p2 - p0), nrm[idx[0]])) < 0:
            idx = idx.reshape(-1, 3)[:, [0, 2, 1]].reshape(-1)
    node.prim(mat, tag).append_arrays(pos, nrm, uv0, idx, col=np.asarray(col, dtype=np.float32), uv1=uv1)


def add_lathe(
    node: NodeBuilder,
    mat: str,
    profile: Sequence[Tuple[float, float]],
    segs: int = 24,
    center: Sequence[float] = (0.0, 0.0, 0.0),
    rx: float = 0.0,
    ry: float = 0.0,
    rz: float = 0.0,
    col: Sequence[float] = (1.0, 1.0, 1.0),
    ao: float = 0.88,
    tag: str = "",
) -> None:
    """Revolve profile [(radius, y), ...] around +Y axis."""
    prof = np.asarray(profile, dtype=np.float64)
    m = prof.shape[0]
    r_arr = prof[:, 0]
    y_arr = prof[:, 1]
    # Profile tangent -> outward normal in (r, y)
    dr = np.gradient(r_arr)
    dy = np.gradient(y_arr)
    nr = dy
    ny = -dr
    nl = np.sqrt(nr * nr + ny * ny) + 1e-8
    nr /= nl
    ny /= nl

    ang = np.linspace(0.0, 2.0 * math.pi, segs + 1)
    R, A = np.meshgrid(r_arr, ang, indexing="ij")
    Y, _ = np.meshgrid(y_arr, ang, indexing="ij")
    NR, _ = np.meshgrid(nr, ang, indexing="ij")
    NY, _ = np.meshgrid(ny, ang, indexing="ij")

    ca, sa = np.cos(A), np.sin(A)
    pos = np.stack([R * ca, Y, R * sa], axis=-1).reshape(-1, 3).astype(np.float32)
    nrm = np.stack([NR * ca, NY, NR * sa], axis=-1).reshape(-1, 3).astype(np.float32)

    t_v = np.linspace(0.0, 1.0, m)[:, None]
    t_u = np.linspace(0.0, 1.0, segs + 1)[None, :]
    uv0 = np.stack([np.broadcast_to(t_u, (m, segs + 1)), np.broadcast_to(t_v, (m, segs + 1))], axis=-1).reshape(-1, 2).astype(np.float32)
    uv1 = np.full((pos.shape[0], 2), [np.clip(ao, 0.1, 1.0), 0.5], dtype=np.float32)

    pos, nrm = _apply_xform(pos, nrm, center, rx, ry, rz)
    idx = _grid_indices(m - 1, segs)
    # Check normal consistency on first non-degenerate triangle
    if idx.size >= 3:
        p0, p1, p2 = pos[idx[0]], pos[idx[1]], pos[idx[2]]
        if float(np.dot(np.cross(p1 - p0, p2 - p0), nrm[idx[0]])) < 0:
            idx = idx.reshape(-1, 3)[:, [0, 2, 1]].reshape(-1)
    node.prim(mat, tag).append_arrays(pos, nrm, uv0, idx, col=np.asarray(col, dtype=np.float32), uv1=uv1)


def add_cylinder(
    node: NodeBuilder,
    mat: str,
    radius_bottom: float,
    radius_top: float,
    height: float,
    segs: int = 20,
    center: Sequence[float] = (0.0, 0.0, 0.0),
    rx: float = 0.0,
    ry: float = 0.0,
    rz: float = 0.0,
    col: Sequence[float] = (1.0, 1.0, 1.0),
    ao: float = 0.86,
    caps: bool = True,
    tag: str = "",
) -> None:
    hh = height * 0.5
    prof: List[Tuple[float, float]] = []
    if caps:
        prof.append((0.0001, -hh))
        prof.append((radius_bottom, -hh))
    prof.append((radius_bottom, -hh))
    prof.append((radius_top, hh))
    if caps:
        prof.append((radius_top, hh))
        prof.append((0.0001, hh))
    add_lathe(node, mat, prof, segs=segs, center=center, rx=rx, ry=ry, rz=rz, col=col, ao=ao, tag=tag)


def add_tube(
    node: NodeBuilder,
    mat: str,
    points: Sequence[Sequence[float]],
    radius: float | Callable[[float], float],
    radial_segs: int = 12,
    col: Sequence[float] = (1.0, 1.0, 1.0),
    ao: float = 0.85,
    caps: bool = True,
    tag: str = "",
) -> None:
    """Sweep a circular cross-section along a 3D polyline."""
    pts = np.asarray(points, dtype=np.float64)
    n_pts = pts.shape[0]
    if n_pts < 2:
        return
    # Compute smooth Frenet-ish frames along polyline
    tangents = np.zeros_like(pts)
    tangents[0] = pts[1] - pts[0]
    tangents[-1] = pts[-1] - pts[-2]
    if n_pts > 2:
        tangents[1:-1] = pts[2:] - pts[:-2]
    tangents /= np.maximum(np.linalg.norm(tangents, axis=1, keepdims=True), 1e-8)

    # Parallel transport frame to avoid twist flips
    normals = np.zeros_like(pts)
    binormals = np.zeros_like(pts)
    up = np.array([0.0, 1.0, 0.0]) if abs(tangents[0, 1]) < 0.9 else np.array([1.0, 0.0, 0.0])
    normals[0] = np.cross(up, tangents[0])
    normals[0] /= max(1e-8, float(np.linalg.norm(normals[0])))
    binormals[0] = np.cross(tangents[0], normals[0])
    for i in range(1, n_pts):
        v = np.cross(tangents[i - 1], tangents[i])
        s = float(np.linalg.norm(v))
        if s < 1e-6:
            normals[i] = normals[i - 1]
        else:
            axis = v / s
            angle = math.acos(max(-1.0, min(1.0, float(np.dot(tangents[i - 1], tangents[i])))))
            # Rodrigues rotation
            k = axis
            n_prev = normals[i - 1]
            normals[i] = n_prev * math.cos(angle) + np.cross(k, n_prev) * math.sin(angle) + k * float(np.dot(k, n_prev)) * (1.0 - math.cos(angle))
            normals[i] -= tangents[i] * float(np.dot(normals[i], tangents[i]))
            normals[i] /= max(1e-8, float(np.linalg.norm(normals[i])))
        binormals[i] = np.cross(tangents[i], normals[i])

    ang = np.linspace(0.0, 2.0 * math.pi, radial_segs + 1)
    ca, sa = np.cos(ang), np.sin(ang)

    rings_p = []
    rings_n = []
    rings_u = []
    for i in range(n_pts):
        t = i / max(1, n_pts - 1)
        r = float(radius(t)) if callable(radius) else float(radius)
        d = ca[:, None] * normals[i][None, :] + sa[:, None] * binormals[i][None, :]
        rings_p.append(pts[i][None, :] + r * d)
        rings_n.append(d)
        rings_u.append(np.stack([ang / (2.0 * math.pi), np.full_like(ang, t)], axis=-1))

    if caps:
        r0 = float(radius(0.0)) if callable(radius) else float(radius)
        r1 = float(radius(1.0)) if callable(radius) else float(radius)
        c0_p = np.tile(pts[0][None, :], (radial_segs + 1, 1))
        c0_n = np.tile(-tangents[0][None, :], (radial_segs + 1, 1))
        c1_p = np.tile(pts[-1][None, :], (radial_segs + 1, 1))
        c1_n = np.tile(tangents[-1][None, :], (radial_segs + 1, 1))
        rings_p = [c0_p] + rings_p + [c1_p]
        rings_n = [c0_n] + rings_n + [c1_n]
        rings_u = [rings_u[0]] + rings_u + [rings_u[-1]]
        void_r = (r0, r1)
        _ = void_r

    pos = np.stack(rings_p, axis=0).reshape(-1, 3).astype(np.float32)
    nrm = np.stack(rings_n, axis=0).reshape(-1, 3).astype(np.float32)
    uv0 = np.stack(rings_u, axis=0).reshape(-1, 2).astype(np.float32)
    idx = _grid_indices(len(rings_p) - 1, radial_segs)
    # Check outward winding on middle segment
    mid_ring = len(rings_p) // 2
    t_idx = (mid_ring * radial_segs) * 6
    if t_idx + 2 < idx.size:
        p0, p1, p2 = pos[idx[t_idx]], pos[idx[t_idx + 1]], pos[idx[t_idx + 2]]
        if float(np.dot(np.cross(p1 - p0, p2 - p0), nrm[idx[t_idx]])) < 0:
            idx = idx.reshape(-1, 3)[:, [0, 2, 1]].reshape(-1)
    node.prim(mat, tag).append_arrays(pos, nrm, uv0, idx, col=np.asarray(col, dtype=np.float32), ao_scalar=ao)


def add_loft_z(
    node: NodeBuilder,
    mat: str,
    sections: Sequence[Dict[str, float]],
    radial_segs: int = 32,
    col: Sequence[float] = (1.0, 1.0, 1.0),
    caps: bool = True,
    ao: float = 0.88,
    tag: str = "",
) -> None:
    """Superellipse loft along Z: each section has {z, cy, rx, ry, power, cx?}."""
    ang = np.linspace(0.0, 2.0 * math.pi, radial_segs + 1)
    ca, sa = np.cos(ang), np.sin(ang)

    rings = []
    for sec in sections:
        z = float(sec["z"])
        cx = float(sec.get("cx", 0.0))
        cy = float(sec["cy"])
        rx = float(sec["rx"])
        ry = float(sec["ry"])
        pw = 2.0 / float(sec.get("power", 4.0))
        x = cx + rx * np.sign(ca) * (np.abs(ca) ** pw)
        y = cy + ry * np.sign(sa) * (np.abs(sa) ** pw)
        rings.append(np.stack([x, y, np.full_like(x, z)], axis=-1))

    if caps:
        s0, s1 = sections[0], sections[-1]
        c0 = np.tile(np.array([[float(s0.get("cx", 0.0)), float(s0["cy"]), float(s0["z"])]]), (radial_segs + 1, 1))
        c1 = np.tile(np.array([[float(s1.get("cx", 0.0)), float(s1["cy"]), float(s1["z"])]]), (radial_segs + 1, 1))
        rings = [c0] + rings + [c1]

    grid = np.stack(rings, axis=0)  # (R, C, 3)
    R, C, _ = grid.shape
    # Compute smooth normals via finite differences
    dz = np.gradient(grid, axis=0)
    da = np.gradient(grid, axis=1)
    nrm = np.cross(da, dz)
    # Orient outward away from ring center
    center_ring = np.mean(grid, axis=1, keepdims=True)
    outward = grid - center_ring
    mid_r = R // 2
    if float(np.sum(nrm[mid_r] * outward[mid_r])) < 0:
        nrm = -nrm
    if caps:
        nrm[0] = np.array([0.0, 0.0, -1.0]) if sections[-1]["z"] > sections[0]["z"] else np.array([0.0, 0.0, 1.0])
        nrm[-1] = -nrm[0]
    nrm /= np.maximum(np.linalg.norm(nrm, axis=-1, keepdims=True), 1e-6)

    pos = grid.reshape(-1, 3).astype(np.float32)
    nrm_f = nrm.reshape(-1, 3).astype(np.float32)
    u = np.linspace(0.0, 1.0, C)[None, :]
    v = np.linspace(0.0, 1.0, R)[:, None]
    uv0 = np.stack([np.broadcast_to(u, (R, C)), np.broadcast_to(v, (R, C))], axis=-1).reshape(-1, 2).astype(np.float32)
    y_min, y_max = float(pos[:, 1].min()), float(pos[:, 1].max())
    y_norm = np.clip((pos[:, 1] - y_min) / max(1e-5, y_max - y_min), 0.0, 1.0)
    uv1 = np.stack([np.clip(ao * (0.70 + 0.30 * y_norm), 0.1, 1.0), np.full_like(y_norm, 0.5)], axis=-1).astype(np.float32)

    idx = _grid_indices(R - 1, C - 1)
    t_idx = (mid_r * (C - 1)) * 6
    if t_idx + 2 < idx.size:
        p0, p1, p2 = pos[idx[t_idx]], pos[idx[t_idx + 1]], pos[idx[t_idx + 2]]
        if float(np.dot(np.cross(p1 - p0, p2 - p0), nrm_f[idx[t_idx]])) < 0:
            idx = idx.reshape(-1, 3)[:, [0, 2, 1]].reshape(-1)
    node.prim(mat, tag).append_arrays(pos, nrm_f, uv0, idx, col=np.asarray(col, dtype=np.float32), uv1=uv1)


def add_wheel(
    node: NodeBuilder,
    tire_mat: str,
    rim_mat: str,
    radius: float,
    width: float,
    radial_segs: int = 36,
    tube_segs: int = 14,
    lug_count: int = 6,
    dual_rear: bool = False,
) -> None:
    """High-detail commercial tire with sidewall profile, tread ribs, steel rim & lug nuts."""
    offsets = [-width * 0.54, width * 0.54] if dual_rear else [0.0]
    for ox in offsets:
        # Sculpted tire profile revolved around X axis (rotate lathe around Z by pi/2)
        rim_r = radius * 0.56
        hw = width * 0.5
        tread_prof = [
            (rim_r, -hw * 0.86),
            (radius * 0.78, -hw * 0.98),
            (radius * 0.96, -hw * 0.94),
            (radius, -hw * 0.72),
            (radius * 0.988, -hw * 0.42),
            (radius, -hw * 0.30),
            (radius, hw * 0.30),
            (radius * 0.988, hw * 0.42),
            (radius, hw * 0.72),
            (radius * 0.96, hw * 0.94),
            (radius * 0.78, hw * 0.98),
            (rim_r, hw * 0.86),
        ]
        add_lathe(
            node,
            tire_mat,
            tread_prof,
            segs=radial_segs,
            center=(ox, 0.0, 0.0),
            rz=math.pi * 0.5,
            col=hex_to_linear("#262A30"),
            ao=0.78,
        )
        # Stamped-steel commercial wheel rim dish (symmetric double-faced so both L & R wheels show crisp hub depth!)
        rim_prof = [
            (0.01, -hw * 0.56),
            (rim_r * 0.30, -hw * 0.56),
            (rim_r * 0.38, -hw * 0.40),
            (rim_r * 0.74, -hw * 0.24),
            (rim_r * 0.92, -hw * 0.78),
            (rim_r * 1.02, -hw * 0.84),
            (rim_r * 1.02, hw * 0.84),
            (rim_r * 0.92, hw * 0.78),
            (rim_r * 0.74, hw * 0.24),
            (rim_r * 0.38, hw * 0.40),
            (rim_r * 0.30, hw * 0.56),
            (0.01, hw * 0.56),
        ]
        add_lathe(
            node,
            rim_mat,
            rim_prof,
            segs=max(8, radial_segs // 2),
            center=(ox, 0.0, 0.0),
            rz=math.pi * 0.5,
            col=hex_to_linear("#9EA8B4"),
            ao=0.84,
        )
        # Stamped-steel dark cooling slots & raised lug nuts on BOTH outer wheel faces!
        if lug_count > 0:
            lug_r = rim_r * 0.48
            slot_r = rim_r * 0.76
            face_sides = [-1.0, 1.0] if not dual_rear else ([-1.0] if ox < 0 else [1.0])
            for fs in face_sides:
                # Center hub cap boss
                add_cylinder(
                    node,
                    rim_mat,
                    rim_r * 0.26,
                    rim_r * 0.22,
                    width * 0.14,
                    segs=max(10, radial_segs // 3),
                    center=(ox + fs * hw * 0.54, 0.0, 0.0),
                    rz=math.pi * 0.5,
                    col=hex_to_linear("#646E7A"),
                    ao=0.80,
                )
                for k in range(lug_count):
                    a = (k / lug_count) * 2.0 * math.pi
                    add_cylinder(
                        node,
                        rim_mat,
                        radius * 0.036,
                        radius * 0.030,
                        width * 0.14,
                        segs=6,
                        center=(ox + fs * hw * 0.46, math.sin(a) * lug_r, math.cos(a) * lug_r),
                        rz=math.pi * 0.5,
                        col=hex_to_linear("#D2DAE2"),
                        ao=0.92,
                    )
                    sa = a + math.pi / lug_count
                    add_cylinder(
                        node,
                        tire_mat,
                        radius * 0.056,
                        radius * 0.056,
                        width * 0.08,
                        segs=8,
                        center=(ox + fs * hw * 0.40, math.sin(sa) * slot_r, math.cos(sa) * slot_r),
                        rz=math.pi * 0.5,
                        col=hex_to_linear("#181C22"),
                        ao=0.52,
                    )


# ---------------------------------------------------------------------------
# Tangent computation (vectorized numpy)
# ---------------------------------------------------------------------------
def compute_tangents(pos: np.ndarray, nrm: np.ndarray, uv: np.ndarray, idx: np.ndarray) -> np.ndarray:
    n = pos.shape[0]
    tan1 = np.zeros((n, 3), dtype=np.float64)
    tan2 = np.zeros((n, 3), dtype=np.float64)
    tris = idx.reshape(-1, 3)
    i0, i1, i2 = tris[:, 0], tris[:, 1], tris[:, 2]
    p0, p1, p2 = pos[i0], pos[i1], pos[i2]
    w0, w1, w2 = uv[i0], uv[i1], uv[i2]

    e1 = p1 - p0
    e2 = p2 - p0
    du1 = w1[:, 0] - w0[:, 0]
    dv1 = w1[:, 1] - w0[:, 1]
    du2 = w2[:, 0] - w0[:, 0]
    dv2 = w2[:, 1] - w0[:, 1]

    det = du1 * dv2 - du2 * dv1
    inv = np.where(np.abs(det) > 1e-10, 1.0 / np.where(np.abs(det) > 1e-10, det, 1.0), 0.0)
    sdir = (e1 * dv2[:, None] - e2 * dv1[:, None]) * inv[:, None]
    tdir = (e2 * du1[:, None] - e1 * du2[:, None]) * inv[:, None]

    np.add.at(tan1, i0, sdir)
    np.add.at(tan1, i1, sdir)
    np.add.at(tan1, i2, sdir)
    np.add.at(tan2, i0, tdir)
    np.add.at(tan2, i1, tdir)
    np.add.at(tan2, i2, tdir)

    n64 = nrm.astype(np.float64)
    dot_nt = np.sum(n64 * tan1, axis=1, keepdims=True)
    t_orth = tan1 - n64 * dot_nt
    t_len = np.linalg.norm(t_orth, axis=1, keepdims=True)
    # Fallback tangent when UV area is degenerate
    fb = np.where(np.abs(n64[:, 1:2]) < 0.9, np.array([[0.0, 1.0, 0.0]]), np.array([[1.0, 0.0, 0.0]]))
    fb_t = np.cross(fb, n64)
    fb_t /= np.maximum(np.linalg.norm(fb_t, axis=1, keepdims=True), 1e-6)
    t_unit = np.where(t_len > 1e-6, t_orth / np.maximum(t_len, 1e-6), fb_t)

    hand = np.where(np.sum(np.cross(n64, t_unit) * tan2, axis=1) < 0.0, -1.0, 1.0)
    out = np.concatenate([t_unit, hand[:, None]], axis=1).astype(np.float32)
    return out


# ---------------------------------------------------------------------------
# Binary glTF 2.0 (.glb) Serializer
# ---------------------------------------------------------------------------
def export_glb(
    out_path: str,
    root_node: NodeBuilder,
    material_specs: Dict[str, MaterialSpec],
    generator: str = "tools/m13_assets/glb_compiler.py",
) -> Dict[str, object]:
    chunks: List[bytes] = []
    byte_offset = 0
    buffer_views: List[Dict[str, object]] = []
    accessors: List[Dict[str, object]] = []
    images: List[Dict[str, object]] = []
    textures: List[Dict[str, object]] = []
    samplers: List[Dict[str, object]] = [
        {"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497}
    ]
    img_cache: Dict[bytes, int] = {}

    def pad4() -> None:
        nonlocal byte_offset
        rem = byte_offset % 4
        if rem:
            p = 4 - rem
            chunks.append(b"\x00" * p)
            byte_offset += p

    def push_bytes(raw: bytes, target: Optional[int] = None) -> int:
        nonlocal byte_offset
        pad4()
        bv_idx = len(buffer_views)
        bv: Dict[str, object] = {"buffer": 0, "byteOffset": byte_offset, "byteLength": len(raw)}
        if target is not None:
            bv["target"] = target
        buffer_views.append(bv)
        chunks.append(raw)
        byte_offset += len(raw)
        return bv_idx

    def push_accessor(
        arr: np.ndarray,
        comp_type: int,
        acc_type: str,
        target: Optional[int] = None,
        with_minmax: bool = False,
    ) -> int:
        arr_c = np.ascontiguousarray(arr)
        bv_idx = push_bytes(arr_c.tobytes(), target=target)
        acc: Dict[str, object] = {
            "bufferView": bv_idx,
            "componentType": comp_type,
            "count": int(arr_c.shape[0]),
            "type": acc_type,
        }
        if with_minmax and arr_c.shape[0] > 0:
            if arr_c.ndim == 1:
                acc["min"] = [float(arr_c.min())]
                acc["max"] = [float(arr_c.max())]
            else:
                acc["min"] = [float(x) for x in arr_c.min(axis=0)]
                acc["max"] = [float(x) for x in arr_c.max(axis=0)]
        idx = len(accessors)
        accessors.append(acc)
        return idx

    def push_texture(img_tuple: Tuple[bytes, str]) -> int:
        raw, mime = img_tuple
        if raw in img_cache:
            return img_cache[raw]
        bv_idx = push_bytes(raw)
        img_idx = len(images)
        images.append({"bufferView": bv_idx, "mimeType": mime})
        tex_idx = len(textures)
        textures.append({"sampler": 0, "source": img_idx})
        img_cache[raw] = tex_idx
        return tex_idx

    materials: List[Dict[str, object]] = []
    mat_map: Dict[str, int] = {}

    def ensure_material(name: str) -> int:
        if name in mat_map:
            return mat_map[name]
        spec = material_specs.get(name, MaterialSpec(name=name))
        pbr: Dict[str, object] = {
            "baseColorFactor": [float(c) for c in spec.base_color],
            "metallicFactor": float(spec.metallic),
            "roughnessFactor": float(spec.roughness),
        }
        if spec.base_color_img is not None:
            pbr["baseColorTexture"] = {"index": push_texture(spec.base_color_img)}
        if spec.mr_img is not None:
            pbr["metallicRoughnessTexture"] = {"index": push_texture(spec.mr_img)}
        mdef: Dict[str, object] = {
            "name": spec.name,
            "pbrMetallicRoughness": pbr,
        }
        if spec.normal_img is not None:
            mdef["normalTexture"] = {
                "index": push_texture(spec.normal_img),
                "scale": float(spec.normal_scale),
            }
        if spec.occlusion_img is not None:
            mdef["occlusionTexture"] = {
                "index": push_texture(spec.occlusion_img),
                "texCoord": int(spec.occlusion_texcoord),
                "strength": float(spec.occlusion_strength),
            }
        if spec.emissive is not None:
            mdef["emissiveFactor"] = [float(c) for c in spec.emissive]
        if spec.emissive_img is not None:
            mdef["emissiveTexture"] = {"index": push_texture(spec.emissive_img)}
            if "emissiveFactor" not in mdef:
                mdef["emissiveFactor"] = [1.0, 1.0, 1.0]
        if spec.alpha_mode != "OPAQUE":
            mdef["alphaMode"] = spec.alpha_mode
            if spec.alpha_mode == "MASK":
                mdef["alphaCutoff"] = float(spec.alpha_cutoff)
        if spec.double_sided:
            mdef["doubleSided"] = True

        mid = len(materials)
        materials.append(mdef)
        mat_map[name] = mid
        return mid

    nodes: List[Dict[str, object]] = []
    meshes: List[Dict[str, object]] = []
    total_tris = 0
    total_verts = 0

    def visit(nb: NodeBuilder) -> int:
        nonlocal total_tris, total_verts
        node_idx = len(nodes)
        nobj: Dict[str, object] = {
            "name": nb.name,
            "translation": [float(-nb.translation[0]), float(nb.translation[1]), float(nb.translation[2])],
            "rotation": mirror_quat_x(nb.rotation),
        }
        if nb.scale != (1.0, 1.0, 1.0):
            nobj["scale"] = [float(nb.scale[0]), float(nb.scale[1]), float(nb.scale[2])]
        children_ids: List[int] = []
        nodes.append(nobj)

        active_prims = [p for p in nb.prims.values() if p.tri_count > 0]
        if active_prims:
            gltf_prims: List[Dict[str, object]] = []
            for pr in active_prims:
                pos, nrm, uv0, uv1, col, idx = pr.finalize()
                # Mirror X for glTF RH->LH restoration in Babylon.js
                pos_m = pos.copy()
                pos_m[:, 0] = -pos_m[:, 0]
                nrm_m = nrm.copy()
                nrm_m[:, 0] = -nrm_m[:, 0]
                idx_m = idx.reshape(-1, 3)[:, [0, 2, 1]].reshape(-1).astype(np.uint32)
                tang_m = compute_tangents(pos_m, nrm_m, uv0, idx_m)

                attrs: Dict[str, int] = {
                    "POSITION": push_accessor(pos_m, 5126, "VEC3", target=34962, with_minmax=True),
                    "NORMAL": push_accessor(nrm_m, 5126, "VEC3", target=34962),
                    "TANGENT": push_accessor(tang_m, 5126, "VEC4", target=34962),
                    "TEXCOORD_0": push_accessor(uv0, 5126, "VEC2", target=34962),
                    "COLOR_0": push_accessor(col, 5126, "VEC4", target=34962),
                }
                if pr.include_uv2:
                    attrs["TEXCOORD_1"] = push_accessor(uv1, 5126, "VEC2", target=34962)

                idx_acc = push_accessor(idx_m, 5125, "SCALAR", target=34963)
                total_tris += int(idx_m.size // 3)
                total_verts += int(pos_m.shape[0])
                gltf_prims.append(
                    {
                        "attributes": attrs,
                        "indices": idx_acc,
                        "material": ensure_material(pr.material_name),
                    }
                )
            mesh_idx = len(meshes)
            meshes.append({"name": nb.name, "primitives": gltf_prims})
            nobj["mesh"] = mesh_idx

        for ch in nb.children:
            children_ids.append(visit(ch))
        if children_ids:
            nobj["children"] = children_ids
        return node_idx

    root_idx = visit(root_node)
    pad4()
    bin_chunk = b"".join(chunks)

    gltf: Dict[str, object] = {
        "asset": {"version": "2.0", "generator": generator},
        "scene": 0,
        "scenes": [{"nodes": [root_idx]}],
        "nodes": nodes,
        "meshes": meshes,
        "materials": materials,
        "bufferViews": buffer_views,
        "accessors": accessors,
        "buffers": [{"byteLength": len(bin_chunk)}],
    }
    if images:
        gltf["images"] = images
        gltf["textures"] = textures
        gltf["samplers"] = samplers

    json_bytes = json.dumps(gltf, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    jpad = (4 - (len(json_bytes) % 4)) % 4
    if jpad:
        json_bytes += b" " * jpad

    total_len = 12 + 8 + len(json_bytes) + 8 + len(bin_chunk)
    header = struct.pack("<III", 0x46546C67, 2, total_len)
    j_hdr = struct.pack("<II", len(json_bytes), 0x4E4F534A)
    b_hdr = struct.pack("<II", len(bin_chunk), 0x004E4942)

    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with open(out_path, "wb") as f:
        f.write(header)
        f.write(j_hdr)
        f.write(json_bytes)
        f.write(b_hdr)
        f.write(bin_chunk)

    return {
        "file": out_path,
        "bytes": os.path.getsize(out_path),
        "tris": total_tris,
        "verts": total_verts,
        "materials": [m["name"] for m in materials],
        "nodes": [n["name"] for n in nodes],
    }
