#!/usr/bin/env python3
"""
Phase 8 deterministic PBR texture atlas pipeline.

Processes the three Nano Banana synthesized source textures (committed under
scripts/phase8-texture-src/):
  - vinyl.jpg          (cockpit dark pebble-grain vinyl)
  - reefer-sidewall.jpg (corrugated reefer sidewall)
  - rear-doors.jpg     (trailer rear double barn doors)

and bakes three shared 2048x2048 PBR trim atlases under public/assets/pbr/:
  - interior-trim-{albedo,normal,orm}.jpg
  - trailer-atlas-{albedo,normal,orm}.jpg
  - vehicle-atlas-{albedo,normal,orm}.jpg

Each atlas cell layout is shared with scripts/generate-phase8-models.mjs and
src/engine/phase8Atlas.ts via scripts/phase8-atlas-layout.json.

Run: python3 scripts/generate-phase8-textures.py
"""
from __future__ import annotations
import json, math, os
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "scripts" / "phase8-texture-src"
OUT = ROOT / "public" / "assets" / "pbr"
OUT.mkdir(parents=True, exist_ok=True)
LAYOUT = json.loads((ROOT / "scripts" / "phase8-atlas-layout.json").read_text())
SIZE = int(LAYOUT.get("size", 2048))

CJK_FONT_PATH = "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc"
FONT_PATH = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"


def cjk_font(size: int):
    try:
        return ImageFont.truetype(CJK_FONT_PATH, size)
    except Exception:
        return ImageFont.load_default()


def latin_font(size: int):
    try:
        return ImageFont.truetype(FONT_PATH, size)
    except Exception:
        return cjk_font(size)


def rng_noise(seed: int, shape: tuple[int, int], blur: float = 0.0) -> np.ndarray:
    rng = np.random.default_rng(seed)
    a = rng.random(shape).astype(np.float32)
    if blur > 0:
        img = Image.fromarray(np.clip(a * 255, 0, 255).astype(np.uint8), "L").filter(ImageFilter.GaussianBlur(blur))
        a = np.asarray(img, dtype=np.float32) / 255.0
    return a


