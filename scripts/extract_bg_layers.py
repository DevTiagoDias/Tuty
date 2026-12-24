"""Extract transparent parallax layers (ruins and foreground roses) from bg_roses.png.

Keeps public/sprites/bg_roses.png untouched and writes:
  - public/sprites/bg_ruins.png        (1376x768 RGBA)
  - public/sprites/bg_roses_layer.png  (1376x768 RGBA)

Also renders a composite verification preview to the scratch directory if requested
or by default when --preview is passed.
"""

from __future__ import annotations

import argparse
import colorsys
from collections import deque
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
SRC_PATH = ROOT / "public" / "sprites" / "bg_roses.png"
RUINS_OUT = ROOT / "public" / "sprites" / "bg_ruins.png"
ROSES_OUT = ROOT / "public" / "sprites" / "bg_roses_layer.png"
DEFAULT_PREVIEW = Path(
    "/home/antigravity/.gemini/jetski/brain/"
    "v1/default/jetski_remote_agents_3p_devbox/"
    "8e5f9fcf-9693-40d4-b3f0-c0deda4169f2/scratch/parallax_preview.png"
)

W = 1376
H = 768

NEIGHBORS_8 = (
    (-1, -1), (0, -1), (1, -1),
    (-1, 0),           (1, 0),
    (-1, 1),  (0, 1),  (1, 1),
)
NEIGHBORS_4 = ((0, -1), (-1, 0), (1, 0), (0, 1))

# 4x4 Bayer matrix normalized to [0, 1) for subtle pixel-dithered occluded base
BAYER_4 = (
    (0 / 16, 8 / 16, 2 / 16, 10 / 16),
    (12 / 16, 4 / 16, 14 / 16, 6 / 16),
    (3 / 16, 11 / 16, 1 / 16, 9 / 16),
    (15 / 16, 7 / 16, 13 / 16, 5 / 16),
)

TWILIGHT_BANDS = (
    (46, 28, 86),
    (36, 21, 70),
    (27, 15, 55),
    (20, 10, 42),
)


def fill_interior_holes(mask: bytearray, w: int, h: int, max_area: int | None = None) -> None:
    """Fill holes not 4-connected to the top row (y=0).

    If max_area is provided, only fills enclosed components with area <= max_area.
    """
    outside = bytearray(w * h)
    q: deque[tuple[int, int]] = deque()
    for x in range(w):
        if not mask[x]:
            outside[x] = 1
            q.append((x, 0))
    while q:
        x, y = q.popleft()
        for dx, dy in NEIGHBORS_4:
            nx, ny = x + dx, y + dy
            if 0 <= nx < w and 0 <= ny < h:
                ni = ny * w + nx
                if not mask[ni] and not outside[ni]:
                    outside[ni] = 1
                    q.append((nx, ny))

    if max_area is None:
        for i in range(w * h):
            if not outside[i]:
                mask[i] = 1
        return

    visited = bytearray(w * h)
    for y in range(h):
        row = y * w
        for x in range(w):
            idx = row + x
            if mask[idx] or outside[idx] or visited[idx]:
                continue
            comp: list[int] = [idx]
            visited[idx] = 1
            cq: deque[tuple[int, int]] = deque([(x, y)])
            while cq:
                cx, cy = cq.popleft()
                for dx, dy in NEIGHBORS_4:
                    nx, ny = cx + dx, cy + dy
                    if 0 <= nx < w and 0 <= ny < h:
                        ni = ny * w + nx
                        if not mask[ni] and not outside[ni] and not visited[ni]:
                            visited[ni] = 1
                            comp.append(ni)
                            cq.append((nx, ny))
            if len(comp) <= max_area:
                for ci in comp:
                    mask[ci] = 1


