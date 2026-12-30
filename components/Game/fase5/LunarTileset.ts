// components/Game/fase5/LunarTileset.ts

import type {
  LevelConfig,
  LunarDecorConfig,
  PlatformConfig,
} from "../types/game.types";
import { AssetManager } from "../engine/AssetManager";

export const TILESET_F5_SRC = "/sprites/fase5/tileset_f5.png";
export const TILESET_SCALE = 0.52;

interface TileRect {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Offset vertical (em px fonte) do topo do recorte até a superfície caminhável de grama/tábuas. */
  topOffset?: number;
}

const TILES: Record<string, TileRect> = {
  // Ilhas flutuantes
  island_sm: { x: 94, y: 108, w: 104, h: 102, topOffset: 17 },
  island_md: { x: 269, y: 96, w: 225, h: 164, topOffset: 22 },
  island_lg: { x: 569, y: 36, w: 384, h: 236, topOffset: 9 },
  // Rampas
  ramp_up: { x: 1253, y: 64, w: 195, h: 188, topOffset: 7 },
  ramp_down: { x: 1476, y: 64, w: 192, h: 188, topOffset: 7 },
  // Blocos sólidos 9-slice / completos
  block_a: { x: 60, y: 285, w: 192, h: 213, topOffset: 10 },
  block_b: { x: 293, y: 285, w: 194, h: 213, topOffset: 14 },
  block_c: { x: 533, y: 312, w: 195, h: 186, topOffset: 4 },
  // Lajes e beiradas
  ledge_short: { x: 779, y: 436, w: 190, h: 60, topOffset: 2 },
  ledge_med: { x: 1264, y: 297, w: 194, h: 78, topOffset: 4 },
  ledge_long: { x: 1494, y: 311, w: 322, h: 65, topOffset: 3 },
  ledge_flower: { x: 1264, y: 406, w: 196, h: 98, topOffset: 28 },
  ledge_grass: { x: 1509, y: 410, w: 194, h: 89, topOffset: 14 },
  overhang: { x: 1030, y: 298, w: 194, h: 200, topOffset: 7 },
  // Partes modulares 9-slice (extraídas de block_c e grade de pedra sólida)
  ns_top_cap: { x: 533, y: 312, w: 195, h: 66, topOffset: 4 },
  ns_stone_fill: { x: 62, y: 562, w: 58, h: 58 },
  // Ponte pênsil completa (exclui as pedras inferiores abaixo da ponte)
  bridge_left: { x: 1329, y: 585, w: 187, h: 229, topOffset: 58 },
  bridge_mid: { x: 1516, y: 598, w: 228, h: 94, topOffset: 45 },
  bridge_right: { x: 1744, y: 585, w: 196, h: 229, topOffset: 58 },
  // Portal final em arco de caverna
  cave_portal: { x: 740, y: 572, w: 519, h: 332 },
  // Decorações e cachoeiras
  waterfall_wide: { x: 1684, y: 928, w: 256, h: 135 },
  waterfall_narrow: { x: 1544, y: 942, w: 47, h: 121 },
  mushrooms: { x: 887, y: 1027, w: 44, h: 37 },
  bush_small: { x: 885, y: 937, w: 109, h: 65 },
  stalagmites: { x: 752, y: 932, w: 60, h: 69 },
  roots: { x: 1002, y: 1018, w: 54, h: 48 },
  stepping_stones: { x: 1136, y: 954, w: 102, h: 42 },
};

export class LunarTileset {
  private static platformCache = new Map<string, HTMLCanvasElement>();

  /** Limpa cache (útil ao trocar resolução/fase). */
  static clearCache() {
    this.platformCache.clear();
  }

