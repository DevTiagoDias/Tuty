"""Build cohesive 16-bit SNES pixel-art assets for Fase 5 (Berk at Dawn).

Uses ONLY Python stdlib + Pillow (no numpy).

Outputs in public/sprites/:
  - bg_berk_dawn.png         (raw backup copy of berk_dawn_16bit_raw)
  - bg_berk_village.png      (1920x810 RGBA = 640x270 art x3 NEAREST, seamless wrap, NO mirroring)
  - bg_berk_fg.png           (1920x810 RGBA = 640x270 art x3 NEAREST, seamless wrap, NO mirroring)
  - player_camera_sheet.png  (1024x128 RGBA = 8x 64x64 art x2 NEAREST: idle, run1..4, jump, fall, shoot)
  - dragon_nadder_sheet.png  (640x128 RGBA  = 4x 80x64 art x2 NEAREST, bottom-aligned)
  - dragon_fury_sheet.png    (768x128 RGBA  = 4x 96x64 art x2 NEAREST, center-aligned, obsidian + saddle)
  - berk_weapons_sheet.png   (512x128 RGBA  = 4x 64x64 art x2 NEAREST, 2D flat ortho, bottom-aligned)
  - berk_props_sheet.png     (512x128 RGBA  = 4x 64x64 art x2 NEAREST: camera, rune, lantern, highland_tuft)
  - berk_cliff_tiles.png     (256x64 RGBA   = 4x 32x32 art x2 NEAREST: topL, topM, topR, deepFill)
  - berk_bridge_tiles.png    (256x64 RGBA   = 4x 32x32 art x2 NEAREST: left, mid, right, hangingMoss)

Composite visual review saved to scratch/berk_v2_review.png.
"""

from __future__ import annotations

import colorsys
import math
import shutil
from collections import deque
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
SPRITES = ROOT / "public" / "sprites"

ART = Path(
    "/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/"
    "8e5f9fcf-9693-40d4-b3f0-c0deda4169f2"
)
RAW_BG = ART / "berk_dawn_16bit_raw_1798479400110.jpg"
RAW_NADDER = ART / "dragon_nadder_16bit_raw_1798479412092.jpg"
RAW_FURY = ART / "dragon_fury_raw_1798477909578.jpg"
RAW_PLAYER_RUN = ART / "player_cam_run_raw_1798479400407.jpg"
RAW_PLAYER_ACT = ART / "player_cam_actions_raw_1798479404017.jpg"
RAW_WEAPONS = ART / "berk_weapons_2d_raw_1798479449167.jpg"
RAW_TERRAIN = ART / "berk_terrain_raw_1798477897127.jpg"

REVIEW_OUT = ART / "scratch" / "berk_v2_review.png"

NEIGHBORS_4 = ((0, -1), (-1, 0), (1, 0), (0, 1))
NEIGHBORS_8 = (
    (-1, -1), (0, -1), (1, -1),
    (-1, 0),           (1, 0),
    (-1, 1),  (0, 1),  (1, 1),
)

BAYER_4 = (
    (0 / 16, 8 / 16, 2 / 16, 10 / 16),
    (12 / 16, 4 / 16, 14 / 16, 6 / 16),
    (3 / 16, 11 / 16, 1 / 16, 9 / 16),
    (15 / 16, 7 / 16, 13 / 16, 5 / 16),
)

OUTLINE = (24, 20, 37, 255)  # #181425 matching partner_goal/player_sheet vibe


def hash2(a: int, b: int, c: int = 0) -> float:
    h = ((a * 374761393) + (b * 668265263) + (c * 1274126177)) & 0xFFFFFFFF
    h = ((h ^ (h >> 13)) * 1274126177) & 0xFFFFFFFF
    return ((h ^ (h >> 16)) & 0xFFFFFFFF) / 4294967295.0


def rgb_dist(a: tuple[int, int, int], b: tuple[float, float, float]) -> float:
    return math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2)


