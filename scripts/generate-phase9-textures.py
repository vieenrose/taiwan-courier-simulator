#!/usr/bin/env python3
"""
Phase 9 deterministic PBR terrain + Taiwanese shophouse facade atlas pipeline.

Processes the three Nano Banana synthesized source textures (committed under
scripts/phase9-texture-src/):
  - cliff-rock.jpg    (East Taiwan fractured slate / basalt cliff albedo)
  - rice-paddies.jpg  (Chishang Huatung Rift Valley paddy patchwork aerial)
  - erdinggua.jpg     (Taiwanese weathered 二丁掛 ceramic tile facade)

and bakes shared PBR tiles + a 2048x2048 Taiwan facade atlas under
public/assets/pbr/:
  - terrain-rock-{albedo,normal,orm}.jpg      (1024, tri-planar cliffs)
  - terrain-paddy-{albedo,normal,orm}.jpg     (1024, Chishang paddies)
  - terrain-grass-{albedo,normal,orm}.jpg     (1024, coastal grass/scrub)
  - terrain-road-{albedo,normal,orm}.jpg      (1024, road-bed / gravel skirt)
  - facade-atlas-{albedo,normal,orm}.jpg      (2048, 13 facade cells)

Atlas layout is shared with src/engine/phase9Atlas.ts via
scripts/phase9-atlas-layout.json (and verified by tests/phase9.test.ts).

Run: python3 scripts/generate-phase9-textures.py
"""
from __future__ import annotations
import json
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "scripts" / "phase9-texture-src"
OUT = ROOT / "public" / "assets" / "pbr"
OUT.mkdir(parents=True, exist_ok=True)
LAYOUT = json.loads((ROOT / "scripts" / "phase9-atlas-layout.json").read_text())
SIZE = int(LAYOUT.get("size", 2048))

CJK_FONT_PATH = "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc"


def cjk_font(size: int):
    try:
        return ImageFont.truetype(CJK_FONT_PATH, size)
    except Exception:
        return ImageFont.load_default()


def rng_noise(seed: int, shape: tuple[int, int], blur: float = 0.0) -> np.ndarray:
    rng = np.random.default_rng(seed)
    a = rng.random(shape).astype(np.float32)
    if blur > 0:
        img = Image.fromarray(np.clip(a * 255, 0, 255).astype(np.uint8), "L").filter(ImageFilter.GaussianBlur(blur))
        a = np.asarray(img, dtype=np.float32) / 255.0
    return a


def seamless_mirror_blend(arr: np.ndarray, band: int = 48) -> np.ndarray:
    """Blend opposite edge bands symmetrically so the tile wraps cleanly (2D or 3D)."""
    is2d = arr.ndim == 2
    a = arr[..., None] if is2d else arr
    out = a.astype(np.float32).copy()
    h, w = out.shape[:2]
    b = min(band, h // 8, w // 8)
    if b <= 1:
        return out[..., 0] if is2d else out
    left = a[:, :b, :].copy()
    right = a[:, w - b:, :][:, ::-1, :].copy()
    for i in range(b):
        t = (i + 1) / (b + 1)
        wgt = 0.5 * t
        out[:, i, :] = a[:, i, :] * (1 - wgt) + right[:, i, :] * wgt
        out[:, w - 1 - i, :] = a[:, w - 1 - i, :] * (1 - wgt) + left[:, b - 1 - i, :] * wgt
    mid = out.copy()
    top = mid[:b, :, :].copy()
    bot = mid[h - b:, :, :][::-1, :, :].copy()
    for i in range(b):
        t = (i + 1) / (b + 1)
        wgt = 0.5 * t
        out[i, :, :] = mid[i, :, :] * (1 - wgt) + bot[i, :, :] * wgt
        out[h - 1 - i, :, :] = mid[h - 1 - i, :, :] * (1 - wgt) + top[b - 1 - i, :, :] * wgt
    out = np.clip(out, 0, 1)
    return out[..., 0] if is2d else out


def load_rgb(path: Path, size: int | None = None) -> np.ndarray:
    im = Image.open(path).convert("RGB")
    if size is not None:
        im = im.resize((size, size), Image.Resampling.LANCZOS)
    return np.asarray(im, dtype=np.float32) / 255.0


def grid(h: int, w: int):
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    return xx, yy


def sobel_channel(height: np.ndarray, strength: float = 2.2) -> tuple[np.ndarray, np.ndarray]:
    """Wrapped Sobel gradient (tileable). Returns (dx, dy) in height units."""
    dx = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * 0.5
    dy = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) * 0.5
    return dx * strength * 8.0, dy * strength * 8.0