  /** Renderiza plataformas 100% recortadas de tileset_f5.png (zero plataformas procedurais). */
  static drawPlatform(
    ctx: CanvasRenderingContext2D,
    plat: PlatformConfig,
    rs: number
  ) {
    const atlas = AssetManager.getRawImage(TILESET_F5_SRC);
    if (!atlas) return;

    const kind = plat.tileKind ?? "nine_slice";
    const key = `${kind}|${plat.x}|${plat.y}|${plat.w}|${plat.h}|${rs}`;
    let cached = this.platformCache.get(key);

    const padX = 24;
    const padTop = 36;
    const padBottom = 110;

    if (!cached) {
      cached = document.createElement("canvas");
      cached.width = Math.ceil((plat.w + padX * 2) * rs);
      cached.height = Math.ceil((plat.h + padTop + padBottom) * rs);
      const c = cached.getContext("2d")!;
      c.scale(rs, rs);
      c.translate(padX, padTop);
      c.imageSmoothingEnabled = false;

      if (kind === "nine_slice") {
        this.bakeNineSlice(c, atlas, plat.w, plat.h);
      } else if (kind === "bridge") {
        this.bakeBridge(c, atlas, plat.w);
      } else if (kind === "ramp_up" || kind === "ramp_down") {
        const rect = TILES[kind];
        const capTop = -Math.round((TILES.ns_top_cap.topOffset ?? 4) * TILESET_SCALE);
        const drawTop = capTop;
        const drawH = Math.round(plat.h * (rect.h / 83));
        c.drawImage(
          atlas,
          rect.x,
          rect.y,
          rect.w,
          rect.h,
          -2,
          drawTop,
          plat.w + 4,
          drawH
        );
      } else {
        const rect = TILES[kind] ?? TILES.ledge_med;
        const drawTop = -Math.round((rect.topOffset ?? 0) * TILESET_SCALE);
        const drawH = Math.round(rect.h * TILESET_SCALE);
        c.drawImage(
          atlas,
          rect.x,
          rect.y,
          rect.w,
          rect.h,
          0,
          drawTop,
          plat.w,
          drawH
        );
      }

      this.platformCache.set(key, cached);
    }

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(
      cached,
      Math.round(plat.x - padX),
      Math.round(plat.y - padTop),
      cached.width / rs,
      cached.height / rs
    );
    ctx.restore();
  }

  private static bakeNineSlice(
    c: CanvasRenderingContext2D,
    atlas: HTMLImageElement,
    w: number,
    h: number
  ) {
    const cap = TILES.ns_top_cap;
    const fill = TILES.ns_stone_fill;
    const capTop = -Math.round((cap.topOffset ?? 0) * TILESET_SCALE);
    const capH = Math.round(cap.h * TILESET_SCALE);
    const capSideSrc = 28;
    const capSideDst = Math.round(capSideSrc * TILESET_SCALE);
    const stoneSize = Math.round(fill.w * TILESET_SCALE);

    // Base índigo sólida atrás apenas do miolo de pedra para evitar microfrestas entre blocos repetidos
    if (h > capH - 12) {
      c.fillStyle = "#1d1b3d";
      c.fillRect(3, capH - 12, Math.max(0, w - 6), Math.max(0, h - (capH - 12)));
    }

    // Corpo inferior em blocos de pedra reais do tileset
    const startY = Math.max(0, capH - 14);
    for (let yy = startY; yy < h; yy += stoneSize) {
      const dh = Math.min(stoneSize, h - yy);
      const sh = Math.max(1, Math.round((dh / stoneSize) * fill.h));
      for (let xx = 2; xx < w - 2; xx += stoneSize) {
        const dw = Math.min(stoneSize, w - 2 - xx);
        const sw = Math.max(1, Math.round((dw / stoneSize) * fill.w));
        c.drawImage(atlas, fill.x, fill.y, sw, sh, xx, yy, dw, dh);
      }
    }

    // Faixa superior com grama bioluminescente e borda de pedra magenta
    const midSrcW = cap.w - capSideSrc * 2;
    const midTileW = Math.round(midSrcW * TILESET_SCALE);
    c.drawImage(atlas, cap.x, cap.y, capSideSrc, cap.h, 0, capTop, capSideDst, capH);
    const midEnd = w - capSideDst;
    for (let xx = capSideDst; xx < midEnd; xx += midTileW) {
      const dw = Math.min(midTileW, midEnd - xx);
      const sw = Math.max(1, Math.round((dw / midTileW) * midSrcW));
      c.drawImage(atlas, cap.x + capSideSrc, cap.y, sw, cap.h, xx, capTop, dw, capH);
    }
    c.drawImage(
      atlas,
      cap.x + cap.w - capSideSrc,
      cap.y,
      capSideSrc,
      cap.h,
      w - capSideDst,
      capTop,
      capSideDst,
      capH
    );
  }