def median_val(vals: list[int]) -> float:
    s = sorted(vals)
    return float(s[len(s) // 2])


def quantize_rgb_strip(colors_list: list[tuple[int, int, int]], max_colors: int) -> list[tuple[int, int, int]]:
    """Quantize a flat list of opaque RGB tuples with FASTOCTREE and zero dither."""
    if not colors_list:
        return []
    n = len(colors_list)
    strip = Image.new("RGB", (n, 1))
    strip.putdata(colors_list)
    q = strip.quantize(colors=max_colors, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)
    return list(q.convert("RGB").getdata())


def quantize_to_palette(img_rgb: Image.Image, palette_colors: list[tuple[int, int, int]]) -> Image.Image:
    """Map an RGB image cleanly to an existing palette (nearest color, no dither)."""
    uniq = list(dict.fromkeys(palette_colors))[:256]
    pal_img = Image.new("P", (1, 1))
    flat: list[int] = []
    for r, g, b in uniq:
        flat.extend((r, g, b))
    while len(flat) < 768:
        flat.extend((0, 0, 0))
    pal_img.putpalette(flat)
    return img_rgb.quantize(palette=pal_img, dither=Image.Dither.NONE).convert("RGB")


def pixelize_rgba(
    img: Image.Image,
    target_w: int,
    target_h: int,
    colors: int = 32,
    upscale: int = 1,
    alpha_thresh: int = 128,
) -> Image.Image:
    """Downsample RGBA using premultiplied-alpha BOX averaging, binary alpha, FASTOCTREE quantize."""
    src = img.convert("RGBA")
    r, g, b, a = src.split()
    rp = ImageChops.multiply(r, a)
    gp = ImageChops.multiply(g, a)
    bp = ImageChops.multiply(b, a)

    dw = max(1, target_w)
    dh = max(1, target_h)
    if src.size != (dw, dh):
        rp = rp.resize((dw, dh), Image.Resampling.BOX)
        gp = gp.resize((dw, dh), Image.Resampling.BOX)
        bp = bp.resize((dw, dh), Image.Resampling.BOX)
        a_s = a.resize((dw, dh), Image.Resampling.BOX)
    else:
        a_s = a

    r_data = list(rp.getdata())
    g_data = list(gp.getdata())
    b_data = list(bp.getdata())
    a_data = list(a_s.getdata())

    opaque_idx: list[int] = []
    opaque_rgb: list[tuple[int, int, int]] = []
    out_rgba: list[tuple[int, int, int, int]] = [(0, 0, 0, 0)] * (dw * dh)

    for i in range(dw * dh):
        av = a_data[i]
        if av < alpha_thresh:
            continue
        scale = 255.0 / max(1, av)
        rr = min(255, int(round(r_data[i] * scale)))
        gg = min(255, int(round(g_data[i] * scale)))
        bb = min(255, int(round(b_data[i] * scale)))
        opaque_idx.append(i)
        opaque_rgb.append((rr, gg, bb))

    if colors > 0 and opaque_rgb:
        q_rgb = quantize_rgb_strip(opaque_rgb, colors)
        for i, rgb in zip(opaque_idx, q_rgb):
            out_rgba[i] = (rgb[0], rgb[1], rgb[2], 255)
    else:
        for i, rgb in zip(opaque_idx, opaque_rgb):
            out_rgba[i] = (rgb[0], rgb[1], rgb[2], 255)

    out = Image.new("RGBA", (dw, dh), (0, 0, 0, 0))
    out.putdata(out_rgba)
    if upscale > 1:
        out = out.resize((dw * upscale, dh * upscale), Image.Resampling.NEAREST)
    return out


def quantize_sheet_shared(frames: list[Image.Image], colors: int = 32) -> list[Image.Image]:
    """Quantize a list of RGBA frames together so they share one cohesive 16-bit palette."""
    all_rgb: list[tuple[int, int, int]] = []
    meta: list[tuple[int, int, list[int]]] = []
    for f in frames:
        rgba = list(f.convert("RGBA").getdata())
        idxs: list[int] = []
        for i, px in enumerate(rgba):
            if px[3] >= 128:
                idxs.append(i)
                all_rgb.append((px[0], px[1], px[2]))
        meta.append((f.width, f.height, idxs))
    if not all_rgb:
        return frames
    q_rgb = quantize_rgb_strip(all_rgb, colors)
    out_frames: list[Image.Image] = []
    cursor = 0
    for w, h, idxs in meta:
        data = [(0, 0, 0, 0)] * (w * h)
        for i in idxs:
            rgb = q_rgb[cursor]
            data[i] = (rgb[0], rgb[1], rgb[2], 255)
            cursor += 1
        im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        im.putdata(data)
        out_frames.append(im)
    return out_frames


def key_out_magenta(src_path: Path) -> Image.Image:
    """Chroma-key solid #FF00FF background BEFORE any resizing, keeping darks/reds clean."""
    im = Image.open(src_path).convert("RGBA")
    w, h = im.size
    raw = list(im.getdata())
    data = [list(px) for px in raw]

    corners = []
    for cx, cy in ((0, 0), (w - 16, 0), (0, h - 16), (w - 16, h - 16)):
        for y in range(cy, cy + 16):
            for x in range(cx, cx + 16):
                corners.append(raw[y * w + x][:3])
    kr = median_val([c[0] for c in corners])
    kg = median_val([c[1] for c in corners])
    kb = median_val([c[2] for c in corners])

    def is_key(idx: int, tol: float) -> bool:
        r, g, b = data[idx][0], data[idx][1], data[idx][2]
        return math.sqrt((r - kr) ** 2 + (g - kg) ** 2 + (b - kb) ** 2) <= tol

    # 1) Border flood-fill
    visited = bytearray(w * h)
    q: deque[tuple[int, int]] = deque()
    for x in range(w):
        for y in (0, h - 1):
            i = y * w + x
            if is_key(i, 95.0):
                visited[i] = 1
                data[i][3] = 0
                q.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            i = y * w + x
            if not visited[i] and is_key(i, 95.0):
                visited[i] = 1
                data[i][3] = 0
                q.append((x, y))
    while q:
        x, y = q.popleft()
        for dx, dy in NEIGHBORS_4:
            nx, ny = x + dx, y + dy
            if 0 <= nx < w and 0 <= ny < h:
                ni = ny * w + nx
                if not visited[ni] and is_key(ni, 95.0):
                    visited[ni] = 1
                    data[ni][3] = 0
                    q.append((nx, ny))

    # 2) Enclosed magenta pockets (rack slats, bowstrings, wheel spokes, dragon legs)
    for i in range(w * h):
        if data[i][3] == 0:
            continue
        r, g, b = data[i][0], data[i][1], data[i][2]
        if is_key(i, 120.0) and (min(r, b) - g) > 36:
            data[i][3] = 0

    def has_clear_neighbor(x: int, y: int) -> bool:
        for dx, dy in NEIGHBORS_4:
            nx, ny = x + dx, y + dy
            if 0 <= nx < w and 0 <= ny < h and data[ny * w + nx][3] == 0:
                return True
        return False

    # 3) 2-pass magenta fringe erosion on edge pixels
    for tol in (158.0, 130.0):
        kills = []
        for y in range(h):
            for x in range(w):
                i = y * w + x
                if data[i][3] == 0:
                    continue
                r, g, b = data[i][0], data[i][1], data[i][2]
                if (min(r, b) - g) > 22 and is_key(i, tol) and has_clear_neighbor(x, y):
                    kills.append(i)
        for i in kills:
            data[i][3] = 0

    # 4) 2-pass edge despill (preserves reds and blacks)
    for _ in range(2):
        for y in range(h):
            for x in range(w):
                i = y * w + x
                if data[i][3] == 0:
                    continue
                r, g, b = data[i][0], data[i][1], data[i][2]
                if not has_clear_neighbor(x, y):
                    continue
                if r > g + 35 and b > g + 35 and r > 120 and b > 120 and abs(r - b) < 70:
                    avg = (r + g + b) // 3
                    data[i][0] = min(r, avg)
                    data[i][2] = min(b, avg)
                elif b > g + 28 and b > r + 15 and max(r, g, b) > 120:
                    data[i][2] = min(b, max(r, g) + 12)

    out = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    out.putdata([tuple(px) for px in data])
    return out


def split_4_segments(rgba_img: Image.Image) -> list[tuple[int, int, int, int]]:
    """Find 4 separated sprite bounding boxes in a horizontal row."""
    w, h = rgba_img.size
    data = rgba_img.getdata()
    col_counts = [0] * w
    for y in range(h):
        row = y * w
        for x in range(w):
            if data[row + x][3] > 0:
                col_counts[x] += 1

    # Raw horizontal spans
    spans: list[tuple[int, int]] = []
    in_seg = False
    start = 0
    for x in range(w):
        if col_counts[x] > 0 and not in_seg:
            start = x
            in_seg = True
        elif col_counts[x] == 0 and in_seg:
            if x - start >= 8:
                spans.append((start, x - 1))
            in_seg = False
    if in_seg and w - start >= 8:
        spans.append((start, w - 1))

    # Merge tiny gaps caused by detached spear tips / hair wisps / camera flash artifacts
    merged: list[tuple[int, int]] = []
    for sp in spans:
        if merged and sp[0] - merged[-1][1] <= 6:
            merged[-1] = (merged[-1][0], sp[1])
        else:
            merged.append(sp)

    # Filter out tiny detached specs and keep the 4 largest horizontal segments
    ranked = []
    for x0, x1 in merged:
        area = sum(col_counts[x] for x in range(x0, x1 + 1))
        if area >= 800:
            ranked.append((area, x0, x1))
    ranked.sort(key=lambda t: t[0], reverse=True)
    top4 = sorted([(x0, x1) for _, x0, x1 in ranked[:4]], key=lambda t: t[0])
    assert len(top4) == 4, f"Expected 4 segments, got {len(top4)}: {merged}"

    boxes: list[tuple[int, int, int, int]] = []
    for x0, x1 in top4:
        min_y, max_y = h, 0
        for y in range(h):
            row = y * w
            for x in range(x0, x1 + 1):
                if data[row + x][3] > 0:
                    if y < min_y:
                        min_y = y
                    if y > max_y:
                        max_y = y
        boxes.append((x0, min_y, x1 + 1, max_y + 1))
    return boxes


def crop_tight(img: Image.Image) -> Image.Image:
    bbox = img.getbbox()
    return img.crop(bbox) if bbox else img


def body_centroid_x(img: Image.Image, y_lo_frac: float = 0.2, y_hi_frac: float = 0.65) -> float:
    """Horizontal center of mass over torso/head band so running frames don't sway wildly."""
    w, h = img.size
    y0 = int(h * y_lo_frac)
    y1 = max(y0 + 1, int(h * y_hi_frac))
    px = img.load()
    sx = 0.0
    cnt = 0
    for y in range(y0, y1):
        for x in range(w):
            if px[x, y][3] >= 128:
                sx += x
                cnt += 1
    if cnt == 0:
        return w / 2.0
    return sx / cnt


# =========================================================================
# 1. Berk Dawn 16-bit Background (640x270 art x3 NEAREST = 1920x810)
# =========================================================================

def build_berk_backgrounds() -> tuple[Image.Image, Image.Image]:
    shutil.copy2(RAW_BG, SPRITES / "bg_berk_dawn.png")

    base_w, base_h = 480, 270
    ext_w = 640  # +160px fjord bay transition so edges wrap smoothly with ZERO mirroring!
    raw_s = Image.open(RAW_BG).convert("RGB").resize((base_w, base_h), Image.Resampling.BOX)
    # Quantize to 56 clean 16-bit colors (zero dither = authentic SNES pixel clusters)
    q_img = raw_s.quantize(colors=56, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE).convert("RGB")
    q_px = q_img.load()
    palette_56 = list(dict.fromkeys(q_img.getdata()))

    # 1) Build sky reference per row from clean open upper sky columns
    sky_max_y = 140
    sky_ref: list[tuple[float, float, float]] = []
    for y in range(base_h):
        xs = list(range(14, 150, 4)) + list(range(270, 350, 4))
        rs, gs, bs = [], [], []
        for x in xs:
            r, g, b = q_px[x, y]
            # Exclude roofs, smoke, torch statues, sea stacks
            if y > 96 and (max(r, g, b) < 145 or g < 110):
                continue
            rs.append(r)
            gs.append(g)
            bs.append(b)
        if rs:
            sky_ref.append((median_val(rs), median_val(gs), median_val(bs)))
        else:
            sky_ref.append(sky_ref[-1] if sky_ref else (100.0, 95.0, 134.0))

    # Flood-fill dawn sky from top row and upper sides
    sky_mask = [[False] * base_w for _ in range(base_h)]
    q: deque[tuple[int, int]] = deque()

    def is_sky(x: int, y: int) -> bool:
        if y > sky_max_y:
            return False
        r, g, b = q_px[x, y]
        ref = sky_ref[y]
        d = rgb_dist((r, g, b), ref)
        if y > 55 and max(r, g, b) < 126:
            return False
        if y > 85 and (r < 142 and b < 130):
            return False
        # Exclude white chimney smoke wisps
        _, s, v = colorsys.rgb_to_hsv(r / 255.0, g / 255.0, b / 255.0)
        if y > 88 and s < 0.14 and v > 0.72:
            return False
        tol = 42.0 if y < 95 else 38.0
        return d <= tol

    for x in range(base_w):
        if is_sky(x, 0):
            sky_mask[0][x] = True
            q.append((x, 0))
    for y in range(118):
        for x in (0, base_w - 1):
            if not sky_mask[y][x] and is_sky(x, y):
                sky_mask[y][x] = True
                q.append((x, y))
    while q:
        x, y = q.popleft()
        for dx, dy in NEIGHBORS_4:
            nx, ny = x + dx, y + dy
            if 0 <= nx < base_w and 0 <= ny < base_h and not sky_mask[ny][nx] and is_sky(nx, ny):
                sky_mask[ny][nx] = True
                q.append((nx, ny))

    # Also find terrain top y for each original column
    orig_top = [base_h] * base_w
    for x in range(base_w):
        for y in range(base_h):
            if not sky_mask[y][x]:
                orig_top[x] = y
                break

    # 2) Build extended 640x270 village RGB canvas (0..479 original, 480..639 seamless coastal bay)
    ext_rgb = Image.new("RGB", (ext_w, base_h), (0, 0, 0))
    ext_sky = [[True] * ext_w for _ in range(base_h)]
    ep = ext_rgb.load()

    for y in range(base_h):
        for x in range(base_w):
            ep[x, y] = q_px[x, y]
            ext_sky[y][x] = sky_mask[y][x]

    # Sample reference water row colors from clean open fjord bay columns (x=175..215, y=138..210)
    water_row_colors: dict[int, list[tuple[int, int, int]]] = {}
    for y in range(136, base_h):
        row_cols = [q_px[x, y] for x in range(172, 208)]
        # Pick cooler blue-violet/warm-reflection pixels (skip dark rock/post silhouettes)
        filtered = [c for c in row_cols if c[0] + c[1] + c[2] > 180]
        if not filtered:
            filtered = water_row_colors.get(y - 1, [(56, 66, 98)])
        water_row_colors[y] = filtered

    # Build a seamless misty Nordic cliff-and-pine valley pass (x=480..639) matching
    # the exact cliff heights and dark pine forest at x=479 (top=66) and x=0 (top=109).
    top_right = orig_top[base_w - 1]  # ~66
    top_left = orig_top[0]            # ~109

    far_rock_hi = (108, 92, 118)
    far_rock_md = (84, 76, 108)
    far_rock_dk = (66, 65, 96)
    mid_slope_hi = (78, 72, 102)
    mid_slope_dk = (44, 58, 79)
    rim_warm = (156, 114, 126)
    pine_dk = (19, 28, 43)
    pine_md = (26, 40, 52)
    pine_lt = (39, 55, 63)
    pine_hi = (52, 72, 68)
    mist_band = (128, 104, 126)

    def paint_pine(x_center: int, base_y: int, height: int, max_half_w: int, tint: int = 0):
        c1 = pine_dk if tint == 0 else (24, 34, 50)
        c2 = pine_md if tint == 0 else (34, 48, 62)
        c3 = pine_lt if tint == 0 else (48, 66, 74)
        for dy in range(height):
            y = base_y - height + dy
            if y < 0 or y >= base_h:
                continue
            tier = (dy % 6)
            prog = dy / max(1, height)
            hw = int(max(0, round(prog * max_half_w * (0.72 + (tier / 6.0) * 0.45))))
            for xx in range(x_center - hw, x_center + hw + 1):
                if base_w - 2 <= xx < ext_w:
                    ext_sky[y][xx] = False
                    if xx == x_center - hw and dy % 2 == 0:
                        ep[xx, y] = c3
                    elif xx > x_center + hw // 2:
                        ep[xx, y] = c1
                    else:
                        ep[xx, y] = c2 if (xx + y) % 3 else c3

    # 2a) Distant atmospheric cliff saddle with organic rock strata (no checkerboard!)
    for x in range(base_w, ext_w):
        t = (x - base_w) / float(ext_w - base_w - 1)  # 0..1
        if t < 0.52:
            u = t / 0.52
            sm = u * u * (3.0 - 2.0 * u)
            jag = int(round((hash2(x // 5, 2, 7) - 0.5) * 6 + math.sin(u * math.pi * 3) * 3))
            ridge = int(round(top_right + (126 - top_right) * sm)) + jag
        else:
            u = (t - 0.52) / 0.48
            sm = u * u * (3.0 - 2.0 * u)
            jag = int(round((hash2(x // 5, 4, 9) - 0.5) * 5 - math.sin(u * math.pi * 2) * 2))
            ridge = int(round(126 + (top_left - 126) * sm)) + jag
        ridge = max(48, min(142, ridge))

        for y in range(ridge, base_h):
            ext_sky[y][x] = False
            dy = y - ridge
            if dy <= 1 and 0.10 < t < 0.90:
                ep[x, y] = rim_warm
            elif y < 148:
                # Smooth dark purple-slate cliff matching x=479 (no blocky checkerboard/rectangles)
                strata = math.sin(y * 0.22 + x * 0.06) + math.cos(y * 0.11 - x * 0.04) * 0.6
                if dy <= 5:
                    ep[x, y] = far_rock_hi if t > 0.32 else far_rock_md
                elif strata > 1.05 and t > 0.25:
                    ep[x, y] = far_rock_md
                elif strata < -0.55:
                    ep[x, y] = far_rock_dk
                else:
                    ep[x, y] = far_rock_dk if t < 0.42 else far_rock_md
            elif y < 172:
                ep[x, y] = mid_slope_dk if (x + y * 2) % 7 != 0 else pine_dk
            else:
                ep[x, y] = pine_dk if (x // 2 + y // 2) % 3 != 0 else pine_md

    # Soft jagged overlap right at x=480..486 and x=632..639 matching real edges
    for x in range(base_w, base_w + 6):
        b_t = (x - base_w) / 6.0
        for y in range(top_right, base_h):
            if not sky_mask[y][base_w - 1] and b_t < hash2(x, y // 2, 51):
                ep[x, y] = q_px[base_w - 1, y]
    for x in range(ext_w - 6, ext_w):
        b_t = (x - (ext_w - 6)) / 6.0
        for y in range(top_left, base_h):
            if not sky_mask[y][0] and b_t > hash2(x, y // 2, 53):
                ep[x, y] = q_px[0, y]

    # 2b) Secondary rolling forested hillside (varied curve, no flat horizontal seam)
    for x in range(base_w, ext_w):
        t = (x - base_w) / float(ext_w - base_w - 1)
        slope_y = int(round(138 + math.sin(t * math.pi) * 26 + math.cos(t * math.pi * 4) * 5 + (152 - 138) * t))
        for y in range(slope_y, base_h):
            ext_sky[y][x] = False
            if y < slope_y + 10:
                ep[x, y] = mid_slope_dk if hash2(x // 2, y // 2, 29) > 0.35 else pine_lt
            elif y < 194:
                gv = hash2(x // 3, y // 2, 31)
                ep[x, y] = pine_lt if gv > 0.80 else (pine_md if gv > 0.40 else pine_dk)
            elif y < 232:
                gv = hash2(x // 3, y // 3, 37)
                ep[x, y] = pine_lt if gv > 0.72 else (pine_md if gv > 0.34 else pine_dk)
            else:
                gv = hash2(x // 3, y // 3, 41)
                ep[x, y] = pine_hi if (y < 240 and gv > 0.82) else (pine_md if gv > 0.58 else pine_dk)

    # 2c) Irregular Nordic pine clusters (varied heights/spacing so it looks hand-painted!)
    far_pines = [
        (486, 178, 30, 8), (499, 186, 22, 6), (514, 194, 34, 9), (531, 198, 25, 7),
        (548, 200, 18, 5), (576, 196, 20, 6), (593, 193, 31, 8), (609, 188, 26, 7),
        (626, 185, 33, 9), (636, 183, 21, 6),
    ]
    for cx, by, ph, pw in far_pines:
        paint_pine(cx, by, ph, pw, tint=1)

    fg_pines = [
        (483, 238, 48, 12), (497, 240, 34, 9), (513, 242, 42, 11), (534, 244, 28, 8),
        (553, 246, 22, 7), (572, 245, 29, 8), (589, 243, 44, 11), (607, 241, 35, 9),
        (624, 240, 50, 12), (636, 238, 32, 9),
    ]
    for cx, by, ph, pw in fg_pines:
        paint_pine(cx, by, ph, pw, tint=0)

    # Soft dark pine crest transition right over x=478..484 and x=634..639 matching real corners
    for x in range(base_w - 2, base_w + 2):
        for y in range(218, base_h):
            if ext_sky[y][x]:
                continue
            if hash2(x, y, 47) > 0.45 and y >= 224:
                ep[x, y] = pine_dk

    # 3) Bottom dark rocky/mossy shoreline band for subtle foreground parallax (y>=244 only, ZERO seams!)
    fg_mask = [[False] * ext_w for _ in range(base_h)]
    for x in range(ext_w):
        wave = int(round(math.sin((x / ext_w) * math.pi * 6) * 3 + hash2(x // 4, 3, 5) * 3))
        top_fg = 244 + wave
        for y in range(top_fg, base_h):
            fg_mask[y][x] = True
            if x >= base_w:
                if y == top_fg:
                    ep[x, y] = pine_lt
                elif y < top_fg + 5:
                    ep[x, y] = pine_md if (x + y) % 2 else pine_dk
                else:
                    ep[x, y] = pine_dk

    # Quantize entire 640x270 canvas to exact shared 56-color palette of Berk!
    ext_q = quantize_to_palette(ext_rgb, palette_56)
    eqp = ext_q.load()

    # Build village & fg RGBA layers at native 640x270 then scale 3x NEAREST -> 1920x810
    vill_nat = Image.new("RGBA", (ext_w, base_h), (0, 0, 0, 0))
    fg_nat = Image.new("RGBA", (ext_w, base_h), (0, 0, 0, 0))
    vp = vill_nat.load()
    fp = fg_nat.load()

    coast_bands = ((24, 34, 52), (18, 26, 42), (13, 18, 30))
    for y in range(base_h):
        for x in range(ext_w):
            if not ext_sky[y][x]:
                if fg_mask[y][x]:
                    # Keep solid dark dithered base behind fg so no gap ever shows at parallax edges
                    t = max(0.0, min(1.0, (y - 230) / 39.0))
                    sc = t * (len(coast_bands) - 1)
                    ci = min(len(coast_bands) - 2, int(sc))
                    col = coast_bands[ci + 1] if (sc - ci) > BAYER_4[y & 3][x & 3] else coast_bands[ci]
                    vp[x, y] = (col[0], col[1], col[2], 255)
                else:
                    r, g, b = eqp[x, y]
                    vp[x, y] = (r, g, b, 255)
            if fg_mask[y][x]:
                r, g, b = eqp[x, y]
                fp[x, y] = (r, g, b, 255)

    # Upscale 3x NEAREST for crisp chunky 16-bit SNES pixels
    vill_out = vill_nat.resize((ext_w * 3, base_h * 3), Image.Resampling.NEAREST)
    fg_out = fg_nat.resize((ext_w * 3, base_h * 3), Image.Resampling.NEAREST)
    vill_out.save(SPRITES / "bg_berk_village.png", optimize=True)
    fg_out.save(SPRITES / "bg_berk_fg.png", optimize=True)

    # Validate top transparent & bottom opaque
    vcheck = vill_out.load()
    fcheck = fg_out.load()
    for x in range(0, vill_out.width, 16):
        assert vcheck[x, 0][3] == 0, f"village opaque at top ({x}, 0)"
        assert fcheck[x, 0][3] == 0, f"fg opaque at top ({x}, 0)"
        assert vcheck[x, vill_out.height - 1][3] == 255, f"village transparent at bottom ({x})"
        assert fcheck[x, fg_out.height - 1][3] == 255, f"fg transparent at bottom ({x})"

    print(f"OK: bg_berk_village.png & bg_berk_fg.png ({vill_out.size}, continuous 640x270x3)")
    return vill_nat, fg_nat


# =========================================================================
# 2. Player with Camera (8x 64x64 art x2 NEAREST = 1024x128)
# =========================================================================

def erase_baked_flash_on_shoot(frame_img: Image.Image, box_x0: int) -> Image.Image:
    """Erase the baked bright yellow/white flash rays protruding past the camera lens outline."""
    out = frame_img.copy()
    w, h = out.size
    px = out.load()
    # Find rightmost dark black outline pixel of the camera lens inside mid-upper region (y=25%..65%)
    lens_y0, lens_y1 = int(h * 0.25), int(h * 0.65)
    dark_xs = []
    for x in range(w):
        for y in range(lens_y0, lens_y1):
            r, g, b, a = px[x, y]
            if a > 0 and r < 45 and g < 45 and b < 55:
                dark_xs.append(x)
    # In the camera shoot frame, global lens outline stops around raw x=1210 -> local x = 1210 - box_x0
    cutoff_local = max(0, 1213 - box_x0)
    for y in range(h):
        for x in range(cutoff_local, w):
            px[x, y] = (0, 0, 0, 0)
    # Also erase any stray bright yellow/cream flash pixels immediately touching x=1208..1212
    for y in range(h):
        for x in range(max(0, cutoff_local - 8), min(w, cutoff_local)):
            r, g, b, a = px[x, y]
            if a > 0 and r > 215 and g > 195 and (r - b) > 40:
                px[x, y] = (0, 0, 0, 0)
    return crop_tight(out)


def build_player_camera_sheet() -> Image.Image:
    act_full = key_out_magenta(RAW_PLAYER_ACT)
    run_full = key_out_magenta(RAW_PLAYER_RUN)

    act_boxes = split_4_segments(act_full)  # [idle, jump, fall, shoot]
    run_boxes = split_4_segments(run_full)  # [run1, run2, run3, run4]

    act_crops = [act_full.crop(b) for b in act_boxes]
    act_crops[3] = erase_baked_flash_on_shoot(act_crops[3], act_boxes[3][0])
    run_crops = [run_full.crop(b) for b in run_boxes]

    # Desired order: [0: idle, 1: run1, 2: run2, 3: run3, 4: run4, 5: jump, 6: fall, 7: shoot]
    ordered = [
        act_crops[0],
        run_crops[0],
        run_crops[1],
        run_crops[2],
        run_crops[3],
        act_crops[1],
        act_crops[2],
        act_crops[3],
    ]

    # Normalize ALL 8 frames to the exact scale where idle height = 52 art pixels (matches PLAYER_HEIGHT = 52!)
    idle_h = ordered[0].height
    scale = 52.0 / idle_h
    cell_w, cell_h = 64, 64
    foot_y = 62

    art_cells: list[Image.Image] = []
    for fi, raw_crop in enumerate(ordered):
        tw = max(1, min(cell_w - 2, int(round(raw_crop.width * scale))))
        th = max(1, min(cell_h - 2, int(round(raw_crop.height * scale))))
        # Keep proportions exact unless clamping
        px_frame = pixelize_rgba(raw_crop, tw, th, colors=0, upscale=1)
        # Anchor horizontally by torso/head centroid so hair flying back never pulls her sideways!
        cx = body_centroid_x(px_frame, 0.22, 0.62)
        ox = int(round(cell_w / 2.0 - cx))
        oy = foot_y - px_frame.height
        # Slightly shift airborne poses up? No, Renderer places feet at player.y + player.h + 1
        ox = max(0, min(cell_w - px_frame.width, ox))
        oy = max(0, min(cell_h - px_frame.height, oy))

        cell = Image.new("RGBA", (cell_w, cell_h), (0, 0, 0, 0))
        cell.paste(px_frame, (ox, oy), px_frame)
        art_cells.append(cell)

    # Quantize all 8 frames together for crisp cohesive 28-color 16-bit palette!
    art_cells = quantize_sheet_shared(art_cells, colors=28)

    sheet = Image.new("RGBA", (cell_w * 8 * 2, cell_h * 2), (0, 0, 0, 0))
    for i, cell in enumerate(art_cells):
        up = cell.resize((cell_w * 2, cell_h * 2), Image.Resampling.NEAREST)
        sheet.paste(up, (i * cell_w * 2, 0))
    sheet.save(SPRITES / "player_camera_sheet.png", optimize=True)
    print(f"OK: player_camera_sheet.png ({sheet.size}, scale={scale:.4f})")
    return sheet


# =========================================================================
# 3. Deadly Nadder (4x 80x64 art x2 NEAREST = 640x128)
# =========================================================================

def extract_4_cc_crops(rgba_img: Image.Image) -> list[Image.Image]:
    """Separate 4 sprites using 8-connected components (handles horizontal jaw/tail overlap)."""
    w, h = rgba_img.size
    data = list(rgba_img.get_flattened_data())
    labels = [0] * (w * h)
    comps: list[tuple[int, int, int, int, int, int]] = []  # (id, area, x0, y0, x1, y1)
    next_id = 1

    for start in range(w * h):
        if labels[start] != 0 or data[start][3] == 0:
            continue
        cid = next_id
        next_id += 1
        stack = [start]
        labels[start] = cid
        area = 0
        min_x, max_x, min_y, max_y = w, 0, h, 0
        while stack:
            idx = stack.pop()
            x = idx % w
            y = idx // w
            area += 1
            if x < min_x: min_x = x
            if x > max_x: max_x = x
            if y < min_y: min_y = y
            if y > max_y: max_y = y
            for dy in (-1, 0, 1):
                ny = y + dy
                if 0 <= ny < h:
                    row = ny * w
                    for dx in (-1, 0, 1):
                        if dx == 0 and dy == 0:
                            continue
                        nx = x + dx
                        if 0 <= nx < w:
                            ni = row + nx
                            if labels[ni] == 0 and data[ni][3] > 0:
                                labels[ni] = cid
                                stack.append(ni)
        comps.append((cid, area, min_x, min_y, max_x, max_y))

    comps.sort(key=lambda c: c[1], reverse=True)
    main4 = sorted(comps[:4], key=lambda c: (c[2] + c[4]) / 2.0)
    assert len(main4) == 4 and main4[3][1] > 1000, f"Expected 4 large dragon components, got {main4}"

    # Attach tiny detached specks (e.g. claw/spine pixels) to nearest main component center
    main_ids = {c[0] for c in main4}
    owner: dict[int, int] = {c[0]: c[0] for c in main4}
    centers = {c[0]: ((c[2] + c[4]) / 2.0, (c[3] + c[5]) / 2.0) for c in main4}
    for cid, area, x0, y0, x1, y1 in comps[4:]:
        if area < 5:
            continue
        cx, cy = (x0 + x1) / 2.0, (y0 + y1) / 2.0
        best = min(main_ids, key=lambda mid: (cx - centers[mid][0]) ** 2 + (cy - centers[mid][1]) ** 2)
        if (cx - centers[best][0]) ** 2 + (cy - centers[best][1]) ** 2 < 240 ** 2:
            owner[cid] = best

    crops: list[Image.Image] = []
    for mid, _, _, _, _, _ in main4:
        mask_data = [(0, 0, 0, 0)] * (w * h)
        min_x, max_x, min_y, max_y = w, 0, h, 0
        for i, lbl in enumerate(labels):
            if lbl and owner.get(lbl) == mid:
                mask_data[i] = data[i]
                x = i % w
                y = i // w
                if x < min_x: min_x = x
                if x > max_x: max_x = x
                if y < min_y: min_y = y
                if y > max_y: max_y = y
        im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        im.putdata(mask_data)
        crops.append(im.crop((min_x, min_y, max_x + 1, max_y + 1)))
    return crops


def build_nadder_sheet() -> Image.Image:
    full = key_out_magenta(RAW_NADDER)
    crops = extract_4_cc_crops(full)

    cell_w, cell_h = 80, 64
    max_w = max(c.width for c in crops)
    max_h = max(c.height for c in crops)
    scale = min((cell_w - 4) / max_w, (cell_h - 4) / max_h)

    art_cells: list[Image.Image] = []
    for fi, c in enumerate(crops):
        tw = max(1, int(round(c.width * scale)))
        th = max(1, int(round(c.height * scale)))
        px_f = pixelize_rgba(c, tw, th, colors=0, upscale=1)
        cell = Image.new("RGBA", (cell_w, cell_h), (0, 0, 0, 0))
        ox = (cell_w - px_f.width) // 2
        # Frame 3 is startled takeoff leap (sits slightly higher off ground)
        oy = (cell_h - 2 - px_f.height) if fi < 3 else max(1, cell_h - 6 - px_f.height)
        cell.paste(px_f, (ox, oy), px_f)
        art_cells.append(cell)

    art_cells = quantize_sheet_shared(art_cells, colors=32)
    sheet = Image.new("RGBA", (cell_w * 4 * 2, cell_h * 2), (0, 0, 0, 0))
    for i, cell in enumerate(art_cells):
        sheet.paste(cell.resize((cell_w * 2, cell_h * 2), Image.Resampling.NEAREST), (i * cell_w * 2, 0))
    sheet.save(SPRITES / "dragon_nadder_sheet.png", optimize=True)
    print(f"OK: dragon_nadder_sheet.png ({sheet.size})")
    return sheet


# =========================================================================
# 4. Night Fury (recolored obsidian + emerald eyes + crimson fin + saddle)
# =========================================================================

def recolor_fury_obsidian(img: Image.Image) -> Image.Image:
    """Shift purple-slate dragon body to sleek jet-obsidian keeping emerald eyes & red tail-fin."""
    out = img.convert("RGBA")
    data = list(out.getdata())
    new_data: list[tuple[int, int, int, int]] = []
    for r, g, b, a in data:
        if a == 0:
            new_data.append((0, 0, 0, 0))
            continue
        is_eye = g > r + 20 and g > b + 14 and g > 110
        is_red_fin = r > g + 26 and r > b + 18 and r > 100
        if is_eye:
            # Vibrant emerald green eye glow
            new_data.append((min(255, int(r * 0.6)), min(255, int(g * 1.18 + 20)), min(255, int(b * 0.7)), a))
        elif is_red_fin:
            # Vivid crimson prosthetic tail-fin
            new_data.append((min(255, int(r * 1.08 + 14)), int(g * 0.62), int(b * 0.58), a))
        else:
            lum = 0.299 * r + 0.587 * g + 0.114 * b
            if lum < 28:
                new_data.append((12, 13, 18, a))  # crisp deep obsidian outline
            else:
                # Dark sleek charcoal-black body with crisp cool slate edge highlights
                nr = int(min(255, lum * 0.50 + 6))
                ng = int(min(255, lum * 0.54 + 8))
                nb = int(min(255, lum * 0.62 + 13))
                new_data.append((nr, ng, nb, a))
    out.putdata(new_data)
    return out


def add_saddle_and_fin_emblem(cell: Image.Image) -> Image.Image:
    """Paint subtle Viking leather saddle harness on back & white mark on red prosthetic tail-fin."""
    w, h = cell.size
    px = cell.load()

    # 1) White emblem dot on the crimson prosthetic tail-fin (left side of sprite)
    red_pts = []
    for y in range(h):
        for x in range(int(w * 0.35)):
            r, g, b, a = px[x, y]
            if a > 0 and r > g + 35 and r > b + 28:
                red_pts.append((x, y))
    if red_pts:
        rx = sorted(p[0] for p in red_pts)[len(red_pts) // 2]
        ry = sorted(p[1] for p in red_pts)[len(red_pts) // 2]
        px[rx, ry] = (248, 250, 252, 255)
        if rx + 1 < w and px[rx + 1, ry][3] > 0:
            r, g, b, _ = px[rx + 1, ry]
            if r > g + 20:
                px[rx + 1, ry] = (226, 232, 240, 255)

    # 2) Subtle brown leather saddle harness strap right behind the neck/shoulder
    leather_dark = (84, 48, 28, 255)
    leather_mid = (132, 80, 46, 255)
    brass = (234, 179, 8, 255)
    eye_pts = [(x, y) for y in range(h) for x in range(w) if px[x, y][3] > 0 and px[x, y][1] > px[x, y][0] + 25 and px[x, y][1] > px[x, y][2] + 15]
    if eye_pts:
        ex = max(p[0] for p in eye_pts)
        ey = int(sum(p[1] for p in eye_pts) / len(eye_pts))
        sx_start = max(int(w * 0.44), ex - 22)
        sx_end = max(sx_start + 5, ex - 15)
        for sx in range(sx_start, min(w - 2, sx_end)):
            for sy in range(max(0, ey + 1), min(h - 4, ey + 12)):
                if px[sx, sy][3] > 0 and px[sx, sy + 1][3] > 0:
                    lum = 0.299 * px[sx, sy][0] + 0.587 * px[sx, sy][1] + 0.114 * px[sx, sy][2]
                    if lum >= 16:
                        if sx == (sx_start + sx_end) // 2 and sy >= ey + 2:
                            px[sx, sy] = brass
                        else:
                            px[sx, sy] = leather_mid if (sx + sy) % 2 == 0 else leather_dark
                        break
    return cell


def build_fury_sheet() -> Image.Image:
    full = recolor_fury_obsidian(key_out_magenta(RAW_FURY))
    boxes = split_4_segments(full)
    crops = [full.crop(b) for b in boxes]

    cell_w, cell_h = 96, 64
    max_w = max(c.width for c in crops)
    max_h = max(c.height for c in crops)
    scale = min((cell_w - 6) / max_w, (cell_h - 6) / max_h)

    art_cells: list[Image.Image] = []
    for c in crops:
        tw = max(1, int(round(c.width * scale)))
        th = max(1, int(round(c.height * scale)))
        px_f = pixelize_rgba(c, tw, th, colors=0, upscale=1)
        cell = Image.new("RGBA", (cell_w, cell_h), (0, 0, 0, 0))
        cell.paste(px_f, ((cell_w - px_f.width) // 2, (cell_h - px_f.height) // 2), px_f)
        art_cells.append(cell)

    art_cells = quantize_sheet_shared(art_cells, colors=28)
    art_cells = [add_saddle_and_fin_emblem(cell) for cell in art_cells]

    sheet = Image.new("RGBA", (cell_w * 4 * 2, cell_h * 2), (0, 0, 0, 0))
    for i, cell in enumerate(art_cells):
        sheet.paste(cell.resize((cell_w * 2, cell_h * 2), Image.Resampling.NEAREST), (i * cell_w * 2, 0))
    sheet.save(SPRITES / "dragon_fury_sheet.png", optimize=True)
    print(f"OK: dragon_fury_sheet.png ({sheet.size})")
    return sheet


# =========================================================================
# 5. 2D Orthographic Viking Weapons Sheet (4x 64x64 art x2 = 512x128)
# =========================================================================

def build_weapons_sheet() -> Image.Image:
    full = key_out_magenta(RAW_WEAPONS)
    boxes = split_4_segments(full)
    crops = [full.crop(b) for b in boxes]

    cell_w, cell_h = 64, 64
    targets = [52, 52, 58, 48]  # balanced widths/heights inside 64x64
    art_cells: list[Image.Image] = []
    for c, tgt in zip(crops, targets):
        scale = min(tgt / c.width, (tgt - 2) / c.height)
        tw = max(1, int(round(c.width * scale)))
        th = max(1, int(round(c.height * scale)))
        px_f = pixelize_rgba(c, tw, th, colors=0, upscale=1)
        cell = Image.new("RGBA", (cell_w, cell_h), (0, 0, 0, 0))
        cell.paste(px_f, ((cell_w - px_f.width) // 2, cell_h - 2 - px_f.height), px_f)
        art_cells.append(cell)

    art_cells = quantize_sheet_shared(art_cells, colors=32)
    sheet = Image.new("RGBA", (cell_w * 4 * 2, cell_h * 2), (0, 0, 0, 0))
    for i, cell in enumerate(art_cells):
        sheet.paste(cell.resize((cell_w * 2, cell_h * 2), Image.Resampling.NEAREST), (i * cell_w * 2, 0))
    sheet.save(SPRITES / "berk_weapons_sheet.png", optimize=True)
    print(f"OK: berk_weapons_sheet.png ({sheet.size})")
    return sheet


# =========================================================================
# 6. Berk Props Sheet (camera, rune pedestal, lantern post, highland tuft)
# =========================================================================

def flatten_prop_base(cell: Image.Image, stone_plinth: bool = True) -> Image.Image:
    """Square off angled bottom edge into a crisp flat 2D orthographic base."""
    w, h = cell.size
    px = cell.load()
    rows_opaque = [y for y in range(h) if any(px[x, y][3] > 0 for x in range(w))]
    if not rows_opaque:
        return cell
    bot = rows_opaque[-1]
    band_top = max(0, bot - 5)
    # Measure main body horizontal span just above bottom tip
    xs = [x for x in range(w) for y in range(max(0, bot - 12), max(1, bot - 4)) if px[x, y][3] > 0]
    if not xs:
        return cell
    x0, x1 = min(xs), max(xs)
    if stone_plinth:
        # Flat carved stone step plinth across full pedestal width
        p_x0 = max(1, x0 - 1)
        p_x1 = min(w - 2, x1 + 1)
        for y in range(band_top, bot + 1):
            for x in range(p_x0, p_x1 + 1):
                if y == bot or x == p_x0 or x == p_x1:
                    px[x, y] = OUTLINE
                elif y == band_top:
                    px[x, y] = (126, 130, 128, 255)
                elif y == band_top + 1:
                    px[x, y] = (92, 98, 106, 255)
                else:
                    px[x, y] = (64, 70, 82, 255)
        # Moss specks on plinth corners
        for mx in (p_x0 + 1, p_x0 + 2, p_x1 - 2):
            px[mx, band_top] = (92, 125, 54, 255)
    else:
        # Flat oak timber post base (lantern post)
        xs_post = [x for x in range(w) for y in range(max(0, bot - 8), max(1, bot - 3)) if px[x, y][3] > 0]
        if xs_post:
            px0, px1 = min(xs_post), max(xs_post)
            for y in range(bot - 3, bot + 1):
                for x in range(px0, px1 + 1):
                    if y == bot or x == px0 or x == px1:
                        px[x, y] = OUTLINE
                    else:
                        px[x, y] = (96, 62, 38, 255) if y == bot - 2 else (68, 42, 26, 255)
    return cell


def draw_highland_tuft_cell(cell_w: int = 64, cell_h: int = 64) -> Image.Image:
    """Hand-crafted 16-bit olive-moss grass tuft with tiny coastal wildflowers (like Fase 1 rose bush)."""
    cell = Image.new("RGBA", (cell_w, cell_h), (0, 0, 0, 0))
    px = cell.load()
    # Compact lush cluster ~28x13 anchored flat at y=62
    c_out = (36, 21, 36, 255)   # #241524
    c_dk = (31, 90, 53, 255)    # #1f5a35 (Fase 1)
    c_md = (47, 138, 74, 255)   # #2f8a4a (Fase 1)
    c_lt = (63, 160, 90, 255)   # #3fa05a (Fase 1)
    c_hi = (76, 196, 104, 255)  # #4cc468 (Fase 1)
    c_tip = (134, 224, 147, 255) # #86e093 (Fase 1)
    c_flw1 = (254, 240, 138, 255)
    c_flw2 = (199, 138, 101, 255) # #c78a65

    shape = [
        "............................",
        "...........#...#............",
        ".....#....#h#.#h#.....#.....",
        "....#h#..#hl#.#lh#...#h#....",
        "...#hl#..#lm#.#ml#..#hl#.#..",
        "..#hlmm##lmll#llmm##mml##h#.",
        ".#hllmmmmlhllhllhlmmmlmmlh#.",
        ".#lmmmllllllFlllFllllmmlml#.",
        "#hllmmmdlllmlllmllmmmdmmllh#",
        "#lmmdmdmmdllmmmlmdmmdmdmdml#",
        "#mdddddddmdmdmdmdmddddddddm#",
        ".#dddddddddddddddddddddddd#.",
        "..########################..",
    ]
    cmap = {
        ".": None,
        "#": c_out,
        "d": c_dk,
        "m": c_md,
        "l": c_lt,
        "h": c_hi,
        "t": c_tip,
        "F": c_flw1,
    }
    ox = (cell_w - len(shape[0])) // 2
    oy = cell_h - 1 - len(shape)
    for ry, row in enumerate(shape):
        for rx, ch in enumerate(row):
            col = cmap.get(ch)
            if col:
                px[ox + rx, oy + ry] = col
    # Accent one wildflower amber center
    px[ox + 12, oy + 7] = c_flw2
    px[ox + 16, oy + 7] = c_flw1
    px[ox + 17, oy + 6] = c_flw2
    return cell


def build_props_sheet() -> Image.Image:
    full = key_out_magenta(RAW_TERRAIN)
    boxes = split_4_segments(full)  # [iso_block, camera, rune_pedestal, lantern_post]

    cell_w, cell_h = 64, 64

    # 0: vintage camera (centered)
    cam_crop = full.crop(boxes[1])
    cam_s = min(46 / cam_crop.width, 46 / cam_crop.height)
    cam_px = pixelize_rgba(cam_crop, int(round(cam_crop.width * cam_s)), int(round(cam_crop.height * cam_s)), colors=28)
    cam_cell = Image.new("RGBA", (cell_w, cell_h), (0, 0, 0, 0))
    cam_cell.paste(cam_px, ((cell_w - cam_px.width) // 2, (cell_h - cam_px.height) // 2), cam_px)

    # 1: rune pedestal (bottom-aligned, flattened stone plinth)
    rune_crop = full.crop(boxes[2])
    rune_s = min(42 / rune_crop.width, 52 / rune_crop.height)
    rune_px = pixelize_rgba(rune_crop, int(round(rune_crop.width * rune_s)), int(round(rune_crop.height * rune_s)), colors=28)
    rune_cell = Image.new("RGBA", (cell_w, cell_h), (0, 0, 0, 0))
    rune_cell.paste(rune_px, ((cell_w - rune_px.width) // 2, cell_h - 2 - rune_px.height), rune_px)
    rune_cell = flatten_prop_base(rune_cell, stone_plinth=True)

    # 2: dragon-head lantern post (bottom-aligned, flattened timber base)
    lan_crop = full.crop(boxes[3])
    lan_s = min(46 / lan_crop.width, 56 / lan_crop.height)
    lan_px = pixelize_rgba(lan_crop, int(round(lan_crop.width * lan_s)), int(round(lan_crop.height * lan_s)), colors=28)
    lan_cell = Image.new("RGBA", (cell_w, cell_h), (0, 0, 0, 0))
    lan_cell.paste(lan_px, ((cell_w - lan_px.width) // 2, cell_h - 2 - lan_px.height), lan_px)
    lan_cell = flatten_prop_base(lan_cell, stone_plinth=False)

    # 3: highland tuft (hand-crafted 16-bit olive moss + wildflowers)
    tuft_cell = draw_highland_tuft_cell(cell_w, cell_h)

    sheet = Image.new("RGBA", (cell_w * 4 * 2, cell_h * 2), (0, 0, 0, 0))
    for i, cell in enumerate((cam_cell, rune_cell, lan_cell, tuft_cell)):
        sheet.paste(cell.resize((cell_w * 2, cell_h * 2), Image.Resampling.NEAREST), (i * cell_w * 2, 0))
    sheet.save(SPRITES / "berk_props_sheet.png", optimize=True)
    print(f"OK: berk_props_sheet.png ({sheet.size})")
    return sheet


# =========================================================================
# 7. Hand-crafted 32x32 Modular 2D Cliff & Bridge Tilesets (x2 NEAREST)
# =========================================================================

# Etapa 1 exact palettes (dawn hue-shifted stone/wood + exact Fase 1 moss greens)
PLAT_OUTLINE = (36, 21, 36, 255)   # #241524
STONE_SH = (28, 24, 43, 255)       # #1c182b
STONE_BODY = (48, 41, 69, 255)     # #302945
STONE_EDGE = (81, 70, 107, 255)    # #51466b
STONE_RIM = (199, 138, 101, 255)   # #c78a65

WOOD_DK = (36, 21, 36, 255)        # #241524
WOOD_MD = (77, 45, 54, 255)        # #4d2d36
WOOD_LT = (130, 80, 72, 255)       # #825048
WOOD_RIM = (199, 138, 101, 255)    # #c78a65

MOSS_DK = (31, 90, 53, 255)        # #1f5a35 (Fase 1)
MOSS_VINE = (42, 122, 67, 255)     # #2a7a43 (Fase 1)
MOSS_BODY = (47, 138, 74, 255)     # #2f8a4a (Fase 1)
MOSS_BLADE = (63, 160, 90, 255)    # #3fa05a (Fase 1)
MOSS_LEAF = (76, 196, 104, 255)    # #4cc468 (Fase 1)
MOSS_TIP = (134, 224, 147, 255)    # #86e093 (Fase 1)


def draw_stone_masonry_tile(is_top: bool, left_edge: bool, right_edge: bool, deep_fill: bool) -> Image.Image:
    """Flat 2D orthographic 32x32 purple-dawn stone tile with exact Fase 1 moss greens."""
    T = 32
    img = Image.new("RGBA", (T, T), (0, 0, 0, 0))
    px = img.load()

    y_start = 4 if is_top else 0
    row_h = 8
    brick_w = 16
    for y in range(y_start, T):
        r = y // row_h
        ry = y % row_h
        off = (r % 2) * 8
        for x in range(T):
            if is_top:
                if left_edge and x < 1 and y < 7:
                    continue
                if right_edge and x >= T - 1 and y < 7:
                    continue

            bx = (x + off) % brick_w
            b_idx = ((x + off) // brick_w) % 2
            seed_val = hash2(b_idx, r, 11 if deep_fill else 5)
            base_c = STONE_SH if (deep_fill and seed_val < 0.32) else (STONE_EDGE if (not deep_fill and seed_val > 0.72) else STONE_BODY)

            if left_edge and x == 0:
                px[x, y] = PLAT_OUTLINE
            elif right_edge and x == T - 1:
                px[x, y] = PLAT_OUTLINE
            elif ry == row_h - 1 or bx == 0:
                px[x, y] = STONE_SH
            elif ry == 0 or bx == 1:
                px[x, y] = STONE_EDGE if (not deep_fill or seed_val > 0.45) else STONE_BODY
            elif ry == row_h - 2 or bx == brick_w - 1:
                px[x, y] = STONE_SH if seed_val < 0.65 else STONE_BODY
            else:
                g_v = hash2(x, y, 29 if deep_fill else 19)
                if not deep_fill and g_v > 0.90:
                    px[x, y] = STONE_EDGE
                elif g_v < 0.10:
                    px[x, y] = STONE_SH
                else:
                    px[x, y] = base_c

    if deep_fill:
        # Seamless cracks and subtle dark moss flecks in mortar
        for mx, my in ((4, 7), (5, 7), (22, 15), (23, 15), (12, 23)):
            px[mx, my] = MOSS_DK
            if my + 1 < T:
                px[mx, my + 1] = MOSS_BODY if mx % 2 == 0 else MOSS_DK
        for cx, cy in ((10, 11), (10, 12), (11, 12), (25, 20), (26, 20), (26, 21)):
            px[cx, cy] = STONE_SH
    elif is_top:
        # Warm golden-dawn rim line along the top stone bevel just beneath the moss
        for x in range(1 if left_edge else 0, T - 1 if right_edge else T):
            if hash2(x // 2, 1, 7) > 0.25:
                px[x, 5] = STONE_RIM

        # Fase 1 moss turf cap: irregular height y=1..4 above collision line y=4, drips y=5..11
        hang_prof = [
            7, 8, 9, 11, 9, 8, 7, 8,
            8, 9, 11, 12, 10, 8, 7, 7,
            8, 9, 10, 8, 7, 8, 10, 11,
            9, 8, 7, 7, 8, 9, 8, 7,
        ]
        blade_prof = [
            2, 3, 1, 2, 3, 3, 1, 2,
            1, 2, 3, 2, 3, 1, 2, 2,
            1, 3, 2, 2, 3, 1, 2, 3,
            1, 3, 2, 1, 2, 2, 2, 2,
        ]
        for x in range(T):
            hang = hang_prof[x]
            if left_edge and x < 3:
                hang = 9 + (2 - x)
            if right_edge and x >= T - 3:
                hang = 9 + (x - (T - 3))
            top_y = 4 - blade_prof[x]
            if left_edge and x == 0:
                top_y = 4
            elif left_edge and x == 1:
                top_y = 3
            elif right_edge and x == T - 1:
                top_y = 4
            elif right_edge and x == T - 2:
                top_y = 3

            for y in range(max(0, top_y), min(T, hang + 2)):
                if left_edge and x == 0:
                    px[x, y] = PLAT_OUTLINE
                    continue
                if right_edge and x == T - 1:
                    px[x, y] = PLAT_OUTLINE
                    continue
                if y == top_y:
                    px[x, y] = MOSS_TIP if (blade_prof[x] >= 2 and not (left_edge and x == 1 or right_edge and x == T - 2)) else MOSS_BLADE
                elif y <= 4:
                    px[x, y] = MOSS_TIP if y == 3 else MOSS_BODY
                elif y == hang + 1:
                    px[x, y] = STONE_SH
                elif y == hang:
                    px[x, y] = PLAT_OUTLINE
                elif y >= hang - 2:
                    px[x, y] = MOSS_DK
                else:
                    px[x, y] = MOSS_BODY if (x + y) % 3 else MOSS_BLADE

        # Subtle moss tufts poking slightly past outer stone edges (keeps silhouette organic)
        if left_edge:
            px[0, 5] = MOSS_BODY
            px[0, 6] = MOSS_DK
            px[0, 7] = MOSS_DK
        if right_edge:
            px[T - 1, 5] = MOSS_BODY
            px[T - 1, 6] = MOSS_DK
            px[T - 1, 7] = MOSS_DK

    return img


def draw_rock_bottom_tile(left_corner: bool) -> Image.Image:
    """Irregular tapering rock underside / stalactites (joins seamlessly with y=24 of top tiles)."""
    T = 32
    img = Image.new("RGBA", (T, T), (0, 0, 0, 0))
    px = img.load()

    if left_corner:
        # Left edge tapers inward cleanly from x=0 (y=0) to x=11 (y=11), ending at height 10 on x=31
        bot_prof = [
            2, 3, 5, 7, 8, 9, 10, 11,
            11, 12, 13, 14, 15, 14, 12, 11,
            10, 9, 9, 10, 12, 13, 14, 13,
            11, 10, 9, 8, 9, 10, 10, 10,
        ]
        left_start = [
            0, 0, 1, 2, 3, 4, 5, 6,
            8, 9, 10, 11, 12, 13, 14, 15,
        ]
    else:
        # Seamless horizontal middle rock underside (bot_prof[0] == bot_prof[31] == 10!)
        bot_prof = [
            10, 11, 12, 14, 16, 15, 13, 11,
            10, 9, 9, 11, 13, 15, 17, 15,
            12, 10, 9, 10, 12, 14, 13, 11,
            9, 8, 9, 11, 13, 12, 11, 10,
        ]
        left_start = [0] * 18

    row_h = 8
    brick_w = 16
    for x in range(T):
        b = bot_prof[x]
        for y in range(0, b + 1):
            x_min = left_start[y] if y < len(left_start) else 0
            if x < x_min:
                continue
            r = y // row_h
            ry = y % row_h
            off = ((r + 3) % 2) * 8  # matches row 3 of top tiles at y=24!
            bx = (x + off) % brick_w

            is_bot_outline = y == b or (x > 0 and y > bot_prof[x - 1]) or (x < T - 1 and y > bot_prof[x + 1])
            is_left_outline = left_corner and (x == x_min)
            if is_bot_outline or is_left_outline:
                px[x, y] = PLAT_OUTLINE
            elif y >= b - 2:
                px[x, y] = STONE_SH
            elif ry == row_h - 1 or bx == 0:
                px[x, y] = STONE_SH
            elif y <= 2:
                px[x, y] = STONE_BODY if hash2(x, y, 41) > 0.25 else STONE_EDGE
            else:
                px[x, y] = STONE_BODY if hash2(x // 2, y // 2, 43) > 0.30 else STONE_SH

    return img


def build_cliff_tiles() -> Image.Image:
    tiles = [
        draw_stone_masonry_tile(is_top=True, left_edge=True, right_edge=False, deep_fill=False),
        draw_stone_masonry_tile(is_top=True, left_edge=False, right_edge=False, deep_fill=False),
        draw_stone_masonry_tile(is_top=True, left_edge=False, right_edge=True, deep_fill=False),
        draw_stone_masonry_tile(is_top=False, left_edge=False, right_edge=False, deep_fill=True),
        draw_rock_bottom_tile(left_corner=False),
        draw_rock_bottom_tile(left_corner=True),
    ]
    sheet = Image.new("RGBA", (32 * len(tiles) * 2, 32 * 2), (0, 0, 0, 0))
    for i, t in enumerate(tiles):
        sheet.paste(t.resize((64, 64), Image.Resampling.NEAREST), (i * 64, 0))
    sheet.save(SPRITES / "berk_cliff_tiles.png", optimize=True)
    print(f"OK: berk_cliff_tiles.png ({sheet.size})")
    return sheet


def draw_bridge_tile(kind: str) -> Image.Image:
    """Flat 2D orthographic 32x32 Viking wood bridge tile. Solid deck sits strictly at y=4..21 (18px)."""
    T = 32
    img = Image.new("RGBA", (T, T), (0, 0, 0, 0))
    px = img.load()

    iron_dk = PLAT_OUTLINE
    iron_md = STONE_BODY
    iron_hi = STONE_EDGE
    rivet = STONE_RIM

    if kind == "hanging":
        # Light Fase 1 hanging vines & moss leaves
        vine_xs = ((6, 15), (10, 10), (17, 19), (25, 12))
        for vx, length in vine_xs:
            for yy in range(0, length):
                sway = 1 if (yy // 5) % 2 == 1 else 0
                px[vx + sway, yy] = PLAT_OUTLINE if yy == length - 1 else MOSS_VINE
                if vx + sway + 1 < T and yy < length - 2:
                    px[vx + sway + 1, yy] = MOSS_BLADE if yy % 3 != 0 else MOSS_LEAF
                if vx + sway - 1 >= 0 and yy % 4 == 1:
                    px[vx + sway - 1, yy] = MOSS_DK
        return img

    left_cap = kind == "left"
    right_cap = kind == "right"

    for x in range(T):
        for y in range(4, 22):
            if left_cap and x == 0:
                px[x, y] = WOOD_DK
                continue
            if right_cap and x == T - 1:
                px[x, y] = WOOD_DK
                continue
            if y == 4 or y == 21:
                px[x, y] = WOOD_DK
                continue
            if y == 5:
                px[x, y] = WOOD_RIM if (x % 6 in (1, 2, 3)) else WOOD_LT
            elif y == 6:
                px[x, y] = WOOD_LT
            elif y >= 17:
                px[x, y] = WOOD_DK if y >= 19 else WOOD_MD
            else:
                bx = x % 8
                if bx == 0:
                    px[x, y] = WOOD_DK
                elif bx == 1:
                    px[x, y] = WOOD_LT if hash2(x // 8, y // 4, 3) > 0.35 else WOOD_MD
                else:
                    grain = hash2(x, y // 2, 14)
                    px[x, y] = WOOD_DK if grain < 0.14 else (WOOD_LT if grain > 0.84 else WOOD_MD)

        # Warm rivets along plank seams
        if x % 8 == 4 and not (left_cap and x < 10) and not (right_cap and x >= T - 10):
            px[x, 8] = WOOD_DK
            px[x, 9] = rivet
            px[x, 18] = WOOD_DK

    # Compact irregular Fase 1 moss tufts slightly peeking over edges
    moss_spots = [14, 15, 16, 17, 18] if kind == "mid" else ([17, 18, 19, 20] if left_cap else [11, 12, 13, 14])
    for mx in moss_spots:
        px[mx, 4] = MOSS_BODY
        px[mx, 3] = MOSS_TIP if mx % 2 == 0 else MOSS_BLADE
        px[mx, 5] = MOSS_DK
        if mx == moss_spots[len(moss_spots) // 2]:
            px[mx, 2] = MOSS_TIP
            px[mx, 6] = MOSS_DK

    # Small side moss overhang on outer endcaps
    if left_cap:
        px[0, 5] = MOSS_BLADE
        px[0, 6] = MOSS_DK
    if right_cap:
        px[T - 1, 5] = MOSS_BLADE
        px[T - 1, 6] = MOSS_DK

    # Purple-dark wrought-iron end bracket + warm rivets + compact wooden corbel
    if left_cap or right_cap:
        bx0, bx1 = (1, 9) if left_cap else (T - 9, T - 1)
        for x in range(bx0, bx1):
            for y in range(4, 22):
                if y == 4 or y == 21 or x == (bx1 - 1 if left_cap else bx0):
                    px[x, y] = iron_dk
                elif y == 5:
                    px[x, y] = iron_hi
                else:
                    px[x, y] = iron_md if y < 16 else iron_dk
        rx1, rx2 = (3, 6) if left_cap else (T - 7, T - 4)
        for rx in (rx1, rx2):
            for ry in (8, 16):
                px[rx, ry] = rivet
                px[rx, ry + 1] = iron_dk
        # Warm rope lashing band adjacent to iron bracket
        lx0, lx1 = (9, 13) if left_cap else (T - 13, T - 9)
        for x in range(lx0, lx1):
            for y in range(5, 21):
                px[x, y] = WOOD_RIM if (y % 4 in (1, 2)) else WOOD_MD
        # Compact angled wooden support corbel underneath deck (y=22..29)
        for dy in range(0, 8):
            y = 22 + dy
            if left_cap:
                cx0 = 2 + dy
                cx1 = 14 - dy // 2
            else:
                cx0 = T - 14 + dy // 2
                cx1 = T - 2 - dy
            if cx1 <= cx0:
                continue
            for x in range(max(0, cx0), min(T, cx1)):
                if y == 29 or x == cx0 or x == cx1 - 1:
                    px[x, y] = WOOD_DK
                else:
                    px[x, y] = WOOD_MD if dy < 4 else WOOD_DK

    return img


def build_bridge_tiles() -> Image.Image:
    tiles = [
        draw_bridge_tile("left"),
        draw_bridge_tile("mid"),
        draw_bridge_tile("right"),
        draw_bridge_tile("hanging"),
    ]
    sheet = Image.new("RGBA", (32 * 4 * 2, 32 * 2), (0, 0, 0, 0))
    for i, t in enumerate(tiles):
        sheet.paste(t.resize((64, 64), Image.Resampling.NEAREST), (i * 64, 0))
    sheet.save(SPRITES / "berk_bridge_tiles.png", optimize=True)
    print(f"OK: berk_bridge_tiles.png ({sheet.size})")
    return sheet


# =========================================================================
# 8. Composite Review Sheet
# =========================================================================

def build_review_composite(vill_nat: Image.Image, fg_nat: Image.Image):
    W, H = 1320, 980
    canvas = Image.new("RGBA", (W, H), (22, 26, 40, 255))
    draw = ImageDraw.Draw(canvas)

    # Checker helper
    def draw_checker(x0: int, y0: int, w: int, h: int, sz: int = 12):
        for yy in range(y0, y0 + h, sz):
            for xx in range(x0, x0 + w, sz):
                c = (44, 52, 72, 255) if ((xx // sz + yy // sz) % 2 == 0) else (32, 38, 54, 255)
                draw.rectangle((xx, yy, min(x0 + w - 1, xx + sz - 1), min(y0 + h - 1, yy + sz - 1)), fill=c)

    # 1) Background wrap preview: show seam region (right 220px of tile 0 + left 220px of tile 1!)
    bg_preview = Image.new("RGBA", (640 * 2, 270), (26, 38, 66, 255))
    # Subtle dawn gradient behind transparent sky
    bp_draw = ImageDraw.Draw(bg_preview)
    for y in range(270):
        t = y / 269.0
        r = int(28 + t * 210)
        g = int(42 + t * 140)
        b = int(78 + t * 70)
        bp_draw.line((0, y, 1279, y), fill=(r, g, b, 255))
    bg_preview.alpha_composite(vill_nat, (0, 0))
    bg_preview.alpha_composite(vill_nat, (640, 0))
    bg_preview.alpha_composite(fg_nat, (0, 0))
    bg_preview.alpha_composite(fg_nat, (640, 0))
    bp_crop = bg_preview.resize((1280, 270), Image.Resampling.NEAREST)
    canvas.paste(bp_crop, (20, 24))
    draw.line((20 + 640, 24, 20 + 640, 294), fill=(255, 220, 80, 180), width=1)
    draw.text((20, 6), "1. BG Wrap Preview (640x270 tiled TWICE - NO mirror! Yellow line = wrap seam x=640->0)", fill=(255, 240, 180))

    # 2) Player with Camera (8 frames)
    draw_checker(20, 326, 1024, 128)
    pc = Image.open(SPRITES / "player_camera_sheet.png").convert("RGBA")
    canvas.alpha_composite(pc, (20, 326))
    draw.text((20, 308), "2. player_camera_sheet.png (0:idle, 1..4:run, 5:jump, 6:fall, 7:shoot - flash rays erased!)", fill=(220, 235, 255))

    # 3) Deadly Nadder (4 frames) & Night Fury (4 frames)
    draw_checker(20, 486, 640, 128)
    nad = Image.open(SPRITES / "dragon_nadder_sheet.png").convert("RGBA")
    canvas.alpha_composite(nad, (20, 486))
    draw.text((20, 468), "3. dragon_nadder_sheet.png (4x 80x64 x2)", fill=(220, 235, 255))

    draw_checker(20, 646, 768, 128)
    fur = Image.open(SPRITES / "dragon_fury_sheet.png").convert("RGBA")
    canvas.alpha_composite(fur, (20, 646))
    draw.text((20, 628), "4. dragon_fury_sheet.png (4x 96x64 x2, obsidian + emerald eyes + red fin + saddle)", fill=(220, 235, 255))

    # 4) Weapons & Props (2D flat ortho)
    draw_checker(808, 486, 492, 128)
    weap = Image.open(SPRITES / "berk_weapons_sheet.png").convert("RGBA").resize((492, 123), Image.Resampling.NEAREST)
    canvas.alpha_composite(weap, (808, 488))
    draw.text((808, 468), "5. berk_weapons_sheet.png (2D flat)", fill=(220, 235, 255))

    draw_checker(808, 646, 492, 128)
    props = Image.open(SPRITES / "berk_props_sheet.png").convert("RGBA").resize((492, 123), Image.Resampling.NEAREST)
    canvas.alpha_composite(props, (808, 648))
    draw.text((808, 628), "6. berk_props_sheet.png (cam, rune, lantern, tuft)", fill=(220, 235, 255))

    # 5) Assembled Modular Platform Preview (Cliff 160x80 + Bridge 160x32 + rooted weapon rack + tuft!)
    draw_checker(20, 806, 620, 150)
    cliff = Image.open(SPRITES / "berk_cliff_tiles.png").convert("RGBA")
    bridge = Image.open(SPRITES / "berk_bridge_tiles.png").convert("RGBA")
    # Cliff: 5 tiles wide x 2 rows deep (x=40..360 at 2x = 320x128)
    ct = [cliff.crop((i * 64, 0, (i + 1) * 64, 64)) for i in range(4)]
    bt = [bridge.crop((i * 64, 0, (i + 1) * 64, 64)) for i in range(4)]
    for i in range(5):
        tid = 0 if i == 0 else (2 if i == 4 else 1)
        canvas.alpha_composite(ct[3], (40 + i * 64, 882))
        canvas.alpha_composite(ct[tid], (40 + i * 64, 818))
    # Bridge: 4 tiles wide at x=380..636 (scaled 1x -> wait just draw 3 tiles)
    for i in range(4):
        tid = 0 if i == 0 else (2 if i == 3 else 1)
        canvas.alpha_composite(bt[tid], (380 + i * 64, 840))
    canvas.alpha_composite(bt[3], (460, 876))
    canvas.alpha_composite(bt[3], (180, 884))
    draw.text((20, 788), "7. Assembled Modular Cliff & Bridge Tiles (2x NEAREST)", fill=(220, 235, 255))

    # 6) Individual raw tile sheets on right
    draw_checker(670, 806, 256, 64)
    canvas.alpha_composite(cliff, (670, 806))
    draw.text((670, 788), "berk_cliff_tiles.png", fill=(220, 235, 255))

    draw_checker(670, 892, 256, 64)
    canvas.alpha_composite(bridge, (670, 892))
    draw.text((670, 874), "berk_bridge_tiles.png", fill=(220, 235, 255))

    # Scale preview: idle girl next to Deadly Nadder & catapult
    draw_checker(950, 806, 350, 150)
    canvas.alpha_composite(pc.crop((0, 0, 128, 128)), (960, 822))
    canvas.alpha_composite(nad.crop((0, 0, 160, 128)), (1060, 822))
    draw.line((950, 946, 1300, 946), fill=(120, 180, 80, 200), width=2)
    draw.text((950, 788), "Scale Check: Player vs Deadly Nadder", fill=(220, 235, 255))

    REVIEW_OUT.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(REVIEW_OUT)
    print(f"OK: review sheet -> {REVIEW_OUT}")


def main():
    vill_nat, fg_nat = build_berk_backgrounds()
    build_player_camera_sheet()
    build_nadder_sheet()
    build_fury_sheet()
    build_weapons_sheet()
    build_props_sheet()
    build_cliff_tiles()
    build_bridge_tiles()
    build_review_composite(vill_nat, fg_nat)


if __name__ == "__main__":
    main()