def encode_normal(height: np.ndarray, strength: float = 2.2) -> np.ndarray:
    dx, dy = sobel_channel(height, strength)
    nx, ny, nz = -dx, dy, np.ones_like(dx)
    ln = np.sqrt(nx * nx + ny * ny + nz * nz)
    nx, ny, nz = nx / ln, ny / ln, nz / ln
    return np.clip(np.stack([nx * 0.5 + 0.5, ny * 0.5 + 0.5, nz * 0.5 + 0.5], axis=-1), 0, 1)


def save_pbr(name: str, rgb: np.ndarray, height: np.ndarray, rough: np.ndarray, metal: np.ndarray | float, ao: np.ndarray | float, normal_strength: float = 2.2):
    h, w = rgb.shape[:2]
    Image.fromarray(np.clip(rgb * 255, 0, 255).astype(np.uint8), "RGB").save(OUT / f"{name}-albedo.jpg", quality=92, subsampling=0)
    nrm = encode_normal(height, normal_strength)
    Image.fromarray(np.clip(nrm * 255, 0, 255).astype(np.uint8), "RGB").save(OUT / f"{name}-normal.jpg", quality=93, subsampling=0)
    if not isinstance(rough, np.ndarray):
        rough = np.full((h, w), float(rough), dtype=np.float32)
    if not isinstance(metal, np.ndarray):
        metal = np.full((h, w), float(metal), dtype=np.float32)
    if not isinstance(ao, np.ndarray):
        ao = np.full((h, w), float(ao), dtype=np.float32)
    orm = np.stack([np.clip(ao, 0, 1), np.clip(rough, 0, 1), np.clip(metal, 0, 1)], axis=-1)
    Image.fromarray(np.clip(orm * 255, 0, 255).astype(np.uint8), "RGB").save(OUT / f"{name}-orm.jpg", quality=92, subsampling=0)
    print(f"baked {name}: {w}x{h} albedo/normal/orm")


# ===========================================================================
# 1) TERRAIN PBR TILES (1024x1024)
# ===========================================================================
def build_terrain_rock():
    S = 1024
    src = load_rgb(SRC / "cliff-rock.jpg", S)
    albedo = seamless_mirror_blend(src, 56)
    # Lift slate tones slightly & add subtle cool/warm slate drift for sunlit facets
    luma = albedo.mean(axis=-1, keepdims=True)
    albedo = np.clip(luma + (albedo - luma) * 1.10, 0, 1) * np.array([0.97, 1.00, 1.04], dtype=np.float32)
    albedo = np.clip(albedo * 1.06 + 0.015, 0, 1)
    gray = albedo.mean(axis=-1)
    gray = (gray - gray.min()) / (np.ptp(gray) + 1e-5)
    fine = rng_noise(9001, (S, S), 1.1)
    height = np.clip(gray * 0.78 + fine * 0.22, 0, 1)
    rough = np.clip(0.70 + (1 - gray) * 0.20 + fine * 0.08, 0, 1)
    ao = np.clip(0.72 + gray * 0.28, 0, 1)
    save_pbr("terrain-rock", albedo, height, rough, 0.02, ao, normal_strength=3.2)


def build_terrain_paddy():
    S = 1024
    src = load_rgb(SRC / "rice-paddies.jpg", S)
    albedo = seamless_mirror_blend(src, 40)
    # Richer emerald/golden/flooded patchwork contrast so Chishang reads unmistakably from mountain vistas
    lum = albedo.mean(axis=-1, keepdims=True)
    albedo = np.clip(lum + (albedo - lum) * 1.48, 0, 1)
    albedo = np.clip((albedo - 0.42) * 1.20 + 0.45, 0.015, 1)
    # Push golden rice & warm earth parcels while keeping emerald fields lush
    warm = np.clip((albedo[..., 0] - albedo[..., 2]) * 2.4 + 0.18, 0.0, 1.0)[..., None]
    albedo = albedo * (1.0 - warm * 0.34) + (albedo * np.array([1.16, 1.03, 0.72], dtype=np.float32)) * (warm * 0.34)
    albedo = np.clip(albedo * np.array([1.05, 1.04, 0.92], dtype=np.float32) * 1.08, 0, 1)
    # Height: fields gently flat, bund roads/ridges slightly raised; crop rows subtle
    g = albedo[..., 1]
    green = g - 0.5 * (albedo[..., 0] + albedo[..., 2])
    fine = rng_noise(9011, (S, S), 0.8)
    rows = 0.5 + 0.5 * np.sin(np.arange(S, dtype=np.float32)[:, None] * 0.42)
    height = np.clip(0.42 + green * 0.25 + rows * 0.07 + fine * 0.08, 0, 1)
    # Flooded water parcels (dark & bluish) become glossier with low roughness
    dry = np.clip((albedo.mean(axis=-1) - 0.28) * 2.2, 0, 1)
    rough = np.clip(0.34 + dry * 0.48 + fine * 0.06, 0, 1)
    ao = np.clip(0.90 + green * 0.14, 0, 1)
    save_pbr("terrain-paddy", albedo, height, rough, 0.0, ao, normal_strength=1.15)