  private static bakeBridge(
    c: CanvasRenderingContext2D,
    atlas: HTMLImageElement,
    w: number
  ) {
    const bl = TILES.bridge_left;
    const bm = TILES.bridge_mid;
    const br = TILES.bridge_right;
    const blW = Math.round(bl.w * TILESET_SCALE);
    const blH = Math.round(bl.h * TILESET_SCALE);
    const brW = Math.round(br.w * TILESET_SCALE);
    const brH = Math.round(br.h * TILESET_SCALE);
    const bmW = Math.round(bm.w * TILESET_SCALE);
    const bmH = Math.round(bm.h * TILESET_SCALE);
    const blY = -Math.round((bl.topOffset ?? 0) * TILESET_SCALE);
    const bmY = -Math.round((bm.topOffset ?? 0) * TILESET_SCALE);
    const brY = -Math.round((br.topOffset ?? 0) * TILESET_SCALE);

    // Parte central de cordas/tábuas (repete se a ponte for mais larga)
    const spanStart = blW - 4;
    const spanEnd = Math.max(spanStart + 20, w - brW + 4);
    for (let xx = spanStart; xx < spanEnd; xx += bmW) {
      const dw = Math.min(bmW, spanEnd - xx);
      const sw = Math.max(1, Math.round((dw / bmW) * bm.w));
      c.drawImage(atlas, bm.x, bm.y, sw, bm.h, xx, bmY, dw, bmH);
    }

    // Pilares/penhascos laterais
    c.drawImage(atlas, bl.x, bl.y, bl.w, bl.h, 0, blY, blW, blH);
    c.drawImage(atlas, br.x, br.y, br.w, br.h, w - brW, brY, brW, brH);
  }

  /** Renderiza decorações recortadas do tileset (cachoeiras, cogumelos, estalagmites, raízes). */
  static drawDecors(
    ctx: CanvasRenderingContext2D,
    decors: LunarDecorConfig[] | undefined,
    left: number,
    right: number,
    time: number,
    rs: number
  ) {
    if (!decors || decors.length === 0) return;
    const atlas = AssetManager.getRawImage(TILESET_F5_SRC);
    if (!atlas) return;

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    for (const d of decors) {
      if (d.x < left - 180 || d.x > right + 180) continue;
      const rect = TILES[d.kind];
      if (!rect) continue;

      const dw = Math.round(rect.w * TILESET_SCALE);
      const baseH = Math.round(rect.h * TILESET_SCALE);
      const isWaterfall = d.kind === "waterfall_wide" || d.kind === "waterfall_narrow";
      const totalH = isWaterfall && d.h ? d.h : baseH;
      const dx = Math.round((d.x - dw / 2) * rs) / rs;
      const dy = Math.round((d.y - totalH) * rs) / rs;

      ctx.save();
      if (d.flip) {
        ctx.translate(dx + dw, dy);
        ctx.scale(-1, 1);
      } else {
        ctx.translate(dx, dy);
      }

      if (isWaterfall && totalH > baseH) {
        // Parte superior da queda d'água + extensão vertical repetida + espuma na base
        const topSrcH = 42;
        const botSrcH = 26;
        const midSrcH = rect.h - topSrcH - botSrcH;
        const topDstH = Math.round(topSrcH * TILESET_SCALE);
        const botDstH = Math.round(botSrcH * TILESET_SCALE);
        const midDstH = Math.max(8, Math.round(midSrcH * TILESET_SCALE));
        ctx.drawImage(atlas, rect.x, rect.y, rect.w, topSrcH, 0, 0, dw, topDstH);
        for (let yy = topDstH; yy < totalH - botDstH; yy += midDstH) {
          const sliceH = Math.min(midDstH, totalH - botDstH - yy);
          const srcH = Math.max(1, Math.round((sliceH / midDstH) * midSrcH));
          ctx.drawImage(atlas, rect.x, rect.y + topSrcH, rect.w, srcH, 0, yy, dw, sliceH);
        }
        ctx.drawImage(
          atlas,
          rect.x,
          rect.y + rect.h - botSrcH,
          rect.w,
          botSrcH,
          0,
          totalH - botDstH,
          dw,
          botDstH
        );
        // Brilho sutil de espuma animada na base
        ctx.globalAlpha = 0.25 + 0.15 * Math.sin(time * 5 + d.x * 0.05);
        ctx.fillStyle = "#e0f2fe";
        ctx.fillRect(Math.round(dw * 0.18), totalH - 8, Math.round(dw * 0.64), 2);
        ctx.globalAlpha = 1;
      } else {
        ctx.drawImage(atlas, rect.x, rect.y, rect.w, rect.h, 0, 0, dw, baseH);
      }
      ctx.restore();
    }
    ctx.restore();
  }