def build_roses_mask(pixels: list[tuple[int, int, int]], w: int, h: int) -> bytearray:
    y_foliage_min = int(0.475 * h)
    y_flower_min = int(0.48 * h)
    candidate = bytearray(w * h)

    for y in range(y_foliage_min, h):
        row = y * w
        for x in range(w):
            r, g, b = pixels[row + x]
            mx = max(r, g, b)
            is_foliage = (g >= r - 4 and b >= 18 and mx < 165) or (mx <= 58)
            is_purple_hill = abs(r - b) <= 28 and g >= 26
            is_flower = (
                y >= y_flower_min
                and not is_purple_hill
                and ((r - b > 30 and r > g + 35) or (r >= 75 and g <= 25 and r > g * 3.0))
            )
            if is_foliage or is_flower:
                candidate[row + x] = 1

    # 8-connected BFS from bottom row across candidate pixels
    mask = bytearray(w * h)
    q: deque[tuple[int, int]] = deque()
    bottom_row = (h - 1) * w
    for x in range(w):
        if candidate[bottom_row + x]:
            mask[bottom_row + x] = 1
            q.append((x, h - 1))

    while q:
        x, y = q.popleft()
        for dx, dy in NEIGHBORS_8:
            nx, ny = x + dx, y + dy
            if 0 <= nx < w and 0 <= ny < h:
                ni = ny * w + nx
                if candidate[ni] and not mask[ni]:
                    mask[ni] = 1
                    q.append((nx, ny))

    # Fill all interior holes (bright pink petals, firefly dots inside bushes)
    fill_interior_holes(mask, w, h, max_area=None)

    # Prune tiny 1-2px isolated protrusions on the upper boundary
    pruned = bytearray(mask)
    for y in range(1, h - 1):
        row = y * w
        for x in range(w):
            idx = row + x
            if not mask[idx]:
                continue
            neighbors = 0
            for dx, dy in NEIGHBORS_8:
                nx, ny = x + dx, y + dy
                if 0 <= nx < w and 0 <= ny < h and mask[ny * w + nx]:
                    neighbors += 1
            if neighbors < 2:
                pruned[idx] = 0

    fill_interior_holes(pruned, w, h, max_area=None)
    return pruned


def build_ruins_mask(
    pixels: list[tuple[int, int, int]], roses_mask: bytearray, w: int, h: int
) -> bytearray:
    y_min = int(0.20 * h)
    y_purple_min = int(0.31 * h)
    y_arch_lit_min = int(0.24 * h)
    x_arch_lit_min = int(0.62 * w)
    y_mtn_min = int(0.43 * h)
    y_seed_min = int(0.58 * h)

    candidate = bytearray(w * h)
    for y in range(y_min, h):
        row = y * w
        for x in range(w):
            idx = row + x
            if roses_mask[idx]:
                continue
            r, g, b = pixels[idx]
            hh, s, v = colorsys.rgb_to_hsv(r / 255.0, g / 255.0, b / 255.0)
            deg = hh * 360.0

            dark = v < 0.45
            ivy = 70.0 <= deg <= 245.0 and v < 0.62
            purple = y >= y_purple_min and 244.0 <= deg <= 324.0 and v <= 0.62
            warm_stone = (
                x >= x_arch_lit_min
                and y >= y_arch_lit_min
                and r < 238
                and v < 0.80
                and not (18.0 <= deg <= 52.0 and v > 0.82)
            )
            mountain = (
                y >= y_mtn_min
                and 5.0 <= deg <= 23.5
                and s >= 0.54
                and b < 96
                and not (r > 246 and g > 135)
            )
            if dark or ivy or purple or warm_stone or mountain:
                candidate[idx] = 1

    # Keep only 8-connected components touching roses_mask or y >= 0.58 * H
    mask = bytearray(w * h)
    q: deque[tuple[int, int]] = deque()
    for y in range(y_min, h):
        row = y * w
        for x in range(w):
            idx = row + x
            if not candidate[idx] or mask[idx]:
                continue
            touches_base = y >= y_seed_min
            if not touches_base:
                for dx, dy in NEIGHBORS_8:
                    nx, ny = x + dx, y + dy
                    if 0 <= nx < w and 0 <= ny < h and roses_mask[ny * w + nx]:
                        touches_base = True
                        break
            if touches_base:
                mask[idx] = 1
                q.append((x, y))

    while q:
        x, y = q.popleft()
        for dx, dy in NEIGHBORS_8:
            nx, ny = x + dx, y + dy
            if 0 <= nx < w and 0 <= ny < h:
                ni = ny * w + nx
                if candidate[ni] and not mask[ni]:
                    mask[ni] = 1
                    q.append((nx, ny))

    # Fill only tiny interior pinholes inside stone/foliage
    fill_interior_holes(mask, w, h, max_area=14)
    return mask