def build_terrain_grass():
    S = 1024
    rng = np.random.default_rng(9021)
    xx, yy = grid(S, S)
    base = np.zeros((S, S, 3), dtype=np.float32)
    # Humid East Taiwan coastal grass & low scrub (deep olive / fern / dry miscanthus)
    n1 = rng_noise(9022, (S, S), 26.0)
    n2 = rng_noise(9023, (S, S), 6.0)
    n3 = rng_noise(9024, (S, S), 1.2)
    def tile_noise(seed, freq, blur):
        small = rng_noise(seed, (freq, freq), 0)
        im = Image.fromarray(np.clip(small * 255, 0, 255).astype(np.uint8), "L").resize((S, S), Image.Resampling.BICUBIC)
        if blur > 0:
            im = im.filter(ImageFilter.GaussianBlur(blur))
        return np.asarray(im, dtype=np.float32) / 255.0
    macro = tile_noise(9025, 8, 18.0)
    mid = tile_noise(9026, 32, 3.0)
    fine = tile_noise(9027, 128, 0.7)
    # Color palette: deep olive green -> warm dry straw-green -> dark moss
    r = 0.24 + macro * 0.10 + mid * 0.10 - 0.03
    g = 0.35 + macro * 0.11 + mid * 0.12 + fine * 0.05
    b = 0.16 + macro * 0.05 + mid * 0.04
    straw = np.clip((macro - 0.58) * 3.2, 0, 1)[..., None]
    base = np.stack([r, g, b], axis=-1)
    straw_col = np.array([0.52, 0.47, 0.25], dtype=np.float32)
    base = base * (1 - straw * 0.42) + straw_col * (straw * 0.42)
    # Scatter thousands of small directional blade strokes wrapped toroidally
    canvas = Image.fromarray(np.clip(base * 255, 0, 255).astype(np.uint8), "RGB")
    d = ImageDraw.Draw(canvas)
    for _ in range(24000):
        cx = rng.random() * S
        cy = rng.random() * S
        ang = rng.normal(-np.pi * 0.5, 0.5)
        ln = 3.0 + rng.random() * 9.0
        dx = np.cos(ang) * ln
        dy = np.sin(ang) * ln
        col = (36 + int(rng.random() * 54), 56 + int(rng.random() * 62), 24 + int(rng.random() * 26))
        for ox in (-S, 0, S):
            for oy in (-S, 0, S):
                if -20 < cx + ox < S + 20 and -20 < cy + oy < S + 20:
                    d.line([(cx + ox, cy + oy), (cx + ox + dx, cy + oy + dy)], fill=col, width=1)
    # Soft wrapped moss/dirt patches
    for _ in range(180):
        cx, cy = rng.random() * S, rng.random() * S
        rad = 10 + rng.random() * 42
        col = (52, 47, 34) if rng.random() < 0.5 else (38, 62, 34)
        for ox in (-S, 0, S):
            for oy in (-S, 0, S):
                if -rad < cx + ox < S + rad and -rad < cy + oy < S + rad:
                    d.ellipse([cx + ox - rad, cy + oy - rad * 0.6, cx + ox + rad, cy + oy + rad * 0.6], fill=col)
    albedo = np.asarray(canvas, dtype=np.float32) / 255.0
    albedo = albedo * 0.55 + base * 0.45
    albedo = np.clip(albedo * 1.05, 0, 1)
    height = np.clip(0.35 + (albedo[..., 1] - 0.25) * 0.75 + fine * 0.16, 0, 1)
    rough = np.clip(0.82 + fine * 0.13 - (albedo[..., 0] - albedo[..., 1]) * 0.10, 0, 1)
    ao = np.clip(0.78 + height * 0.24, 0, 1)
    save_pbr("terrain-grass", albedo, height, rough, 0.0, ao, normal_strength=1.6)