  /** Reservado para futura fase de boss (não renderizado na Fase 5 atual). */
  static drawCavePortal(
    ctx: CanvasRenderingContext2D,
    level: LevelConfig,
    unlocked: boolean,
    time: number,
    rs: number
  ) {
    const goal = level.goal;
    const centerX = Math.floor(goal.x + goal.w / 2);
    const bottomY = Math.floor(goal.y + goal.h);
    const atlas = AssetManager.getRawImage(TILESET_F5_SRC);

    if (atlas) {
      const rect = TILES.cave_portal;
      const dw = Math.round(rect.w * TILESET_SCALE);
      const dh = Math.round(rect.h * TILESET_SCALE);
      const dx = Math.round((centerX - dw / 2) * rs) / rs;
      const dy = Math.round((bottomY - dh + 16) * rs) / rs;

      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.globalAlpha = unlocked ? 1 : 0.88;
      ctx.drawImage(atlas, rect.x, rect.y, rect.w, rect.h, dx, dy, dw, dh);
      ctx.restore();
    }

    // Brilho lunar no interior do arco quando desbloqueado
    if (unlocked) {
      const pulse = 44 + Math.sin(time * 3.2) * 5;
      const glow = ctx.createRadialGradient(
        centerX,
        bottomY - 38,
        6,
        centerX,
        bottomY - 38,
        pulse
      );
      glow.addColorStop(0, "rgba(253, 224, 71, 0.45)");
      glow.addColorStop(0.55, "rgba(196, 181, 253, 0.2)");
      glow.addColorStop(1, "rgba(196, 181, 253, 0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(centerX, bottomY - 38, pulse, 0, Math.PI * 2);
      ctx.fill();

      for (let i = 0; i < 6; i++) {
        const ph = time * 1.4 + i * 1.3;
        const sx = Math.round(centerX + Math.sin(ph) * 24);
        const sy = Math.round(bottomY - 14 - ((ph * 18) % 62));
        ctx.globalAlpha = 0.45 + 0.55 * Math.sin(ph * 2.5);
        ctx.fillStyle = "#fef08a";
        ctx.fillRect(sx - 1, sy, 3, 1);
        ctx.fillRect(sx, sy - 1, 1, 3);
      }
      ctx.globalAlpha = 1;
    }

    // Plaquinha translúcida indicando quantos corações faltam ou portal aberto
    const remaining = level.collectibles.filter((c) => !c.collected).length;
    const label = unlocked ? "✦ SANTUÁRIO ABERTO ✦" : `FALTAM ${remaining} ♥`;
    const ly = bottomY - 102 + Math.sin(time * 2.8) * 2;
    ctx.font = "bold 10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const tw = ctx.measureText(label).width + 16;
    ctx.fillStyle = "rgba(14, 12, 34, 0.82)";
    ctx.fillRect(Math.round(centerX - tw / 2), Math.round(ly - 10), Math.round(tw), 20);
    ctx.strokeStyle = unlocked ? "#fde047" : "#a78bfa";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(
      Math.round(centerX - tw / 2) + 0.5,
      Math.round(ly - 10) + 0.5,
      Math.round(tw) - 1,
      19
    );
    ctx.fillStyle = unlocked ? "#fde047" : "#ede9fe";
    ctx.fillText(label, centerX, ly + 0.5);
  }
}