def dithered_twilight_color(x: int, y: int, top_y: int, h: int) -> tuple[int, int, int]:
    span = max(1, h - 1 - top_y)
    t = max(0.0, min(1.0, (y - top_y) / span))
    scaled = t * (len(TWILIGHT_BANDS) - 1)
    idx = int(scaled)
    frac = scaled - idx
    if idx >= len(TWILIGHT_BANDS) - 1:
        return TWILIGHT_BANDS[-1]
    threshold = BAYER_4[y & 3][x & 3]
    return TWILIGHT_BANDS[idx + 1] if frac > threshold else TWILIGHT_BANDS[idx]


def save_roses_layer(
    pixels: list[tuple[int, int, int]], roses_mask: bytearray, w: int, h: int, out_path: Path
) -> Image.Image:
    out = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    rgba = [(0, 0, 0, 0)] * (w * h)
    for y in range(h):
        row = y * w
        for x in range(w):
            idx = row + x
            if not roses_mask[idx]:
                continue
            r, g, b = pixels[idx]
            is_top_edge = y > 0 and not roses_mask[(y - 1) * w + x]
            alpha = 255
            if is_top_edge:
                alpha = 210
                # Despill purple fringe from adjacent distant hills
                if b > g + 20 and r > g + 20:
                    r = min(r, g + 16)
                    b = min(b, g + 18)
            rgba[idx] = (r, g, b, alpha)
    out.putdata(rgba)
    out.save(out_path, optimize=True)
    return out


def fill_lower_bush_holes(
    ruins_mask: bytearray, roses_mask: bytearray, w: int, h: int
) -> bytearray:
    """Return a mask of enclosed holes (or small holes) located strictly in the bush zone."""
    y_bush_zone = int(0.52 * h)
    combined = bytearray(w * h)
    for i in range(w * h):
        if ruins_mask[i] or roses_mask[i]:
            combined[i] = 1

    outside = bytearray(w * h)
    q: deque[tuple[int, int]] = deque()
    for x in range(w):
        if not combined[x]:
            outside[x] = 1
            q.append((x, 0))
    while q:
        x, y = q.popleft()
        for dx, dy in NEIGHBORS_4:
            nx, ny = x + dx, y + dy
            if 0 <= nx < w and 0 <= ny < h:
                ni = ny * w + nx
                if not combined[ni] and not outside[ni]:
                    outside[ni] = 1
                    q.append((nx, ny))

    hole_fill = bytearray(w * h)
    visited = bytearray(w * h)
    for y in range(y_bush_zone, h):
        row = y * w
        for x in range(w):
            idx = row + x
            if combined[idx] or outside[idx] or visited[idx]:
                continue
            comp: list[int] = [idx]
            min_y = y
            visited[idx] = 1
            cq: deque[tuple[int, int]] = deque([(x, y)])
            while cq:
                cx, cy = cq.popleft()
                if cy < min_y:
                    min_y = cy
                for dx, dy in NEIGHBORS_4:
                    nx, ny = cx + dx, cy + dy
                    if 0 <= nx < w and 0 <= ny < h:
                        ni = ny * w + nx
                        if not combined[ni] and not outside[ni] and not visited[ni]:
                            visited[ni] = 1
                            comp.append(ni)
                            cq.append((nx, ny))
            # Lower bush holes (fireflies, petals, shadow gaps) sit entirely below gazebo/arch openings
            if min_y >= y_bush_zone:
                for ci in comp:
                    hole_fill[ci] = 1
    return hole_fill