def build_terrain_road():
    S = 1024
    rng = np.random.default_rng(9031)
    # Smooth asphalt + compacted gravel shoulder transition tile (fine aggregate, subtle wear)
    fine = rng_noise(9032, (S, S), 0.6)
    mid = rng_noise(9033, (S, S), 3.0)
    macro = rng_noise(9034, (S, S), 22.0)
    base_v = 0.235 + (fine - 0.5) * 0.11 + (mid - 0.5) * 0.07
    albedo = np.stack([base_v * 0.97, base_v * 0.99, base_v * 1.03], axis=-1)
    # Dusty gravel patches where the tile transitions toward the verge
    gravel = np.clip((macro - 0.46) * 2.6, 0, 1)[..., None]
    gcol = np.array([0.44, 0.41, 0.35], dtype=np.float32)
    albedo = albedo * (1 - gravel * 0.38) + gcol * (gravel * 0.38)
    # Aggregate pebble speckle wrapped
    canvas = Image.fromarray(np.clip(albedo * 255, 0, 255).astype(np.uint8), "RGB")
    d = ImageDraw.Draw(canvas)
    for _ in range(3600):
        cx, cy = rng.random() * S, rng.random() * S
        rad = 0.8 + rng.random() * 2.4
        shade = 70 + int(rng.random() * 110)
        col = (shade, shade, int(shade * 1.03))
        for ox in (-S, 0, S):
            for oy in (-S, 0, S):
                if -4 < cx + ox < S + 4 and -4 < cy + oy < S + 4:
                    d.ellipse([cx + ox - rad, cy + oy - rad, cx + ox + rad, cy + oy + rad], fill=col)
    albedo = np.asarray(canvas, dtype=np.float32) / 255.0
    height = np.clip(0.42 + (fine - 0.5) * 0.36 + gravel[..., 0] * 0.20, 0, 1)
    rough = np.clip(0.70 + gravel[..., 0] * 0.20 + (fine - 0.5) * 0.12, 0, 1)
    ao = np.clip(0.84 + fine * 0.16, 0, 1)
    save_pbr("terrain-road", albedo, height, rough, 0.0, ao, normal_strength=1.7)


# ===========================================================================
# 2) TAIWAN FACADE 2048x2048 PBR ATLAS (13 cells)
# ===========================================================================
class FacadeAtlas:
    def __init__(self):
        self.rgb = np.zeros((SIZE, SIZE, 3), dtype=np.float32)
        self.height = np.full((SIZE, SIZE), 0.5, dtype=np.float32)
        self.rough = np.full((SIZE, SIZE), 0.7, dtype=np.float32)
        self.metal = np.zeros((SIZE, SIZE), dtype=np.float32)
        self.ao = np.ones((SIZE, SIZE), dtype=np.float32)

    def rect_px(self, region: str):
        u0, v0, u1, v1 = LAYOUT["facade"][region]["rect"]
        return int(round(u0 * SIZE)), int(round(v0 * SIZE)), int(round(u1 * SIZE)), int(round(v1 * SIZE))

    def paste(self, region: str, rgb: np.ndarray, height: np.ndarray, rough, metal, ao):
        x0, y0, x1, y1 = self.rect_px(region)
        w, h = x1 - x0, y1 - y0
        if rgb.shape[0] != h or rgb.shape[1] != w:
            img = Image.fromarray(np.clip(rgb * 255, 0, 255).astype(np.uint8), "RGB").resize((w, h), Image.Resampling.LANCZOS)
            rgb = np.asarray(img, dtype=np.float32) / 255.0
        if height.shape[0] != h or height.shape[1] != w:
            him = Image.fromarray(np.clip(height * 255, 0, 255).astype(np.uint8), "L").resize((w, h), Image.Resampling.LANCZOS)
            height = np.asarray(him, dtype=np.float32) / 255.0
        def fit(a, val):
            if not isinstance(a, np.ndarray):
                return np.full((h, w), float(a), dtype=np.float32)
            if a.shape[0] != h or a.shape[1] != w:
                im = Image.fromarray(np.clip(a * 255, 0, 255).astype(np.uint8), "L").resize((w, h), Image.Resampling.LANCZOS)
                a = np.asarray(im, dtype=np.float32) / 255.0
            return np.clip(a, 0, 1)
        self.rgb[y0:y1, x0:x1] = np.clip(rgb, 0, 1)
        self.height[y0:y1, x0:x1] = np.clip(height, 0, 1)
        self.rough[y0:y1, x0:x1] = fit(rough, 0)
        self.metal[y0:y1, x0:x1] = fit(metal, 0)
        self.ao[y0:y1, x0:x1] = fit(ao, 1)

    def save(self):
        Image.fromarray(np.clip(self.rgb * 255, 0, 255).astype(np.uint8), "RGB").save(OUT / "facade-atlas-albedo.jpg", quality=92, subsampling=0)
        # Normal: per-cell Sobel with edge wrap inside cells is approximated via global sobel
        # (regions already inset by cell boundaries; mortar/panel borders hide seams).
        dx, dy = sobel_channel(self.height, 2.0)
        nx, ny, nz = -dx, dy, np.ones_like(dx)
        ln = np.sqrt(nx * nx + ny * ny + nz * nz)
        nrm = np.stack([nx / ln * 0.5 + 0.5, ny / ln * 0.5 + 0.5, nz / ln * 0.5 + 0.5], axis=-1)
        Image.fromarray(np.clip(nrm * 255, 0, 255).astype(np.uint8), "RGB").save(OUT / "facade-atlas-normal.jpg", quality=93, subsampling=0)
        orm = np.stack([self.ao, self.rough, self.metal], axis=-1)
        Image.fromarray(np.clip(orm * 255, 0, 255).astype(np.uint8), "RGB").save(OUT / "facade-atlas-orm.jpg", quality=92, subsampling=0)
        print(f"baked facade-atlas: {SIZE}x{SIZE} albedo/normal/orm")