def seamless_mirror_blend(arr: np.ndarray, band: int = 48) -> np.ndarray:
    """Make a subtly noisy texture tileable by mirror-blending opposite edge bands."""
    out = arr.astype(np.float32).copy()
    h, w = out.shape[:2]
    b = min(band, h // 8, w // 8)
    for i in range(b):
        t = i / max(1, b - 1)  # 1 at edge, 0 inward
        out[:, i, :] = out[:, i, :] * (1 - t * 0.5) + out[:, w - 1 - i, :][:, :] * (t * 0.5)
        out[:, w - 1 - i, :] = out[:, w - 1 - i, :] * (1 - t * 0.5) + out[:, i, :] * (t * 0.5)
        out[i, :, :] = out[i, :, :] * (1 - t * 0.5) + out[h - 1 - i, :, :] * (t * 0.5)
        out[h - 1 - i, :, :] = out[h - 1 - i, :, :] * (1 - t * 0.5) + out[i, :, :] * (t * 0.5)
    return out


def load_rgb(path: Path, size: int | None = None) -> np.ndarray:
    im = Image.open(path).convert("RGB")
    if size is not None:
        im = im.resize((size, size), Image.Resampling.LANCZOS)
    return np.asarray(im, dtype=np.float32) / 255.0


class AtlasBuilder:
    def __init__(self, name: str):
        self.name = name
        self.rgb = np.zeros((SIZE, SIZE, 3), dtype=np.float32)
        self.height = np.full((SIZE, SIZE), 0.5, dtype=np.float32)
        self.rough = np.full((SIZE, SIZE), 0.6, dtype=np.float32)
        self.metal = np.zeros((SIZE, SIZE), dtype=np.float32)
        self.ao = np.ones((SIZE, SIZE), dtype=np.float32)
        self.tileable: list[tuple[str, tuple[int, int, int, int]]] = []

    def rect_px(self, layout_key: str, region: str) -> tuple[int, int, int, int]:
        u0, v0, u1, v1 = layout_key[region]["rect"]
        return (int(round(u0 * SIZE)), int(round(v0 * SIZE)), int(round(u1 * SIZE)), int(round(v1 * SIZE)))

    def paste(self, layout_key: str, region: str, rgb: np.ndarray, height: np.ndarray | None = None,
              rough: np.ndarray | float = 0.55, metal: np.ndarray | float = 0.0,
              ao: np.ndarray | float = 1.0, tileable: bool = False):
        x0, y0, x1, y1 = self.rect_px(layout_key, region)
        w, h = x1 - x0, y1 - y0
        if rgb.shape[0] != h or rgb.shape[1] != w:
            img = Image.fromarray(np.clip(rgb * 255, 0, 255).astype(np.uint8), "RGB").resize((w, h), Image.Resampling.LANCZOS)
            rgb = np.asarray(img, dtype=np.float32) / 255.0
        if height is None:
            height = np.full((h, w), 0.5, dtype=np.float32)
        elif height.shape[0] != h or height.shape[1] != w:
            him = Image.fromarray(np.clip(height * 255, 0, 255).astype(np.uint8), "L").resize((w, h), Image.Resampling.LANCZOS)
            height = np.asarray(him, dtype=np.float32) / 255.0
        self.rgb[y0:y1, x0:x1] = np.clip(rgb, 0, 1)
        self.height[y0:y1, x0:x1] = np.clip(height, 0, 1)
        self.rough[y0:y1, x0:x1] = rough if isinstance(rough, (int, float)) else np.clip(rough, 0, 1)
        self.metal[y0:y1, x0:x1] = metal if isinstance(metal, (int, float)) else np.clip(metal, 0, 1)
        self.ao[y0:y1, x0:x1] = ao if isinstance(ao, (int, float)) else np.clip(ao, 0, 1)
        if tileable:
            self.tileable.append((region, (x0, y0, x1, y1)))

    def compute_normal(self, strength: float = 2.2) -> np.ndarray:
        h = self.height.astype(np.float32)
        # Build per-pixel height with wrap-around inside tileable cells for seamless normals.
        hp = np.pad(h, 1, mode="edge")
        dx = (hp[1:-1, 2:] - hp[1:-1, :-2]) * 0.5
        dy = (hp[2:, 1:-1] - hp[:-2, 1:-1]) * 0.5
        # For tileable cells compute wrapped gradients cell-by-cell.
        for _name, (x0, y0, x1, y1) in self.tileable:
            cell = h[y0:y1, x0:x1]
            cdx = (np.roll(cell, -1, axis=1) - np.roll(cell, 1, axis=1)) * 0.5
            cdy = (np.roll(cell, -1, axis=0) - np.roll(cell, 1, axis=0)) * 0.5
            dx[y0:y1, x0:x1] = cdx
            dy[y0:y1, x0:x1] = cdy
        # Tangent-space normal, +Y up (green up when invertY=false image top-left UV).
        nx = -dx * strength * 8.0
        ny = dy * strength * 8.0
        nz = np.ones_like(nx)
        ln = np.sqrt(nx * nx + ny * ny + nz * nz)
        nx, ny, nz = nx / ln, ny / ln, nz / ln
        out = np.stack([nx * 0.5 + 0.5, ny * 0.5 + 0.5, nz * 0.5 + 0.5], axis=-1)
        return np.clip(out, 0, 1)

    def save(self):
        albedo = Image.fromarray(np.clip(self.rgb * 255, 0, 255).astype(np.uint8), "RGB")
        albedo.save(OUT / f"{self.name}-albedo.jpg", quality=92, subsampling=0)
        nrm = self.compute_normal()
        Image.fromarray(np.clip(nrm * 255, 0, 255).astype(np.uint8), "RGB").save(OUT / f"{self.name}-normal.jpg", quality=93, subsampling=0)
        orm = np.stack([self.ao, self.rough, self.metal], axis=-1)
        Image.fromarray(np.clip(orm * 255, 0, 255).astype(np.uint8), "RGB").save(OUT / f"{self.name}-orm.jpg", quality=92, subsampling=0)
        print(f"baked {self.name}: {SIZE}x{SIZE} albedo/normal/orm -> public/assets/pbr/")


def grid(h: int, w: int):
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    return xx, yy


def draw_text_rgb(w: int, h: int, lines: list[tuple[str, int, str, tuple, int, int]], bg=(0.12, 0.13, 0.15)) -> np.ndarray:
    img = Image.new("RGB", (w, h), tuple(int(c * 255) for c in bg))
    d = ImageDraw.Draw(img)
    for text, px, font_path, color, cx, cy in lines:
        try:
            font = ImageFont.truetype(font_path, px) if font_path else cjk_font(px)
        except Exception:
            font = cjk_font(px)
        d.text((cx, cy), text, fill=color, font=font, anchor="mm")
    return np.asarray(img, dtype=np.float32) / 255.0


# ===========================================================================
# 1) INTERIOR TRIM ATLAS
# ===========================================================================
def build_interior():
    L = LAYOUT["interior"]
    a = AtlasBuilder("interior-trim")

    # --- Vinyl (Nano Banana pebble grain), tiled seamlessly ---
    vinyl = load_rgb(SRC / "vinyl.jpg", 1024)
    vinyl = seamless_mirror_blend(vinyl, 56)
    # Lift slightly so interior dash never crushes to black under ACES.
    vinyl = np.clip(vinyl * 1.18 + 0.015, 0, 1)
    vh = rng_noise(101, (1024, 1024), 1.2)
    gray = vinyl.mean(axis=-1)
    hmap = np.clip((gray - gray.min()) / (np.ptp(gray) + 1e-5) * 0.65 + vh * 0.25, 0, 1)
    a.paste(L, "vinyl", vinyl, hmap, rough=0.78 + vh * 0.14, metal=0.02, ao=0.92 + vh * 0.08, tileable=True)

    # --- Brushed metal ---
    w = h = 512
    xx, yy = grid(h, w)
    streak = rng_noise(111, (h, 16)).repeat(1, axis=1)[:, :w] if False else None
    # Build long horizontal streaks by stretching low-res x noise
    xs = rng_noise(111, (h, 14), 0.6)
    streak = np.asarray(Image.fromarray((xs * 255).astype(np.uint8)).resize((w, h), Image.Resampling.BICUBIC), dtype=np.float32) / 255.0
    fine = rng_noise(112, (h, w), 0.6)
    base = 0.54 + (streak - 0.5) * 0.11 + (fine - 0.5) * 0.05
    rgb = np.stack([base * 0.98, base * 1.0, base * 1.03], axis=-1)
    a.paste(L, "brushedMetal", rgb, np.clip(streak * 0.35 + fine * 0.4 + 0.3, 0, 1),
            rough=0.30 + streak * 0.12, metal=0.88, ao=0.96)

    # --- Soft-touch dark plastic ---
    fine = rng_noise(121, (h, w), 1.0)
    base = 0.135 + (fine - 0.5) * 0.05
    rgb = np.stack([base * 0.96, base * 0.98, base * 1.04], axis=-1)
    a.paste(L, "softPlastic", rgb, np.clip(fine, 0, 1), rough=0.62 + fine * 0.12, metal=0.02)

    # --- Labeled rocker switch face bank (3 cols x 2 rows) ---
    sw = Image.new("RGB", (512, 512), (18, 20, 24))
    d = ImageDraw.Draw(sw)
    labels = [("大燈", "LIGHTS"), ("雨刷", "WIPER"), ("警示", "HAZARD"),
              ("空調", "A/C"), ("除霧", "DEFOG"), ("PTO", "POWER")]
    cw, ch = 512 // 3, 256
    for i, (zh, en) in enumerate(labels):
        cx = (i % 3) * cw
        cy = (i // 3) * ch
        # recessed bezel
        d.rectangle([cx + 5, cy + 5, cx + cw - 5, cy + ch - 5], fill=(20, 23, 27), outline=(70, 76, 84), width=3)
        # rocker key face
        d.rounded_rectangle([cx + 16, cy + 16, cx + cw - 16, cy + ch - 16], radius=9, fill=(34, 38, 44), outline=(96, 104, 114), width=3)
        # top ridge highlight & amber indicator bar
        d.line([(cx + 24, cy + 28), (cx + cw - 24, cy + 28)], fill=(112, 120, 130), width=4)
        ind = (247, 158, 32) if i in (0, 2) else (58, 176, 240)
        d.rounded_rectangle([cx + 28, cy + 44, cx + cw - 28, cy + 72], radius=5, fill=ind, outline=(18, 22, 26), width=2)
        d.rounded_rectangle([cx + 30, cy + 46, cx + cw - 30, cy + 52], radius=3, fill=(255, 236, 190))
        # crisp Traditional Chinese label
        try:
            fz = ImageFont.truetype(CJK_FONT_PATH, 44)
            fe = ImageFont.truetype(FONT_PATH, 17)
        except Exception:
            fz = fe = ImageFont.load_default()
        d.text((cx + cw // 2, cy + 128), zh, fill=(242, 246, 250), font=fz, anchor="mm")
        d.text((cx + cw // 2, cy + 182), en, fill=(166, 188, 204), font=fe, anchor="mm")
        # small screw rivets
        for rx, ry in [(cx + 24, cy + ch - 24), (cx + cw - 24, cy + ch - 24)]:
            d.ellipse([rx - 4, ry - 4, rx + 4, ry + 4], fill=(96, 104, 112))
    sw_rgb = np.asarray(sw, dtype=np.float32) / 255.0
    sw_l = sw_rgb.mean(axis=-1)
    # ensure tileable cell so rocker edges don't bleed into next region
    a.paste(L, "switchPanel", sw_rgb, sw_l * 0.5 + 0.25, rough=0.48, metal=0.14, tileable=True)

    # --- Stitched perforated leather steering wheel rim ---
    xx, yy = grid(512, 512)
    leather_n = rng_noise(131, (512, 512), 1.1)
    base = 0.085 + (leather_n - 0.5) * 0.045
    rgb = np.stack([base * 1.03, base * 0.98, base * 0.95], axis=-1)
    # perforation dots grid
    px = ((xx % 22) - 11) ** 2 + ((yy % 22) - 11) ** 2
    perf = (px < 9).astype(np.float32)
    rgb = rgb * (1 - perf[..., None] * 0.42)
    hmap = leather_n * 0.25 + 0.35 - perf * 0.3
    # twin stitching seam line across horizontal center band
    seam_y = np.abs(yy - 256)
    stitch = ((xx % 34) < 17) & (seam_y < 6)
    rgb[stitch] = [0.62, 0.52, 0.36]
    hmap[stitch] += 0.35
    # crease groove beside seam
    groove = seam_y < 11
    rgb[groove] *= 0.78
    hmap[groove] -= 0.15
    a.paste(L, "leatherWheel", rgb, np.clip(hmap, 0, 1), rough=0.56 + perf * 0.18, metal=0.02, tileable=True)

    # --- Horn pad with embossed geometric emblem ---
    leather_n = rng_noise(141, (512, 512), 1.3)
    base = 0.075 + (leather_n - 0.5) * 0.04
    rgb = np.stack([base * 1.2, base * 1.16, base * 1.12], axis=-1)
    hmap = 0.35 + leather_n * 0.2
    img = Image.fromarray(np.clip(rgb * 255, 0, 255).astype(np.uint8), "RGB")
    d = ImageDraw.Draw(img)
    # concentric padded rim + hexagonal fictional emblem
    d.ellipse([96, 96, 416, 416], outline=(120, 126, 133), width=8)
    d.ellipse([118, 118, 394, 394], fill=(28, 30, 34), outline=(66, 70, 76), width=5)
    hexpts = [(256 + 92 * math.cos(math.radians(a + 30)), 256 + 92 * math.sin(math.radians(a + 30))) for a in range(0, 360, 60)]
    d.polygon(hexpts, fill=(152, 158, 166), outline=(226, 230, 236))
    d.line([(182, 256), (330, 256)], fill=(60, 64, 70), width=16)
    d.line([(256, 182), (256, 330)], fill=(60, 64, 70), width=16)
    rgb = np.asarray(img, dtype=np.float32) / 255.0
    hmap = rgb.mean(axis=-1) * 0.7 + leather_n * 0.15
    a.paste(L, "hornPad", rgb, hmap, rough=0.62, metal=0.06, tileable=True)

    # --- Vent louver texture ---
    rgb = np.zeros((512, 512, 3), dtype=np.float32)
    rgb[:] = [0.035, 0.04, 0.047]
    xx, yy = grid(512, 512)
    slat = np.zeros((512, 512), dtype=np.float32)
    for i in range(9):
        yc = 36 + i * 55
        band = np.exp(-((yy - yc) / 13.0) ** 2)
        hi = np.exp(-((yy - (yc - 9)) / 4.0) ** 2)
        rgb += band[..., None] * np.array([0.11, 0.115, 0.125], dtype=np.float32)
        rgb += hi[..., None] * np.array([0.17, 0.175, 0.185], dtype=np.float32)
        slat += band * 0.8
    # chrome adjuster tab in center
    tab = (np.abs(xx - 256) < 18) & (yy > 150) & (yy < 360)
    rgb[tab] = [0.62, 0.65, 0.68]
    slat[tab] = 0.9
    a.paste(L, "ventGrille", rgb, np.clip(slat, 0, 1), rough=0.42, metal=0.3, ao=0.62 + slat * 0.35, tileable=True)

    # --- Headliner woven fabric ---
    xx, yy = grid(512, 512)
    weave = 0.5 + 0.25 * np.sin(xx * 1.4) * np.sin(yy * 1.4) + (rng_noise(151, (512, 512), 0.7) - 0.5) * 0.4
    base = 0.56 + (weave - 0.5) * 0.12
    rgb = np.stack([base * 1.0, base * 0.985, base * 0.94], axis=-1)
    a.paste(L, "headliner", rgb, weave, rough=0.92, metal=0.0, tileable=True)

    # --- Seat fabric ---
    xx, yy = grid(512, 512)
    twill = 0.5 + 0.28 * np.sin((xx + yy * 1.4) * 0.55) + (rng_noise(161, (512, 512), 0.8) - 0.5) * 0.3
    base = 0.17 + (twill - 0.5) * 0.10
    rgb = np.stack([base * 0.94, base * 0.96, base * 1.03], axis=-1)
    stitch = (yy > 250) & (yy < 260) & ((xx % 26) < 13)
    rgb[stitch] = [0.52, 0.16, 0.14]
    a.paste(L, "seatFabric", rgb, twill, rough=0.88, metal=0.0, tileable=True)

    # --- Backlit gauge glass ---
    xx, yy = grid(512, 512)
    r = np.hypot(xx - 256, yy - 256) / 256
    base = np.clip(0.05 + 0.09 * np.exp(-(r * 1.6) ** 2), 0, 1)
    rgb = np.stack([base * 0.6, base * 0.9, base * 1.35], axis=-1)
    # faint radial tick marks & arcs for backing glass
    ang = np.arctan2(yy - 256, xx - 256)
    for rad in (150, 196):
        arc = np.abs(np.hypot(xx - 256, yy - 256) - rad) < 1.4
        rgb[arc] = [0.36, 0.5, 0.62]
    ticks = (np.abs(((ang * 180 / math.pi) % 30) - 15) < 0.5) & (np.abs(r - 0.72) < 0.07)
    rgb[ticks] = [0.46, 0.6, 0.72]
    a.paste(L, "gaugeGlass", rgb, 0.5 + r * 0.2, rough=0.12, metal=0.08, tileable=True)

    # --- Chrome ---
    streak = rng_noise(171, (512, 512), 0.5)
    base = 0.78 + (streak - 0.5) * 0.11
    rgb = np.stack([base * 0.97, base * 0.99, base * 1.02], axis=-1)
    a.paste(L, "chrome", rgb, streak * 0.4 + 0.3, rough=0.16 + streak * 0.08, metal=0.96, tileable=True)

    # --- Dash trim wood/titanium ---
    grain = np.asarray(Image.fromarray((rng_noise(181, (512, 28), 0.6) * 255).astype(np.uint8)).resize((512, 512), Image.Resampling.BICUBIC), dtype=np.float32) / 255.0
    base = grain
    rgb = np.stack([0.18 + base * 0.17, 0.14 + base * 0.115, 0.10 + base * 0.065], axis=-1)
    a.paste(L, "dashTrim", rgb, base, rough=0.42 + base * 0.12, metal=0.36, tileable=True)

    # --- Backlit amber indicator strip ---
    xx, yy = grid(512, 512)
    grid_l = (((xx % 64) < 4) | ((yy % 64) < 4)).astype(np.float32)
    base = 0.82 - grid_l * 0.2
    rgb = np.stack([base, base * 0.56, base * 0.14], axis=-1)
    rgb[grid_l > 0.5] = [0.35, 0.22, 0.07]
    a.paste(L, "amberGlow", rgb, 0.5 + grid_l * 0.3, rough=0.32, metal=0.06, tileable=True)

    a.save()


# ===========================================================================
# 2) TRAILER ATLAS
# ===========================================================================
def build_trailer():
    L = LAYOUT["trailer"]
    a = AtlasBuilder("trailer-atlas")

    # --- Reefer sidewall from Nano Banana source, weathered & seamlessly tileable ---
    src = load_rgb(SRC / "reefer-sidewall.jpg", 1024)
    src = seamless_mirror_blend(src, 24)
    h, w = 1024, 1024
    xx, yy = grid(h, w)
    n1 = rng_noise(201, (h, w), 2.0)
    n2 = rng_noise(202, (h, 64), 0.8)
    streaks = np.asarray(Image.fromarray((n2 * 255).astype(np.uint8)).resize((w, h), Image.Resampling.BICUBIC), dtype=np.float32) / 255.0
    # Slightly age the near-white source to weathered cold-chain ivory/grey and add road grime at bottom.
    rgb = src * np.array([0.93, 0.935, 0.925], dtype=np.float32)
    grime = np.clip((yy / h - 0.66) / 0.34, 0, 1) ** 1.6
    rgb = rgb * (1.0 - grime[..., None] * 0.28)
    rgb = rgb * (1.0 - 0.10 * (streaks[..., None] - 0.45) * np.clip(1 - yy / h, 0, 1)[..., None])
    rgb += (n1[..., None] - 0.5) * 0.025
    # Vertical dirty rain/diesel streaks
    vstreak = np.clip(streaks - 0.64, 0, 1) * 2.4 * (0.35 + 0.65 * np.clip(1 - yy / h, 0, 1))
    rgb -= vstreak[..., None] * np.array([0.24, 0.23, 0.20], dtype=np.float32)
    rgb = np.clip(rgb, 0, 1)
    lum = src.mean(axis=-1)
    hmap = np.clip((lum - 0.2) / 0.8 * 0.72 + n1 * 0.12, 0, 1)
    rough = 0.46 + grime * 0.28 + streaks * 0.08
    ao = np.clip(1.0 - grime * 0.14, 0, 1)
    a.paste(L, "reeferSide", rgb, hmap, rough=rough, metal=0.16, ao=ao, tileable=True)

    # --- Rear barn doors from Nano Banana source ---
    doors = load_rgb(SRC / "rear-doors.jpg", 1024)
    xx, yy = grid(1024, 1024)
    grime = np.clip((yy / 1024 - 0.72) / 0.28, 0, 1) ** 1.7
    dn = rng_noise(211, (1024, 1024), 1.4)
    rgb = doors * np.array([0.95, 0.95, 0.94], dtype=np.float32)
    rgb = rgb * (1 - grime[..., None] * 0.25) + (dn[..., None] - 0.5) * 0.03
    rgb = np.clip(rgb, 0, 1)
    lum = doors.mean(axis=-1)
    hmap = np.clip((lum - lum.min()) / (np.ptp(lum) + 1e-5) * 0.78 + dn * 0.10, 0, 1)
    ao = np.clip(0.84 + lum * 0.22 - grime * 0.12, 0, 1)
    a.paste(L, "rearDoors", rgb, hmap, rough=0.46 + grime * 0.22, metal=0.22, ao=ao)

    # --- Container corrugated steel (neutral for vertex-color tinting) ---
    h, w = 1024, 1024
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    # vertical corrugation ribs + intermediate corrugations
    rib = 0.5 + 0.5 * np.sin(xx * (2 * math.pi / 36.0))
    fine_rib = 0.5 + 0.5 * np.sin(xx * (2 * math.pi / 12.0))
    corr = rib * 0.78 + fine_rib * 0.22
    n1 = rng_noise(221, (h, w), 1.6)
    n2 = rng_noise(222, (h, 80), 0.8)
    rain = np.asarray(Image.fromarray((n2 * 255).astype(np.uint8)).resize((w, h), Image.Resampling.BICUBIC), dtype=np.float32) / 255.0
    base = 0.74 + (corr - 0.5) * 0.12 + (n1 - 0.5) * 0.045
    rgb = np.stack([base * 0.99, base * 0.99, base * 0.97], axis=-1)
    # seams / panel joins & rivets
    seam = (np.abs((xx % 256) - 128) < 2.0)
    rgb[seam] *= 0.62
    rivet = np.zeros((h, w), dtype=bool)
    for ry in range(40, h, 74):
        for rx in range(128, w, 256):
            rivet |= ((xx - rx) ** 2 + (yy - ry) ** 2) < 10
    rgb[rivet] = [0.35, 0.35, 0.34]
    # rust streaks from top & bottom grime
    rust_mask = np.clip((rain - 0.58) * 2.6, 0, 1) * np.clip(1 - yy / h * 0.55, 0, 1)
    rgb = rgb * (1 - rust_mask[..., None] * 0.55) + rust_mask[..., None] * np.array([0.40, 0.22, 0.12], dtype=np.float32) * 0.55
    grime = np.clip((yy / h - 0.78) / 0.22, 0, 1) ** 1.5
    rgb = rgb * (1 - grime[..., None] * 0.30)
    rgb = np.clip(rgb, 0, 1)
    hmap = np.clip(corr * 0.68 + n1 * 0.1 + rivet * 0.12, 0, 1)
    a.paste(L, "containerSide", rgb, hmap, rough=0.52 + grime * 0.22 + rust_mask * 0.18, metal=0.32 * (1 - rust_mask * 0.6), ao=np.clip(0.9 + corr * 0.12, 0, 1), tileable=True)

    # --- Flatbed timber deck ---
    h = w = 512
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    plank_phase = (yy / 64.0)
    plank_idx = np.floor(plank_phase)
    grain = np.asarray(Image.fromarray((rng_noise(231, (512, 16), 0.5) * 255).astype(np.uint8)).resize((512, 512), Image.Resampling.BICUBIC), dtype=np.float32) / 255.0
    grain2 = rng_noise(232, (512, 512), 1.0)
    groove = np.abs((yy % 64) - 2) < 2.0
    groove2 = np.abs((yy % 64) - 62) < 1.5
    nail = ((xx % 170) > 76) & ((xx % 170) < 86) & (((yy % 64) < 10) | ((yy % 64) > 54))
    tone = 0.40 + (plank_idx % 3) * 0.025 + (grain - 0.5) * 0.16 + (grain2 - 0.5) * 0.05
    rgb = np.stack([tone * 0.62, tone * 0.47, tone * 0.31], axis=-1)
    rgb[groove | groove2] *= 0.36
    rgb[nail] = [0.22, 0.23, 0.25]
    hmap = np.clip(0.55 + (plank_idx % 2) * 0.1 + (grain - 0.5) * 0.18 - (groove | groove2) * 0.35, 0, 1)
    a.paste(L, "flatbedDeck", np.clip(rgb, 0, 1), hmap, rough=0.86, metal=0.02, tileable=True)

    # --- ISO tank stainless shell ---
    xs = rng_noise(241, (512, 512), 0.6)
    streak = np.asarray(Image.fromarray((rng_noise(242, (32, 512), 0.8) * 255).astype(np.uint8)).resize((512, 512), Image.Resampling.BICUBIC), dtype=np.float32) / 255.0
    yy, xx = np.mgrid[0:512, 0:512].astype(np.float32)
    base = 0.68 + (streak - 0.5) * 0.14 + (xs - 0.5) * 0.04
    rgb = np.stack([base * 0.98, base * 1.0, base * 1.03], axis=-1)
    # weld ring seams
    for wy in (128, 384):
        band = np.abs(yy - wy) < 2.5
        rgb[band] *= 0.72
    # hazmat diamond emblem centered
    cx, cy, sz = 256, 256, 70
    diamond = (np.abs(xx - cx) + np.abs(yy - cy)) < sz
    border = diamond & ~((np.abs(xx - cx) + np.abs(yy - cy)) < sz - 12)
    rgb[diamond] = [0.93, 0.34, 0.08]
    rgb[border] = [0.12, 0.10, 0.09]
    # grime lower band
    grime = np.clip((yy / 512 - 0.78) / 0.22, 0, 1) ** 1.5
    rgb = rgb * (1 - grime[..., None] * 0.22)
    # frost / streak highlights
    rgb = np.clip(rgb, 0, 1)
    hmap = np.clip(0.5 + (streak - 0.5) * 0.3 + diamond * 0.08, 0, 1)
    a.paste(L, "tankSteel", rgb, hmap, rough=0.24 + grime * 0.25, metal=0.86 - grime * 0.15, tileable=True)

    # --- Dark steel hardware / gasket ---
    h = w = 512
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    n = rng_noise(251, (h, w), 1.1)
    base = 0.17 + (n - 0.5) * 0.07
    rgb = np.stack([base * 1.02, base * 1.04, base * 1.08], axis=-1)
    rivet = (((xx % 128) - 64) ** 2 + ((yy % 128) - 64) ** 2) < 34
    rgb[rivet] = [0.46, 0.48, 0.51]
    seal = (np.abs(xx - 256) < 18)
    rgb[seal] = [0.045, 0.048, 0.052]
    hmap = np.clip(0.45 + n * 0.2 + rivet * 0.35 - seal * 0.2, 0, 1)
    a.paste(L, "hardwareDark", rgb, hmap, rough=0.58, metal=0.52, tileable=True)

    # --- Red/white safety tape + rubber bumper strip ---
    h = w = 512
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    stripe = ((xx + yy) % 96) < 48
    rgb = np.where(stripe[..., None], np.array([0.82, 0.13, 0.10], dtype=np.float32), np.array([0.90, 0.90, 0.86], dtype=np.float32))
    n = rng_noise(261, (h, w), 1.0)
    rgb = rgb * (0.88 + n[..., None] * 0.16)
    # rubber top/bottom bands
    rub = (yy < 56) | (yy > 456)
    rgb[rub] = [0.055, 0.058, 0.062]
    hmap = np.clip(stripe.astype(np.float32) * 0.55 + n * 0.15 + rub * 0.3, 0, 1)
    a.paste(L, "safetyTape", rgb, hmap, rough=0.44, metal=0.2, tileable=True)

    a.save()


# ===========================================================================
# 3) VEHICLE ATLAS
# ===========================================================================
def build_vehicle():
    L = LAYOUT["vehicle"]
    a = AtlasBuilder("vehicle-atlas")

    # --- Neutral automotive paint (tinted by per-instance color / vertex color) ---
    h = w = 1024
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    flake = rng_noise(301, (h, w), 0.6)
    orange = np.asarray(Image.fromarray((rng_noise(302, (128, 128), 1.5) * 255).astype(np.uint8)).resize((w, h), Image.Resampling.BICUBIC), dtype=np.float32) / 255.0
    base = 0.845 + (flake - 0.5) * 0.035 + (orange - 0.5) * 0.025
    rgb = np.stack([base, base * 1.003, base * 1.012], axis=-1)
    hmap = np.clip(0.48 + (orange - 0.5) * 0.16 + (flake - 0.5) * 0.05, 0, 1)
    a.paste(L, "paint", np.clip(rgb, 0, 1), hmap, rough=0.25 + flake * 0.06, metal=0.28, ao=1.0, tileable=True)

    # --- Tinted automotive glass ---
    h = w = 512
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    grad = 0.06 + 0.10 * (yy / h) + 0.03 * (xx / w)
    rgb = np.stack([grad * 0.55, grad * 0.84, grad * 1.20], axis=-1)
    sheen = np.exp(-((xx - yy * 0.7 - 120) / 46.0) ** 2) * 0.12
    rgb += sheen[..., None] * np.array([0.8, 0.9, 1.0], dtype=np.float32)
    a.paste(L, "glass", np.clip(rgb, 0, 1), 0.5 + sheen * 0.4, rough=0.06, metal=0.12, tileable=True)

    # --- Tire tread + sidewall pattern ---
    h = w = 512
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    lug_phase = (xx % 64) / 64.0
    lugs = ((yy % 48) < 26) & (((lug_phase + (yy // 48 % 2) * 0.5) % 1.0) < 0.62)
    chevron = np.abs(((yy + (xx % 64) * 0.5) % 48) - 24) < 10
    tread = (lugs | chevron).astype(np.float32)
    n = rng_noise(311, (h, w), 0.9)
    base = 0.075 + tread * 0.075 + (n - 0.5) * 0.025
    rgb = np.stack([base, base * 1.01, base * 1.03], axis=-1)
    # sidewall ring bands near edges
    band = (np.abs(yy - 46) < 6) | (np.abs(yy - 466) < 6)
    rgb[band] = [0.045, 0.046, 0.05]
    hmap = np.clip(0.3 + tread * 0.45 + n * 0.1, 0, 1)
    a.paste(L, "tireTread", rgb, hmap, rough=0.93, metal=0.0, ao=0.7 + tread * 0.3, tileable=True)

    # --- Chrome / alloy wheel & grille ---
    h = w = 512
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    cx, cy = 256, 256
    rr = np.hypot(xx - cx, yy - cy)
    ang = np.arctan2(yy - cy, xx - cx)
    spokes = (np.cos(ang * 10) > 0.20).astype(np.float32)
    hub = (rr < 52).astype(np.float32)
    rim_ring = ((rr > 218) & (rr < 248)).astype(np.float32)
    metal_mask = np.clip(spokes * (rr > 58) * (rr < 222) + hub + rim_ring, 0, 1)
    n = rng_noise(321, (h, w), 0.7)
    base = 0.12 + metal_mask * (0.66 + (n - 0.5) * 0.08)
    rgb = np.stack([base * 0.98, base * 1.0, base * 1.04], axis=-1)
    hmap = np.clip(0.28 + metal_mask * 0.55 + n * 0.06, 0, 1)
    a.paste(L, "chromeAlloy", rgb, hmap, rough=0.20 + (1 - metal_mask) * 0.35, metal=0.10 + metal_mask * 0.85, ao=0.65 + metal_mask * 0.35, tileable=True)

    # --- Headlamp fluted lens ---
    h = w = 512
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    flute = 0.5 + 0.5 * np.sin(xx * 0.25)
    ribs = 0.5 + 0.5 * np.sin(yy * 0.18)
    base = 0.78 + flute * 0.11 + ribs * 0.05
    rgb = np.stack([base * 1.02, base * 1.0, base * 0.88], axis=-1)
    edge = ((xx < 26) | (xx > 486) | (yy < 26) | (yy > 486)).astype(np.float32)
    rgb = rgb * (1 - edge[..., None] * 0.55) + edge[..., None] * np.array([0.28, 0.30, 0.32], dtype=np.float32) * 0.55
    hmap = np.clip(0.45 + flute * 0.25 + ribs * 0.2, 0, 1)
    a.paste(L, "lampWhite", rgb, hmap, rough=0.12, metal=0.25, tileable=True)

    # --- Tail lamp red fluted lens ---
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    flute = 0.5 + 0.5 * np.sin(xx * 0.3)
    base = 0.55 + flute * 0.25
    rgb = np.stack([base * 1.05, base * 0.13, base * 0.10], axis=-1)
    edge = ((xx < 24) | (xx > 488) | (yy < 24) | (yy > 488)).astype(np.float32)
    rgb = rgb * (1 - edge[..., None] * 0.6) + edge[..., None] * np.array([0.16, 0.14, 0.14], dtype=np.float32) * 0.6
    a.paste(L, "lampRed", np.clip(rgb, 0, 1), np.clip(0.45 + flute * 0.25, 0, 1), rough=0.16, metal=0.20, tileable=True)

    # --- Dark plastic bumper/underbody ---
    h, w = 512, 1024
    n = rng_noise(331, (h, w), 1.1)
    base = 0.105 + (n - 0.5) * 0.045
    rgb = np.stack([base * 0.98, base, base * 1.05], axis=-1)
    scuff = np.clip((rng_noise(332, (h, w), 4.0) - 0.55) * 1.6, 0, 1)
    rgb += scuff[..., None] * 0.045
    a.paste(L, "darkPlastic", rgb, np.clip(0.45 + n * 0.25 + scuff * 0.1, 0, 1), rough=0.70 + scuff * 0.15, metal=0.04, tileable=True)

    # --- Blue-truck corrugated cargo bed ---
    h = w = 512
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    rib = 0.5 + 0.5 * np.sin(xx * (2 * math.pi / 42.0))
    n = rng_noise(341, (h, w), 1.0)
    base = 0.56 + (rib - 0.5) * 0.18 + (n - 0.5) * 0.08
    rgb = np.stack([base * 0.96, base * 0.98, base * 1.02], axis=-1)
    seam = np.abs((yy % 128) - 64) < 2
    rgb[seam] *= 0.66
    a.paste(L, "corrugatedBed", np.clip(rgb, 0, 1), np.clip(rib * 0.7 + n * 0.1, 0, 1), rough=0.50, metal=0.42, ao=0.82 + rib * 0.18, tileable=True)

    # --- Scooter satin fairing plastic (neutral for vertex/instance tint) ---
    h = w = 512
    n = rng_noise(351, (h, w), 1.1)
    base = 0.74 + (n - 0.5) * 0.04
    rgb = np.stack([base, base * 1.005, base * 1.01], axis=-1)
    panel_line = (np.abs((yy % 170) - 85) < 2)
    rgb[panel_line] *= 0.72
    a.paste(L, "scooterPlastic", rgb, np.clip(0.48 + n * 0.16, 0, 1), rough=0.36 + n * 0.06, metal=0.10, tileable=True)

    # --- Seat leather ---
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    n = rng_noise(361, (h, w), 1.2)
    base = 0.10 + (n - 0.5) * 0.045
    rgb = np.stack([base * 1.05, base * 0.98, base * 0.92], axis=-1)
    seam = (np.abs(yy - 256) < 4) & ((xx % 32) < 16)
    rgb[seam] = [0.45, 0.40, 0.32]
    a.paste(L, "seatLeather", np.clip(rgb, 0, 1), np.clip(0.48 + n * 0.2 + seam * 0.3, 0, 1), rough=0.62, metal=0.02, tileable=True)

    a.save()


if __name__ == "__main__":
    build_interior()
    build_trailer()
    build_vehicle()
    print("Phase 8 PBR atlas pipeline complete.")