def save_ruins_layer(
    pixels: list[tuple[int, int, int]],
    ruins_mask: bytearray,
    roses_mask: bytearray,
    w: int,
    h: int,
    out_path: Path,
) -> Image.Image:
    # Fill lower-bush enclosed holes cleanly with twilight gradient rather than leaving sky specks
    lower_holes = fill_lower_bush_holes(ruins_mask, roses_mask, w, h)

    # For each column, find the start of the occluded base zone
    col_fill_start = [h] * w
    for x in range(w):
        lowest_ruin = -1
        first_rose = h
        for y in range(h):
            idx = y * w + x
            if ruins_mask[idx]:
                lowest_ruin = y
            if roses_mask[idx] and first_rose == h:
                first_rose = y
        if first_rose < h:
            col_fill_start[x] = first_rose
        elif lowest_ruin >= 0:
            col_fill_start[x] = lowest_ruin

    out = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    rgba = [(0, 0, 0, 0)] * (w * h)
    for y in range(h):
        row = y * w
        for x in range(w):
            idx = row + x
            if y >= col_fill_start[x] or roses_mask[idx] or lower_holes[idx]:
                # Fill below the rose crest unconditionally so no isolated rings remain in the parallax base
                r, g, b = dithered_twilight_color(x, y, min(col_fill_start[x], int(0.55 * h)), h)
                rgba[idx] = (r, g, b, 255)
            elif ruins_mask[idx]:
                r, g, b = pixels[idx]
                rgba[idx] = (r, g, b, 255)
    out.putdata(rgba)
    out.save(out_path, optimize=True)
    return out


def verify_layers(ruins: Image.Image, roses: Image.Image) -> None:
    w, h = ruins.size
    ruin_px = ruins.load()
    rose_px = roses.load()

    # Top sky rows y=0..120 must be 100% transparent in both layers
    for y in range(121):
        for x in range(w):
            assert ruin_px[x, y][3] == 0, f"bg_ruins opaque at sky ({x}, {y}): {ruin_px[x, y]}"
            assert rose_px[x, y][3] == 0, f"bg_roses_layer opaque at sky ({x}, {y}): {rose_px[x, y]}"

    # Former pixel-art sun center must be transparent in both layers
    sun_x, sun_y = int(w * 0.5), int(h * 0.48)
    assert ruin_px[sun_x, sun_y][3] == 0, f"bg_ruins opaque at old sun ({sun_x}, {sun_y}): {ruin_px[sun_x, sun_y]}"
    assert rose_px[sun_x, sun_y][3] == 0, f"bg_roses_layer opaque at old sun ({sun_x}, {sun_y}): {rose_px[sun_x, sun_y]}"

    # Arch opening sample must be transparent in bg_ruins.png
    arch_x, arch_y = int(2360 / 2), int(600 / 2)
    assert ruin_px[arch_x, arch_y][3] == 0, (
        f"bg_ruins opaque inside arch opening ({arch_x}, {arch_y}): {ruin_px[arch_x, arch_y]}"
    )

    # Bottom row y=H-1 must be 100% opaque in both layers
    for x in range(w):
        assert ruin_px[x, h - 1][3] == 255, f"bg_ruins not opaque at bottom ({x}, {h - 1})"
        assert rose_px[x, h - 1][3] == 255, f"bg_roses_layer not opaque at bottom ({x}, {h - 1})"