def build_facade_atlas():
    A = FacadeAtlas()
    # --- erdinggua 二丁掛 ceramic tile (Nano Banana) ---
    tile_src = load_rgb(SRC / "erdinggua.jpg", 1024)
    tile_src = seamless_mirror_blend(tile_src, 28)
    # tileWarm: original warm tan ceramic
    t_lin = np.clip(tile_src * 1.04, 0, 1)
    t_gray = seamless_mirror_blend(load_rgb(SRC / "erdinggua.jpg", 1024).mean(axis=-1), 28)
    t_h = np.clip((t_gray - t_gray.min()) / (np.ptp(t_gray) + 1e-5) * 0.86 + rng_noise(9101, (1024, 1024), 0.8) * 0.14, 0, 1)
    t_r = np.clip(0.68 + (1 - t_h) * 0.14, 0, 1)
    t_ao = np.clip(0.80 + t_h * 0.20, 0, 1)
    A.paste("tileWarm", t_lin, t_h, t_r, 0.02, t_ao)

    # tileCool: weathered pale grey-blue glaze variant (common Taiwan 透天厝)
    luma = tile_src.mean(axis=-1, keepdims=True)
    cool = np.clip(luma * np.array([0.86, 0.93, 1.00], dtype=np.float32) + 0.04, 0, 1)
    A.paste("tileCool", cool, t_h, t_r * 0.94, 0.02, t_ao)

    # tileTerracotta: classic red-brown / pink tile variant
    warm = np.clip(tile_src * np.array([1.10, 0.80, 0.72], dtype=np.float32), 0, 1)
    A.paste("tileTerracotta", warm, t_h, t_r, 0.02, t_ao)

    # --- 洗石子 pebble-wash exposed aggregate (procedural high craft) ---
    def pebble_wash(seed: int, base_col: tuple[float, float, float], var: int):
        S = 512
        rng = np.random.default_rng(seed)
        img = Image.new("RGB", (S, S), tuple(int(c * 255) for c in base_col))
        d = ImageDraw.Draw(img)
        cols = [
            (196, 190, 178), (164, 158, 148), (124, 120, 114),
            (220, 214, 202), (98, 96, 92), (176, 166, 150),
        ]
        for _ in range(9000):
            cx, cy = rng.random() * S, rng.random() * S
            rx = 1.6 + rng.random() * 3.7
            ry = rx * (0.65 + rng.random() * 0.45)
            base = cols[int(rng.random() * len(cols))]
            delta = int((rng.random() - 0.5) * var)
            col = tuple(max(0, min(255, c + delta)) for c in base)
            for ox in (-S, 0, S):
                for oy in (-S, 0, S):
                    if -6 < cx + ox < S + 6 and -6 < cy + oy < S + 6:
                        d.ellipse([cx + ox - rx, cy + oy - ry, cx + ox + rx, cy + oy + ry], fill=col)
        rgb = np.asarray(img, dtype=np.float32) / 255.0
        fine = rng_noise(seed + 1, (S, S), 0.7)
        h = np.clip(0.35 + (rgb.mean(axis=-1) - 0.45) * 1.0 + fine * 0.2, 0, 1)
        rough = np.clip(0.78 + fine * 0.14, 0, 1)
        ao = np.clip(0.84 + h * 0.16, 0, 1)
        return rgb, h, rough, ao

    pw_rgb, pw_h, pw_r, pw_ao = pebble_wash(9111, (0.56, 0.54, 0.49), 24)
    A.paste("pebbleWash", pw_rgb, pw_h, pw_r, 0.01, pw_ao)
    pd_rgb, pd_h, pd_r, pd_ao = pebble_wash(9121, (0.38, 0.39, 0.38), 18)
    A.paste("pebbleDark", pd_rgb, pd_h, pd_r, 0.01, pd_ao)

    # --- corrugated sheet-metal 鐵皮加蓋 additions (green / blue) ---
    def corrugated(seed: int, base: tuple[float, float, float], rust: float):
        S = 512
        xx, yy = grid(S, S)
        rng = np.random.default_rng(seed)
        rib = 0.5 + 0.5 * np.sin(xx / S * np.pi * 2 * 18)
        streak = rng_noise(seed + 2, (S, 12), 1.0)
        streak = np.asarray(Image.fromarray((streak * 255).astype(np.uint8)).resize((S, S), Image.Resampling.BICUBIC), dtype=np.float32) / 255.0
        fine = rng_noise(seed + 3, (S, S), 0.8)
        shade = 0.78 + rib * 0.26 + (streak - 0.5) * 0.12 + (fine - 0.5) * 0.05
        rgb = np.stack([base[0] * shade, base[1] * shade, base[2] * shade], axis=-1)
        # Rust weeps along sheet laps & screw rows
        rust_mask = np.clip((streak - 0.64) * 3.0, 0, 1) * rust
        rust_col = np.array([0.48, 0.26, 0.13], dtype=np.float32)
        rgb = rgb * (1 - rust_mask[..., None] * 0.55) + rust_col * (rust_mask[..., None] * 0.55)
        # Horizontal lap seams every 1/4
        lap = (np.abs(((yy / S * 4) % 1.0) - 0.02) < 0.025).astype(np.float32)
        rgb = rgb * (1 - lap[..., None] * 0.24)
        h = np.clip(0.35 + rib * 0.50 + fine * 0.10, 0, 1)
        rough = np.clip(0.40 + rust_mask * 0.34 + fine * 0.10, 0, 1)
        metal = np.clip(0.48 - rust_mask * 0.42, 0, 1)
        ao = np.clip(0.72 + rib * 0.28, 0, 1)
        return np.clip(rgb, 0, 1), h, rough, metal, ao

    mg, mgh, mgr, mgm, mgao = corrugated(9141, (0.24, 0.42, 0.28), 0.6)
    A.paste("metalGreen", mg, mgh, mgr, mgm, mgao)
    mb, mbh, mbr, mbm, mbao = corrugated(9151, (0.24, 0.38, 0.48), 0.45)
    A.paste("metalBlue", mb, mbh, mbr, mbm, mbao)

    # --- rolling steel shutter 鐵捲門 ---
    S = 512
    xx, yy = grid(S, S)
    rng = np.random.default_rng(9161)
    fine = rng_noise(9162, (S, S), 0.6)
    slat = 0.5 + 0.5 * np.sin(yy / S * np.pi * 2 * 24)
    shade = 0.58 + slat * 0.23 + (fine - 0.5) * 0.06
    rgb = np.stack([shade * 0.98, shade * 1.01, shade * 1.04], axis=-1)
    # vertical grime/drip streaks and darker guide rails on edges
    streak = rng_noise(9163, (S, 24), 1.0)
    streak = np.asarray(Image.fromarray((streak * 255).astype(np.uint8)).resize((S, S), Image.Resampling.BICUBIC), dtype=np.float32) / 255.0
    grime = np.clip((streak - 0.55) * 2.2, 0, 1)[..., None]
    rgb = rgb * (1 - grime * 0.30) + np.array([0.28, 0.25, 0.21], dtype=np.float32) * (grime * 0.30)
    edge = np.minimum(xx, S - 1 - xx) / S
    rail = np.clip(1 - edge / 0.045, 0, 1)[..., None]
    rgb = rgb * (1 - rail * 0.45) + np.array([0.24, 0.27, 0.30], dtype=np.float32) * (rail * 0.45)
    # Bottom rubber seal
    bottom = (yy > S * 0.955).astype(np.float32)[..., None]
    rgb = rgb * (1 - bottom * 0.65)
    h = np.clip(0.30 + slat * 0.50 + fine * 0.08, 0, 1)
    rough = np.clip(0.48 + grime[..., 0] * 0.32 + rail[..., 0] * 0.10, 0, 1)
    metal = np.clip(0.42 - grime[..., 0] * 0.25, 0, 1)
    ao = np.clip(0.68 + slat * 0.32, 0, 1)
    A.paste("shutter", np.clip(rgb, 0, 1), h, rough, metal, ao)

    # --- ground-floor shop glass with warm interior display hints ---
    S = 512
    rng = np.random.default_rng(9171)
    xx, yy = grid(S, S)
    base = np.zeros((S, S, 3), dtype=np.float32)
    base[:] = np.array([0.10, 0.15, 0.17], dtype=np.float32)
    # Warm interior glow zones
    glow = np.clip(1 - np.hypot((xx - S * 0.5) / (S * 0.45), (yy - S * 0.54) / (S * 0.40)), 0, 1) ** 1.4
    warm = np.array([0.88, 0.65, 0.34], dtype=np.float32)
    base = base + glow[..., None] * warm * 0.72
    # Shelves / goods silhouettes
    img = Image.fromarray(np.clip(base * 255, 0, 255).astype(np.uint8), "RGB")
    d = ImageDraw.Draw(img)
    for shelf in (0.34, 0.52, 0.70):
        y = int(shelf * S)
        d.rectangle([24, y, S - 24, y + 6], fill=(42, 36, 30))
        x = 34
        while x < S - 50:
            w = 14 + int(rng.random() * 26)
            h = 18 + int(rng.random() * 36)
            col = (
                110 + int(rng.random() * 130),
                82 + int(rng.random() * 100),
                46 + int(rng.random() * 70),
            )
            d.rectangle([x, y - h, x + w, y], fill=col)
            x += w + 6 + int(rng.random() * 10)
    # Aluminum mullions dividing glass into 3 bays + top transom
    for mx in (0.02, 0.34, 0.66, 0.97):
        x = int(mx * S)
        d.rectangle([x - 7, 0, x + 7, S], fill=(150, 156, 160))
    d.rectangle([0, 0, S, 18], fill=(138, 144, 148))
    d.rectangle([0, S - 26, S, S], fill=(122, 126, 128))
    rgb = np.asarray(img, dtype=np.float32) / 255.0
    fine = rng_noise(9172, (S, S), 0.7)
    h = np.clip(0.45 + fine * 0.12, 0, 1)
    rough = np.clip(0.10 + (1 - glow) * 0.24 + fine * 0.05, 0, 1)
    metal = np.clip(0.05 + glow * 0.05, 0, 1)
    ao = np.ones((S, S), dtype=np.float32)
    A.paste("shopGlass", rgb, h, rough, metal, ao)

    # --- AC condenser unit (outdoor split-unit with fan grille) ---
    S = 512
    img = Image.new("RGB", (S, S), (196, 198, 194))
    d = ImageDraw.Draw(img)
    # Off-white metal cabinet with side vents & rust drip at base
    d.rectangle([12, 12, S - 12, S - 12], fill=(206, 207, 202), outline=(150, 152, 148), width=6)
    d.rectangle([20, 20, S - 20, S - 20], fill=(196, 199, 195))
    # Circular fan grille
    cx, cy, r = S // 2 - 42, S // 2, 168
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(52, 57, 60), outline=(168, 172, 172), width=14)
    for k in range(1, 6):
        rr = int(r * k / 5.6)
        d.ellipse([cx - rr, cy - rr, cx + rr, cy + rr], outline=(132, 138, 140), width=4)
    for a in range(0, 180, 30):
        import math
        rad = math.radians(a)
        x0 = cx - math.cos(rad) * r
        y0 = cy - math.sin(rad) * r
        x1 = cx + math.cos(rad) * r
        y1 = cy + math.sin(rad) * r
        d.line([(x0, y0), (x1, y1)], fill=(128, 134, 136), width=5)
    # Side louver slots
    for y in range(40, S - 50, 26):
        d.rectangle([S - 88, y, S - 34, y + 11], fill=(116, 120, 122))
    # Brand plate (fictional) + service valves
    d.rounded_rectangle([28, 32, 168, 76], radius=8, fill=(36, 62, 92))
    try:
        f = cjk_font(24)
        d.text((98, 54), "東岸冷氣", fill=(232, 240, 248), font=f, anchor="mm")
    except Exception:
        pass
    # Rusty base bracket drip
    for y in range(S - 88, S - 26):
        alpha = (y - (S - 88)) / 62.0
        d.line([(24, y), (S - 24, y)], fill=(int(206 - 92 * alpha), int(200 - 106 * alpha), int(190 - 112 * alpha)), width=1)
    rgb = np.asarray(img, dtype=np.float32) / 255.0
    rng = np.random.default_rng(9181)
    fine = rng_noise(9182, (S, S), 0.8)
    h = np.clip(0.40 + (1 - rgb.mean(axis=-1)) * 0.42 + fine * 0.12, 0, 1)
    rough = np.clip(0.52 + fine * 0.18, 0, 1)
    metal = 0.28
    ao = np.clip(0.80 + 0.20 * (1 - rgb.mean(axis=-1) * 0.5), 0, 1)
    A.paste("acUnit", rgb, h, rough, metal, ao)

    # --- weathered board-formed concrete / arcade walls / plinth ---
    S = 512
    rng = np.random.default_rng(9191)
    fine = rng_noise(9192, (S, S), 0.8)
    macro = rng_noise(9193, (S, S), 18.0)
    xx, yy = grid(S, S)
    v = 0.62 + (macro - 0.5) * 0.17 + (fine - 0.5) * 0.07
    rgb = np.stack([v * 1.01, v * 1.00, v * 0.96], axis=-1)
    # Formwork panel joints
    joint = ((np.abs((xx / S * 3) % 1 - 0) < 0.012) | (np.abs((yy / S * 3) % 1 - 0) < 0.012)).astype(np.float32)
    rgb *= (1 - joint[..., None] * 0.30)
    # Subtle vertical water stain streaks + base grime
    streak = rng_noise(9194, (S, 18), 1.0)
    streak = np.asarray(Image.fromarray((streak * 255).astype(np.uint8)).resize((S, S), Image.Resampling.BICUBIC), dtype=np.float32) / 255.0
    grime = np.clip((streak - 0.54) * 1.9, 0, 1)[..., None]
    rgb = rgb * (1 - grime * 0.22) + np.array([0.30, 0.29, 0.25], dtype=np.float32) * (grime * 0.22)
    base = np.clip((yy / S - 0.86) / 0.14, 0, 1)[..., None]
    rgb = rgb * (1 - base * 0.35) + np.array([0.30, 0.32, 0.27], dtype=np.float32) * (base * 0.35)
    h = np.clip(0.46 + (macro - 0.5) * 0.25 + (fine - 0.5) * 0.18 - joint * 0.25, 0, 1)
    rough = np.clip(0.82 + (fine - 0.5) * 0.16, 0, 1)
    ao = np.clip(0.84 + (1 - joint) * 0.14, 0, 1)
    A.paste("concrete", np.clip(rgb, 0, 1), h, rough, 0.01, ao)

    # --- rooftop waterproof membrane / parapet ---
    S = 512
    rng = np.random.default_rng(9201)
    fine = rng_noise(9202, (S, S), 1.2)
    macro = rng_noise(9203, (S, S), 24.0)
    xx, yy = grid(S, S)
    seam = ((np.abs((xx / S * 4) % 1 - 0) < 0.012) | (np.abs((yy / S * 2) % 1 - 0) < 0.012)).astype(np.float32)
    v = 0.42 + (macro - 0.5) * 0.16 + (fine - 0.5) * 0.08 - seam * 0.10
    rgb = np.stack([v * 1.0, v * 1.02, v * 1.04], axis=-1)
    # Lichen/moss patches on older rooftops
    moss = np.clip((macro - 0.58) * 3.2, 0, 1)[..., None]
    rgb = rgb * (1 - moss * 0.35) + np.array([0.24, 0.30, 0.20], dtype=np.float32) * (moss * 0.35)
    h = np.clip(0.40 + (fine - 0.5) * 0.20 - seam * 0.2, 0, 1)
    rough = np.clip(0.78 + (fine - 0.5) * 0.18, 0, 1)
    A.paste("roofWaterproof", np.clip(rgb, 0, 1), h, rough, 0.01, np.clip(0.82 + fine * 0.18, 0, 1))

    # --- aluminum sliding window frame with glass panes ---
    S = 512
    rng = np.random.default_rng(9211)
    img = Image.new("RGB", (S, S), (168, 174, 178))
    d = ImageDraw.Draw(img)
    # Outer frame
    d.rectangle([0, 0, S, S], fill=(155, 162, 166))
    # Glass panes (4-pane sliding window) with reflections
    panes = [(22, 22, S // 2 - 10, S // 2 - 10), (S // 2 + 10, 22, S - 22, S // 2 - 10),
             (22, S // 2 + 10, S // 2 - 10, S - 22), (S // 2 + 10, S // 2 + 10, S - 22, S - 22)]
    for (x0, y0, x1, y1) in panes:
        d.rectangle([x0, y0, x1, y1], fill=(36, 50, 58))
        # sky reflection gradient
        for gy in range(y0, y1, 4):
            t = (gy - y0) / max(1, y1 - y0)
            col = (int(48 + 54 * t), int(68 + 66 * t), int(82 + 74 * t))
            d.rectangle([x0, gy, x1, gy + 4], fill=col)
        # faint warm interior curtain hint in one pane
        if (x0 < S // 2) == (y0 > S // 2):
            d.rectangle([x0 + 8, y0 + 8, x0 + (x1 - x0) // 2, y1 - 8], fill=(120, 104, 78))
    # Security grille bars (common Taiwanese 鐵窗) on lower panes
    for x in range(46, S // 2 - 10, 26):
        d.rectangle([x, S // 2 + 16, x + 7, S - 26], fill=(98, 102, 104))
        d.rectangle([x + S // 2, S // 2 + 16, x + S // 2 + 7, S - 26], fill=(98, 102, 104))
    rgb = np.asarray(img, dtype=np.float32) / 255.0
    fine = rng_noise(9212, (S, S), 0.7)
    h = np.clip(0.42 + (rgb.mean(axis=-1) > 0.5).astype(np.float32) * 0.20 + fine * 0.08, 0, 1)
    rough = np.clip(0.18 + (rgb.mean(axis=-1) > 0.5) * 0.34 + fine * 0.08, 0, 1)
    metal = np.clip(0.18 + (rgb.mean(axis=-1) > 0.5) * 0.32, 0, 1)
    ao = np.ones((S, S), dtype=np.float32)
    A.paste("windowFrame", rgb, h, rough, metal, ao)

    A.save()


if __name__ == "__main__":
    build_terrain_rock()
    build_terrain_paddy()
    build_terrain_grass()
    build_terrain_road()
    build_facade_atlas()
    print("Phase 9 textures complete ->", OUT)