def render_preview(ruins: Image.Image, roses: Image.Image, preview_path: Path) -> None:
    pw, ph = 800, 400
    preview_path.parent.mkdir(parents=True, exist_ok=True)
    canvas = Image.new("RGBA", (pw, ph), (0, 0, 0, 255))
    draw = ImageDraw.Draw(canvas, "RGBA")

    # Sky gradient (level 1 style)
    stops = [
        (0.0, (46, 16, 101)),
        (0.32, (134, 38, 120)),
        (0.58, (219, 84, 110)),
        (0.82, (249, 134, 82)),
        (1.0, (253, 198, 112)),
    ]
    for y in range(ph):
        t = y / (ph - 1)
        for i in range(len(stops) - 1):
            t0, c0 = stops[i]
            t1, c1 = stops[i + 1]
            if t0 <= t <= t1:
                k = (t - t0) / (t1 - t0)
                col = tuple(int(c0[c] + (c1[c] - c0[c]) * k) for c in range(3)) + (255,)
                draw.line([(0, y), (pw, y)], fill=col)
                break

    # Smooth non-pixel-art sun positioned behind the right stone arch to test openings
    sun_layer = Image.new("RGBA", (pw, ph), (0, 0, 0, 0))
    sd = ImageDraw.Draw(sun_layer, "RGBA")
    sx, sy = 590, 168
    for r in range(180, 0, -4):
        k = 1.0 - r / 180
        a = int(90 * (k ** 2.2))
        sd.ellipse([sx - r, sy - r, sx + r, sy + r], fill=(253, 186, 116, a))
    for r in range(72, 26, -2):
        k = 1.0 - (r - 26) / 46
        a = int(140 * (k ** 1.8))
        sd.ellipse([sx - r, sy - r, sx + r, sy + r], fill=(253, 224, 71, a))
    sd.ellipse([sx - 27, sy - 27, sx + 27, sy + 27], fill=(255, 251, 235, 255))
    canvas.alpha_composite(sun_layer)

    # Composite tiled ruins (0.20x) and shifted tiled roses (0.38x)
    tile_w = round(ph * ruins.width / ruins.height)
    ruins_scaled = ruins.resize((tile_w, ph), Image.Resampling.BILINEAR)
    roses_scaled = roses.resize((tile_w, ph), Image.Resampling.BILINEAR)
    for layer, scroll in ((ruins_scaled, 20), (roses_scaled, 120)):
        for ti in range(3):
            x = ti * tile_w - scroll
            tile = layer.transpose(Image.Transpose.FLIP_LEFT_RIGHT) if ti % 2 == 1 else layer
            canvas.alpha_composite(tile, (x, 0))

    canvas.convert("RGB").save(preview_path, optimize=True)


def main() -> None:
    parser = argparse.ArgumentParser(description="Extract parallax background layers.")
    parser.add_argument("--preview", type=Path, default=DEFAULT_PREVIEW)
    args = parser.parse_args()

    src = Image.open(SRC_PATH).convert("RGB").resize((W, H), Image.Resampling.LANCZOS)
    pixels = list(src.get_flattened_data())

    roses_mask = build_roses_mask(pixels, W, H)
    ruins_mask = build_ruins_mask(pixels, roses_mask, W, H)

    roses_img = save_roses_layer(pixels, roses_mask, W, H, ROSES_OUT)
    ruins_img = save_ruins_layer(pixels, ruins_mask, roses_mask, W, H, RUINS_OUT)

    verify_layers(ruins_img, roses_img)
    render_preview(ruins_img, roses_img, args.preview)

    rose_pct = sum(roses_mask) / (W * H) * 100
    ruin_pct = sum(ruins_mask) / (W * H) * 100
    print(f"OK: {RUINS_OUT.relative_to(ROOT)} ({ruin_pct:.1f}% ruins), "
          f"{ROSES_OUT.relative_to(ROOT)} ({rose_pct:.1f}% roses), "
          f"preview={args.preview}")


if __name__ == "__main__":
    main()
