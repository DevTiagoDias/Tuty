// components/Game/engine/NordicRenderer.ts

import {
  CameraPickupConfig,
  DragonKind,
  LevelPropConfig,
  Rect,
} from "../types/game.types";
import { Player } from "../entities/Player";
import { DragonEnemy } from "../entities/DragonEnemy";
import {
  CameraFlash,
  FLASH_ACTIVE_DURATION,
  FLASH_HALF_HEIGHT_FAR,
  FLASH_HALF_HEIGHT_NEAR,
  FLASH_RANGE_X,
} from "../entities/CameraFlash";
import { AssetManager } from "./AssetManager";

const VIEW_W = 800;
const VIEW_H = 400;
const SKY_PIXEL = 2;

export const BG_BERK_VILLAGE_SRC = "/sprites/bg_berk_village.png";
export const BG_BERK_FG_SRC = "/sprites/bg_berk_fg.png";
export const PLAYER_CAMERA_SRC = "/sprites/player_camera_sheet.png";
export const DRAGON_NADDER_SRC = "/sprites/dragon_nadder_sheet.png";
export const DRAGON_FURY_SRC = "/sprites/dragon_fury_sheet.png";
export const BERK_WEAPONS_SRC = "/sprites/berk_weapons_sheet.png";
export const BERK_PROPS_SRC = "/sprites/berk_props_sheet.png";
export const BERK_CLIFF_TILES_SRC = "/sprites/berk_cliff_tiles.png";
export const BERK_BRIDGE_TILES_SRC = "/sprites/berk_bridge_tiles.png";

export const BERK_IMAGE_SRCS = [
  BG_BERK_VILLAGE_SRC,
  BG_BERK_FG_SRC,
  PLAYER_CAMERA_SRC,
  DRAGON_NADDER_SRC,
  DRAGON_FURY_SRC,
  BERK_WEAPONS_SRC,
  BERK_PROPS_SRC,
  BERK_CLIFF_TILES_SRC,
  BERK_BRIDGE_TILES_SRC,
];

const BAYER_4 = [
  [0 / 16, 8 / 16, 2 / 16, 10 / 16],
  [12 / 16, 4 / 16, 14 / 16, 6 / 16],
  [3 / 16, 11 / 16, 1 / 16, 9 / 16],
  [15 / 16, 7 / 16, 13 / 16, 5 / 16],
] as const;

export interface PolaroidParticle {
  x: number;
  y: number;
  vy: number;
  life: number;
  maxLife: number;
  kind: DragonKind;
}

export interface CombatRenderState {
  enemies: DragonEnemy[];
  cameraFlash: CameraFlash;
  shields: number;
  maxShields: number;
  cameraToastTimer: number;
  polaroids: PolaroidParticle[];
  hasCameraPickup?: boolean;
}

interface DawnMote {
  baseX: number;
  baseY: number;
  par: number;
  speed: number;
  phase: number;
  size: number;
  kind: "ember" | "mist";
  color: string;
}

interface CloudSpritePair {
  base: HTMLCanvasElement;
  rim: HTMLCanvasElement;
}

function hash(a: number, b = 0, c = 0): number {
  let h =
    Math.imul(a | 0, 374761393) +
    Math.imul(b | 0, 668265263) +
    Math.imul(c | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function mod(a: number, m: number): number {
  return ((a % m) + m) % m;
}

export class NordicRenderer {
  private static dawnSunFrames: HTMLCanvasElement[] | null = null;
  private static dawnCloudSprites: CloudSpritePair[] | null = null;
  private static midSilTile: HTMLCanvasElement | null = null;
  private static backMotes: DawnMote[] | null = null;
  private static frontMotes: DawnMote[] | null = null;

  private static platformCache = new Map<string, HTMLCanvasElement>();
  private static stripFrameCache = new Map<string, HTMLCanvasElement>();
  private static silhouetteCache = new WeakMap<
    HTMLCanvasElement,
    Map<string, HTMLCanvasElement>
  >();

  /* ================================================================ */
  /*  Utilitário de recorte crisp pixel-art para spritesheets          */
  /* ================================================================ */

  private static getStripFrame(
    src: string,
    frameIndex: number,
    totalFrames: number,
    targetPxH: number
  ): HTMLCanvasElement | null {
    const img = AssetManager.getRawImage(src);
    if (!img) return null;

    const dh = Math.max(1, Math.round(targetPxH));
    const key = `${src}|${frameIndex}|${totalFrames}|${dh}`;
    const cached = this.stripFrameCache.get(key);
    if (cached) return cached;

    const cellW = Math.round(img.naturalWidth / totalFrames);
    const cellH = img.naturalHeight;
    const dw = Math.max(1, Math.round(dh * (cellW / cellH)));

    const out = document.createElement("canvas");
    out.width = dw;
    out.height = dh;
    const octx = out.getContext("2d")!;
    octx.imageSmoothingEnabled = false;
    octx.drawImage(img, frameIndex * cellW, 0, cellW, cellH, 0, 0, dw, dh);

    this.stripFrameCache.set(key, out);
    return out;
  }

  private static getTintedSilhouette(
    baked: HTMLCanvasElement,
    color: string
  ): HTMLCanvasElement {
    let byColor = this.silhouetteCache.get(baked);
    if (!byColor) {
      byColor = new Map();
      this.silhouetteCache.set(baked, byColor);
    }
    let sil = byColor.get(color);
    if (!sil) {
      sil = document.createElement("canvas");
      sil.width = baked.width;
      sil.height = baked.height;
      const s = sil.getContext("2d")!;
      s.imageSmoothingEnabled = false;
      s.drawImage(baked, 0, 0);
      s.globalCompositeOperation = "source-in";
      s.fillStyle = color;
      s.fillRect(0, 0, sil.width, sil.height);
      byColor.set(color, sil);
    }
    return sil;
  }

  private static drawStripFrame(
    ctx: CanvasRenderingContext2D,
    src: string,
    frameIndex: number,
    totalFrames: number,
    centerX: number,
    anchorY: number,
    targetH: number,
    rs: number,
    options: {
      flip?: boolean;
      align?: "bottom" | "center";
      whiteSilhouette?: boolean;
      outlineColor?: string;
      outlineAlpha?: number;
      alpha?: number;
      tilt?: number;
    } = {}
  ): boolean {
    const baked = this.getStripFrame(src, frameIndex, totalFrames, targetH * rs);
    if (!baked) return false;

    const w = baked.width / rs;
    const h = baked.height / rs;
    const oy = options.align === "center" ? -h / 2 : -h;

    ctx.save();
    if (options.alpha !== undefined) ctx.globalAlpha = options.alpha;
    ctx.translate(Math.round(centerX * rs) / rs, Math.round(anchorY * rs) / rs);
    if (options.flip) ctx.scale(-1, 1);
    if (options.tilt) ctx.rotate(options.tilt);
    ctx.imageSmoothingEnabled = false;

    if (options.whiteSilhouette) {
      const sil = this.getTintedSilhouette(baked, "#fffbeb");
      ctx.drawImage(sil, -w / 2, oy, w, h);
    } else {
      if (options.outlineColor) {
        const outline = this.getTintedSilhouette(baked, options.outlineColor);
        const baseAlpha = options.alpha ?? 1;
        const o = 1 / rs;
        ctx.globalAlpha = baseAlpha * (options.outlineAlpha ?? 0.45);
        for (const [ox, oyy] of [
          [-o, 0],
          [o, 0],
          [0, -o],
          [0, o],
        ]) {
          ctx.drawImage(outline, -w / 2 + ox, oy + oyy, w, h);
        }
        ctx.globalAlpha = baseAlpha;
      }
      ctx.drawImage(baked, -w / 2, oy, w, h);
    }

    ctx.restore();
    return true;
  }

  /* ================================================================ */
  /*  Ilha de Berk ao Amanhecer (Parallax Contínuo 16-bit)             */
  /* ================================================================ */

  static drawBackground(
    ctx: CanvasRenderingContext2D,
    camX: number,
    time: number,
    rs: number
  ) {
    // 0. Céu do amanhecer nórdico em faixas suaves (0.00x) + estrelas esmaecendo (0.02x)
    const sky = ctx.createLinearGradient(0, 0, 0, VIEW_H);
    sky.addColorStop(0, "#1d2a4d");
    sky.addColorStop(0.28, "#474d7a");
    sky.addColorStop(0.54, "#ad667c");
    sky.addColorStop(0.76, "#e89c68");
    sky.addColorStop(1, "#fde18d");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);

    const sunX = 480 - camX * 0.04;
    const sunY = 176;

    const starSpan = VIEW_W + 60;
    for (let i = 0; i < 24; i++) {
      const sx = mod(hash(i, 91) * starSpan - camX * 0.02, starSpan) - 30;
      const sy = 6 + hash(i, 92) * 80;
      const altFade = Math.max(0, 1 - sy / 88);
      const twinkle = 0.45 + 0.55 * Math.sin(time * (1.2 + hash(i, 93) * 1.8) + i * 2.1);
      const alpha = altFade * twinkle * 0.55;
      if (alpha <= 0.04) continue;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = "#fef9c3";
      ctx.fillRect(Math.round(sx), Math.round(sy), 2, 2);
    }
    ctx.globalAlpha = 1;

    // 1. Sol do amanhecer em pixel art (0.04x) — atrás do vale e falésias de Berk
    this.drawDawnSun(ctx, sunX, sunY, time);

    // 2. Nuvens assimétricas em pixel art iluminadas pelo sol nascente (0.08x e 0.13x)
    this.drawDawnClouds(ctx, camX, time, sunX, sunY);

    // 3. Aldeia de Berk em 16-bit contínuo (0.14x — sem espelhamento simétrico!)
    this.drawTiledLayer(ctx, BG_BERK_VILLAGE_SRC, camX * 0.14, rs);

    // 4. Névoa suave da manhã sobre o fiorde separando vila do primeiro plano
    const mist = ctx.createLinearGradient(0, 175, 0, 285);
    mist.addColorStop(0, "rgba(253, 224, 150, 0)");
    mist.addColorStop(0.5, "rgba(253, 200, 130, 0.09)");
    mist.addColorStop(1, "rgba(30, 58, 95, 0)");
    ctx.fillStyle = mist;
    ctx.fillRect(0, 175, VIEW_W, 110);

    ctx.save();
    ctx.globalCompositeOperation = "screen";
    const spill = ctx.createRadialGradient(sunX, sunY, 12, sunX, sunY, 135);
    spill.addColorStop(0, "rgba(254, 240, 138, 0.10)");
    spill.addColorStop(1, "rgba(251, 146, 60, 0)");
    ctx.fillStyle = spill;
    ctx.beginPath();
    ctx.arc(sunX, sunY, 135, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 5. Margem escura contínua em primeiro plano de Berk (0.30x)
    this.drawTiledLayer(ctx, BG_BERK_FG_SRC, camX * 0.3, rs);

    // 6. Véu suave embaixo para destacar plataformas, dragões e personagem
    const veil = ctx.createLinearGradient(0, 0, 0, VIEW_H);
    veil.addColorStop(0, "rgba(10, 18, 34, 0.02)");
    veil.addColorStop(0.62, "rgba(10, 18, 34, 0.12)");
    veil.addColorStop(1, "rgba(8, 14, 28, 0.28)");
    ctx.fillStyle = veil;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  }

  private static drawTiledLayer(
    ctx: CanvasRenderingContext2D,
    src: string,
    scroll: number,
    rs: number
  ) {
    const img = AssetManager.getRawImage(src);
    if (!img) return;
    const tileH = VIEW_H;
    const tileW = Math.round(VIEW_H * (img.naturalWidth / img.naturalHeight));

    const first = Math.floor(scroll / tileW);
    const count = Math.ceil(VIEW_W / tileW) + 2;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    for (let i = 0; i < count; i++) {
      const tileIndex = first + i;
      const x = Math.floor((tileIndex * tileW - scroll) * rs) / rs;
      ctx.drawImage(img, x, 0, tileW + 1, tileH);
    }
    ctx.restore();
  }

  private static getDawnSunFrames(): HTMLCanvasElement[] {
    if (this.dawnSunFrames) return this.dawnSunFrames;
    const artW = 190;
    const artH = 136;
    const cx = 95;
    const cy = 68;
    const frames: HTMLCanvasElement[] = [];

    for (let fi = 0; fi < 4; fi++) {
      const canvas = document.createElement("canvas");
      canvas.width = artW;
      canvas.height = artH;
      const c = canvas.getContext("2d")!;
      const img = c.createImageData(artW, artH);
      const data = img.data;

      const setPx = (px: number, py: number, r: number, g: number, b: number, a: number) => {
        if (px < 0 || px >= artW || py < 0 || py >= artH) return;
        const i = (py * artW + px) * 4;
        data[i] = r;
        data[i + 1] = g;
        data[i + 2] = b;
        data[i + 3] = a;
      };

      for (let py = 0; py < artH; py++) {
        const dy = py - cy;
        const row = BAYER_4[py & 3];
        for (let px = 0; px < artW; px++) {
          const dx = px - cx;
          const dist = Math.hypot(dx, dy);
          const bayer = row[px & 3];

          if (dist > 14.8 && dist <= 62) {
            let g = Math.max(0, 1 - (dist - 14.5) / 47.5);
            const ray = Math.max(0, Math.cos(Math.atan2(dy, dx) * 8));
            g += 0.14 * Math.pow(ray, 3) * Math.max(0, 1 - dist / 60);
            const d = g + (bayer - 0.5) * 0.22;
            if (d > 0.72) setPx(px, py, 254, 243, 160, 215);
            else if (d > 0.48) setPx(px, py, 253, 214, 112, 160);
            else if (d > 0.26) setPx(px, py, 247, 162, 102, 105);
            else if (d > 0.11) setPx(px, py, 204, 112, 130, 58);
          }

          if (Math.abs(dy) <= 22 && py % 3 === 0 && dist > 14.8) {
            const halfSpan = Math.round(48 * Math.exp(-(dy * dy) / 220));
            const adx = Math.abs(dx);
            if (adx <= halfSpan - 6) {
              setPx(px, py, 254, 236, 152, Math.abs(dy) <= 10 ? 185 : 135);
            } else {
              const shimmer = ((fi + Math.abs(dy)) % 4) - 1;
              if (adx >= halfSpan - 3 + shimmer && adx <= halfSpan - 1 + shimmer) {
                setPx(px, py, 255, 248, 200, 175);
              }
            }
          }

          if (dist <= 14.8) {
            if (dist < 11.4) setPx(px, py, 255, 255, 246, 255);
            else if (dist < 13.4) {
              const bevel = (dist - 11.4) / 2.0;
              if (bevel > bayer) setPx(px, py, 254, 240, 138, 255);
              else setPx(px, py, 255, 255, 246, 255);
            } else setPx(px, py, 253, 212, 82, 255);
          }
        }
      }

      c.putImageData(img, 0, 0);
      frames.push(canvas);
    }

    this.dawnSunFrames = frames;
    return frames;
  }

  private static drawDawnSun(
    ctx: CanvasRenderingContext2D,
    sunX: number,
    sunY: number,
    time: number
  ) {
    const glow = ctx.createRadialGradient(sunX, sunY, 20, sunX, sunY, 220);
    glow.addColorStop(0, "rgba(254, 240, 138, 0.28)");
    glow.addColorStop(0.5, "rgba(251, 146, 60, 0.12)");
    glow.addColorStop(1, "rgba(244, 114, 182, 0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(sunX, sunY, 220, 0, Math.PI * 2);
    ctx.fill();

    const frames = this.getDawnSunFrames();
    const frame = frames[Math.floor(time * 2.5) % frames.length];
    const dw = frame.width * SKY_PIXEL;
    const dh = frame.height * SKY_PIXEL;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(frame, Math.round(sunX - dw / 2), Math.round(sunY - dh / 2), dw, dh);
    ctx.restore();
  }

  private static getDawnClouds(): CloudSpritePair[] {
    if (this.dawnCloudSprites) return this.dawnCloudSprites;
    const sprites: CloudSpritePair[] = [];

    for (let v = 0; v < 5; v++) {
      const artW = 84 + Math.floor(hash(v + 400, 1) * 30);
      const artH = 30 + Math.floor(hash(v + 400, 2) * 10);
      const peakT = v % 2 === 0 ? 0.34 : 0.66;
      const litDirX = v % 2 === 0 ? 0.45 : -0.45;
      const puffCount = 6 + Math.floor(hash(v + 400, 3) * 3);

      const puffs: { cx: number; cy: number; rx: number; ry: number }[] = [];
      for (let p = 0; p < puffCount; p++) {
        const tP = p / (puffCount - 1);
        const env = Math.max(0.24, Math.exp(-Math.pow(tP - peakT, 2) / 0.16));
        puffs.push({
          cx: 12 + tP * (artW - 24) + (hash(v + 400, p + 10) - 0.5) * 5,
          cy: artH * 0.62 - env * (artH * 0.18) + (hash(v + 400, p + 40) - 0.5) * 4,
          rx: 6 + env * 7.5 + hash(v + 400, p + 20) * 3,
          ry: 3.6 + env * 6.8 + hash(v + 400, p + 30) * 2,
        });
      }

      const tailSide = v % 2 === 0 ? 1 : -1;
      puffs.push({
        cx: tailSide > 0 ? artW - 14 : 14,
        cy: artH * 0.62,
        rx: 10,
        ry: 2.2,
      });

      const inside = new Uint8Array(artW * artH);
      for (let py = 0; py < artH; py++) {
        for (let px = 0; px < artW; px++) {
          for (const pf of puffs) {
            const nx = (px - pf.cx) / pf.rx;
            const ny = (py - pf.cy) / pf.ry;
            if (nx * nx + ny * ny <= 1) {
              inside[py * artW + px] = 1;
              break;
            }
          }
        }
      }

      const baseCanvas = document.createElement("canvas");
      baseCanvas.width = artW;
      baseCanvas.height = artH;
      const bctx = baseCanvas.getContext("2d")!;
      const bimg = bctx.createImageData(artW, artH);
      const bdata = bimg.data;

      const rimCanvas = document.createElement("canvas");
      rimCanvas.width = artW;
      rimCanvas.height = artH;
      const rctx = rimCanvas.getContext("2d")!;
      const rimg = rctx.createImageData(artW, artH);
      const rdata = rimg.data;

      for (let py = 0; py < artH; py++) {
        const bayerRow = BAYER_4[py & 3];
        for (let px = 0; px < artW; px++) {
          const cell = py * artW + px;
          if (!inside[cell]) continue;
          const isEdge =
            px === 0 ||
            px === artW - 1 ||
            py === 0 ||
            py === artH - 1 ||
            !inside[cell - 1] ||
            !inside[cell + 1] ||
            !inside[cell - artW] ||
            !inside[cell + artW];

          let sumNx = 0;
          let sumNy = 0;
          let sumW = 0;
          for (const pf of puffs) {
            const nx = (px - pf.cx) / pf.rx;
            const ny = (py - pf.cy) / pf.ry;
            const d2 = nx * nx + ny * ny;
            if (d2 <= 1) {
              const w = Math.max(0.05, 1 - d2);
              sumNx += nx * w;
              sumNy += ny * w;
              sumW += w;
            }
          }
          const avgNx = sumW > 0 ? sumNx / sumW : 0;
          const avgNy = sumW > 0 ? sumNy / sumW : 0;
          const shade = Math.max(
            0,
            Math.min(1, 0.46 + avgNx * litDirX * 0.25 + avgNy * 0.42 - (py / artH - 0.5) * 0.06)
          );
          const d = shade + (bayerRow[px & 3] - 0.5) * 0.16;
          const idx = cell * 4;

          if (d < 0.36) {
            bdata[idx] = 68;
            bdata[idx + 1] = 82;
            bdata[idx + 2] = 124;
            bdata[idx + 3] = isEdge ? 140 : 190;
          } else if (d < 0.58) {
            bdata[idx] = 148;
            bdata[idx + 1] = 104;
            bdata[idx + 2] = 132;
            bdata[idx + 3] = isEdge ? 150 : 196;
          } else if (d < 0.76) {
            bdata[idx] = 224;
            bdata[idx + 1] = 144;
            bdata[idx + 2] = 120;
            bdata[idx + 3] = isEdge ? 165 : 206;
          } else {
            bdata[idx] = 252;
            bdata[idx + 1] = 200;
            bdata[idx + 2] = 138;
            bdata[idx + 3] = isEdge ? 185 : 218;
          }

          if (d >= 0.72 && (isEdge || d >= 0.82)) {
            rdata[idx] = 254;
            rdata[idx + 1] = 240;
            rdata[idx + 2] = 166;
            rdata[idx + 3] = isEdge ? 220 : 150;
          }
        }
      }

      bctx.putImageData(bimg, 0, 0);
      rctx.putImageData(rimg, 0, 0);
      sprites.push({ base: baseCanvas, rim: rimCanvas });
    }

    this.dawnCloudSprites = sprites;
    return sprites;
  }

  private static drawDawnClouds(
    ctx: CanvasRenderingContext2D,
    camX: number,
    time: number,
    sunX: number,
    sunY: number
  ) {
    const sprites = this.getDawnClouds();
    const layers = [
      { count: 4, par: 0.08, drift: 2.0, yMin: 18, yMax: 84, alpha: 0.58, span: VIEW_W + 340, seed: 80 },
      { count: 3, par: 0.13, drift: 3.4, yMin: 46, yMax: 112, alpha: 0.68, span: VIEW_W + 380, seed: 140 },
    ];

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    for (const layer of layers) {
      const scroll = camX * layer.par + time * layer.drift;
      for (let i = 0; i < layer.count; i++) {
        const pair = sprites[(i + (layer.seed === 140 ? 2 : 0)) % sprites.length];
        const dw = pair.base.width * SKY_PIXEL;
        const dh = pair.base.height * SKY_PIXEL;
        const cx = mod(i * (layer.span / layer.count) + hash(layer.seed + i, 1) * 70 - scroll, layer.span) - 160;
        const cy = layer.yMin + hash(layer.seed + i, 2) * (layer.yMax - layer.yMin);
        const dx = Math.round(cx - dw / 2);
        const dy = Math.round(cy - dh / 2);
        const warmth = Math.max(0.15, Math.min(1, 1 - Math.hypot(cx - sunX, (cy - sunY) * 1.4) / 380));

        ctx.globalAlpha = layer.alpha;
        ctx.drawImage(pair.base, dx, dy, dw, dh);
        if (warmth > 0.22) {
          ctx.globalAlpha = layer.alpha * warmth * 0.55;
          ctx.drawImage(pair.rim, dx, dy, dw, dh);
        }
      }
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  /* ================================================================ */
  /*  Primeiro plano escuro nos abismos (0.55x)                        */
  /* ================================================================ */

  private static getMidSilTile(): HTMLCanvasElement {
    if (this.midSilTile) return this.midSilTile;
    const w = 480;
    const h = 64;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const c = canvas.getContext("2d")!;

    for (let i = 0; i < 9; i++) {
      const cx = i * 54 + 22 + Math.round((hash(i, 31) - 0.5) * 14);
      const treeH = 34 + Math.floor(hash(i, 32) * 26);
      const tiers = 4;
      for (let t = 0; t < tiers; t++) {
        const k = t / tiers;
        const y0 = Math.round((h - treeH + k * (treeH * 0.72)) / 2) * 2;
        const maxHalf = Math.round((5 + k * 11) / 2) * 2;
        for (let yy = 0; yy < 14; yy += 2) {
          const hw = Math.max(2, Math.round((yy / 14) * maxHalf));
          c.fillStyle = t === 0 ? "#18293a" : "#0b1422";
          c.fillRect(cx - hw, y0 + yy, hw * 2, 2);
        }
      }
    }

    this.midSilTile = canvas;
    return canvas;
  }

  static drawMidground(ctx: CanvasRenderingContext2D, camX: number) {
    const tile = this.getMidSilTile();
    const tw = tile.width;
    const scroll = camX * 0.55;
    const first = Math.floor(scroll / tw);
    const count = Math.ceil(VIEW_W / tw) + 2;
    ctx.save();
    ctx.globalAlpha = 0.85;
    ctx.imageSmoothingEnabled = false;
    for (let i = 0; i < count; i++) {
      ctx.drawImage(tile, Math.floor((first + i) * tw - scroll), VIEW_H - tile.height + 6);
    }
    ctx.restore();
  }

  /* ================================================================ */
  /*  Brasas do amanhecer e névoa costeira                             */
  /* ================================================================ */

  private static makeMotes(count: number, front: boolean): DawnMote[] {
    return Array.from({ length: count }, (_, i) => {
      const seed = front ? i + 250 : i + 20;
      const ember = i % 3 !== 0;
      return {
        baseX: hash(seed, 1) * 1400,
        baseY: hash(seed, 2) * VIEW_H,
        par: front ? 1.25 + hash(seed, 3) * 0.4 : 0.25 + hash(seed, 3) * 0.65,
        speed: front ? 0.8 + hash(seed, 4) * 0.6 : 0.4 + hash(seed, 4) * 0.7,
        phase: hash(seed, 5) * Math.PI * 2,
        size: ember ? 2 : 2,
        kind: ember ? "ember" : "mist",
        color: ember ? (i % 2 === 0 ? "#fbbf24" : "#fb923c") : "#e0f2fe",
      };
    });
  }

  static drawAmbientSnow(
    ctx: CanvasRenderingContext2D,
    camX: number,
    time: number,
    front: boolean
  ) {
    const list = front
      ? (this.frontMotes ?? (this.frontMotes = this.makeMotes(10, true)))
      : (this.backMotes ?? (this.backMotes = this.makeMotes(26, false)));
    const span = VIEW_W + 60;

    for (const m of list) {
      if (m.kind === "ember") {
        const x =
          mod(m.baseX - camX * m.par + Math.sin(time * 0.9 + m.phase) * 16, span) - 30;
        const y = mod(m.baseY - time * (12 + m.speed * 16), VIEW_H + 20) - 10;
        const tw = 0.4 + 0.6 * (0.5 + 0.5 * Math.sin(time * 3.1 + m.phase));
        ctx.globalAlpha = tw * (front ? 0.7 : 0.85);
        ctx.fillStyle = m.color;
        ctx.fillRect(Math.round(x), Math.round(y), m.size, m.size);
      } else {
        const x = mod(m.baseX - camX * m.par - time * (8 + m.speed * 8), span) - 30;
        const y = m.baseY + Math.sin(time * 1.1 + m.phase) * 8;
        ctx.globalAlpha = front ? 0.25 : 0.35;
        ctx.fillStyle = m.color;
        ctx.fillRect(Math.round(x), Math.round(y), 3, 2);
      }
    }
    ctx.globalAlpha = 1;
  }

  /* ================================================================ */
  /*  Terreno de Berk (Falésias musgosas & Pontes Vikings de Madeira)  */
  /* ================================================================ */

  private static readonly PLAT_PAD = { x: 6, top: 14, bottom: 26 };

  static drawPlatform(
    ctx: CanvasRenderingContext2D,
    plat: Rect,
    rs: number,
    hashFn: (a: number, b?: number, c?: number) => number,
    worldWidth = 2800
  ) {
    const isThickCliff = plat.h >= 36;
    const isExtremity = plat.x <= 0 || plat.x + plat.w >= worldWidth;
    const cliffImg = isThickCliff
      ? AssetManager.getRawImage(BERK_CLIFF_TILES_SRC)
      : null;
    const bridgeImg = AssetManager.getRawImage(BERK_BRIDGE_TILES_SRC);

    // Incluir estado de carregamento e isExtremity na chave para nunca travar no fallback
    const ready = isThickCliff
      ? `${cliffImg ? 1 : 0}${bridgeImg ? 1 : 0}`
      : `${bridgeImg ? 1 : 0}`;
    const key = `berk3|${plat.x}|${plat.y}|${plat.w}|${plat.h}|${isExtremity ? 1 : 0}|${rs}|${ready}`;
    let bmp = this.platformCache.get(key);

    if (!bmp) {
      const pad = this.PLAT_PAD;
      const w = Math.floor(plat.w);
      const h = Math.floor(plat.h);
      const seed = Math.floor(plat.x * 7 + plat.y * 13);
      const T = 32; // 32px lógicos = 1 art pixel por pixel lógico
      const srcT = 64; // cada tile no PNG 2x NEAREST tem 64x64px físicos

      bmp = document.createElement("canvas");
      bmp.width = Math.ceil((w + pad.x * 2) * rs);
      bmp.height = Math.ceil((h + pad.top + pad.bottom) * rs);
      const c = bmp.getContext("2d")!;
      c.scale(rs, rs);
      c.translate(pad.x, pad.top);
      c.imageSmoothingEnabled = false;

      if (isThickCliff && isExtremity) {
        // Caso 1: Extremidades apoiadas no chão (plataformas inicial e final)
        c.fillStyle = "rgba(15, 15, 43, 0.36)";
        c.fillRect(3, 5, w, h);

        if (cliffImg) {
          // Corpo de pedra roxo-amanhecer (tile 3)
          c.save();
          c.beginPath();
          c.rect(0, 20, w, Math.max(0, h - 20));
          c.clip();
          for (let yy = 20; yy < h; yy += T) {
            for (let xx = 0; xx < w; xx += T) {
              c.drawImage(cliffImg, 3 * srcT, 0, srcT, srcT, xx, yy, T, T);
            }
          }
          const deepGrad = c.createLinearGradient(0, 24, 0, h);
          deepGrad.addColorStop(0, "rgba(28, 24, 43, 0)");
          deepGrad.addColorStop(1, "rgba(28, 24, 43, 0.55)");
          c.fillStyle = deepGrad;
          c.fillRect(0, 20, w, Math.max(0, h - 20));
          c.restore();

          c.fillStyle = "#241524";
          c.fillRect(0, 20, 1, Math.max(0, h - 20));
          c.fillRect(w - 1, 20, 1, Math.max(0, h - 20));
          c.fillRect(0, h - 1, w, 1);

          // Topo modular com musgo da Fase 1 (tiles 0, 1 e 2)
          c.drawImage(cliffImg, 0 * srcT, 0, srcT, srcT, 0, -4, T, T);
          const midEnd = w - T;
          if (midEnd > T) {
            c.save();
            c.beginPath();
            c.rect(T, -4, midEnd - T, T);
            c.clip();
            for (let xx = T; xx < midEnd; xx += T) {
              c.drawImage(cliffImg, 1 * srcT, 0, srcT, srcT, xx, -4, T, T);
            }
            c.restore();
          }
          c.drawImage(cliffImg, 2 * srcT, 0, srcT, srcT, w - T, -4, T, T);

          // Filete quente do amanhecer na quina superior esquerda
          c.fillStyle = "rgba(199, 138, 101, 0.45)";
          c.fillRect(1, 0, Math.min(w - 2, 24), 1);

          // Vinhas leves da Fase 1
          if (bridgeImg) {
            const vineCount = Math.max(1, Math.floor(w / 110));
            for (let i = 0; i < vineCount; i++) {
              const vx = Math.floor(18 + hashFn(seed, i, 31) * Math.max(10, w - 58));
              const vy = 6 + Math.floor(hashFn(seed, i, 32) * Math.min(12, Math.max(1, h - 26)));
              c.drawImage(bridgeImg, 3 * srcT, 0, srcT, srcT, vx, vy, T, T);
            }
          }
        } else {
          c.fillStyle = "#302945";
          c.fillRect(0, 0, w, h);
          c.fillStyle = "#2f8a4a";
          c.fillRect(0, 0, w, 6);
          c.strokeStyle = "#241524";
          c.lineWidth = 1;
          c.strokeRect(0.5, 0.5, w - 1, h - 1);
        }
      } else if (isThickCliff) {
        // Caso 2: Laje/rochedo leve (~28–36px de espessura) com pilares finos de madeira viking
        // 1) Pilares finos de sustentação atrás da laje (fundo respira ~85% por baixo)
        const pillarPositions =
          w >= 96 ? [24, w - 32] : [Math.max(4, Math.floor(w / 2) - 4)];
        for (const px of pillarPositions) {
          const pw = 8;
          const py0 = 20;
          const ph = Math.max(0, h - py0);
          if (ph <= 0) continue;

          // Sombra lateral suave da estaca
          c.fillStyle = "rgba(15, 15, 43, 0.35)";
          c.fillRect(px + pw, py0, 2, ph);

          // Corpo da estaca (#241524 contorno, #4d2d36 meio, #825048 filete de luz)
          c.fillStyle = "#241524";
          c.fillRect(px, py0, pw, ph);
          c.fillStyle = "#4d2d36";
          c.fillRect(px + 1, py0, pw - 2, ph);
          c.fillStyle = "#825048";
          c.fillRect(px + 1, py0, 2, ph);

          // Veios sutis da madeira
          for (let yy = py0 + 10; yy < h - 8; yy += 14) {
            c.fillStyle = "#241524";
            c.fillRect(px + 4, yy, 1, 5);
          }

          // Pequena cinta de ferro roxo-escuro no topo sob o rochedo
          c.fillStyle = "#241524";
          c.fillRect(px, py0 + 6, pw, 5);
          c.fillStyle = "#302945";
          c.fillRect(px + 1, py0 + 7, pw - 2, 3);
          c.fillStyle = "#51466b";
          c.fillRect(px + 1, py0 + 7, pw - 2, 1);

          // Pequenas mãos-francesas diagonais (10px) encostando sob o rochedo
          for (let step = 0; step < 8; step++) {
            const dy = py0 + 10 - step;
            c.fillStyle = "#241524";
            c.fillRect(px - 1 - step, dy, 3, 2);
            c.fillRect(px + pw - 2 + step, dy, 3, 2);
            c.fillStyle = "#4d2d36";
            c.fillRect(px - step, dy, 1, 1);
            c.fillRect(px + pw - 1 + step, dy, 1, 1);
          }

          // Sombra vertical leve na base do pilar
          const footGrad = c.createLinearGradient(0, Math.max(py0, h - 22), 0, h);
          footGrad.addColorStop(0, "rgba(15, 15, 43, 0)");
          footGrad.addColorStop(1, "rgba(15, 15, 43, 0.45)");
          c.fillStyle = footGrad;
          c.fillRect(px, Math.max(py0, h - 22), pw, Math.min(22, ph));
        }

        // 2) Sombra projetada curta sob a laje (não tapa o fundo abaixo)
        c.fillStyle = "rgba(16, 10, 28, 0.36)";
        c.fillRect(4, 4, w - 8, 22);

        if (cliffImg) {
          // Faixa superior da laje (y = -4..20, recortada na junta de argamassa)
          c.save();
          c.beginPath();
          c.rect(0, -14, w, 34);
          c.clip();
          c.drawImage(cliffImg, 0 * srcT, 0, srcT, srcT, 0, -4, T, T);
          const midEnd = w - T;
          if (midEnd > T) {
            c.save();
            c.beginPath();
            c.rect(T, -14, midEnd - T, 34);
            c.clip();
            for (let xx = T; xx < midEnd; xx += T) {
              c.drawImage(cliffImg, 1 * srcT, 0, srcT, srcT, xx, -4, T, T);
            }
            c.restore();
          }
          c.drawImage(cliffImg, 2 * srcT, 0, srcT, srcT, w - T, -4, T, T);
          c.restore();

          // Base rochosa irregular / estalactites afinando embaixo (tiles 5 e 4 em y = 20)
          c.drawImage(cliffImg, 5 * srcT, 0, srcT, srcT, 0, 20, T, T);
          if (midEnd > T) {
            c.save();
            c.beginPath();
            c.rect(T, 20, midEnd - T, T);
            c.clip();
            for (let xx = T; xx < midEnd; xx += T) {
              c.drawImage(cliffImg, 4 * srcT, 0, srcT, srcT, xx, 20, T, T);
            }
            c.restore();
          }
          // Tile 5 espelhado horizontalmente para o canto direito
          c.save();
          c.translate(w, 20);
          c.scale(-1, 1);
          c.drawImage(cliffImg, 5 * srcT, 0, srcT, srcT, 0, 0, T, T);
          c.restore();

          // Filete quente do amanhecer na quina superior esquerda
          c.fillStyle = "rgba(199, 138, 101, 0.45)";
          c.fillRect(1, 0, Math.min(w - 2, 24), 1);

          // 1–2 vinhas leves da Fase 1 pendendo sob a laje
          if (bridgeImg) {
            const vineCount = w >= 190 ? 2 : 1;
            for (let i = 0; i < vineCount; i++) {
              const vx = Math.floor(28 + hashFn(seed, i, 35) * Math.max(10, w - 82));
              c.drawImage(bridgeImg, 3 * srcT, 0, srcT, srcT, vx, 14, T, T);
            }
          }
        } else {
          c.fillStyle = "#302945";
          c.fillRect(0, 0, w, 28);
          c.fillStyle = "#2f8a4a";
          c.fillRect(0, 0, w, 6);
          c.strokeStyle = "#241524";
          c.lineWidth = 1;
          c.strokeRect(0.5, 0.5, w - 1, 27);
        }
      } else {
        // Caso 3: Ponte modular suspensa de madeira viking (deck exato em y = 0..17)
        c.fillStyle = "rgba(16, 10, 28, 0.30)";
        c.fillRect(2, 5, w - 4, h);

        if (bridgeImg) {
          c.drawImage(bridgeImg, 0 * srcT, 0, srcT, srcT, 0, -4, T, T);
          const midEnd = w - T;
          if (midEnd > T) {
            c.save();
            c.beginPath();
            c.rect(T, -4, midEnd - T, T);
            c.clip();
            for (let xx = T; xx < midEnd; xx += T) {
              c.drawImage(bridgeImg, 1 * srcT, 0, srcT, srcT, xx, -4, T, T);
            }
            c.restore();
          }
          c.drawImage(bridgeImg, 2 * srcT, 0, srcT, srcT, w - T, -4, T, T);

          // Filete quente do amanhecer no topo esquerdo
          c.fillStyle = "rgba(199, 138, 101, 0.40)";
          c.fillRect(2, 1, Math.min(w - 4, 26), 1);

          // Vinhas/musgo leves da Fase 1 pendurados sob a ponte
          const detailCount = w >= 180 ? 2 : 1;
          for (let i = 0; i < detailCount; i++) {
            const vx = Math.floor(
              32 + hashFn(seed, i, 41) * Math.max(8, w - 92)
            );
            c.drawImage(bridgeImg, 3 * srcT, 0, srcT, srcT, vx, 17, T, T);
          }
        } else {
          c.fillStyle = "#4d2d36";
          c.fillRect(0, 0, w, h);
          c.strokeStyle = "#241524";
          c.lineWidth = 1;
          c.strokeRect(0.5, 0.5, w - 1, h - 1);
        }
      }

      this.platformCache.set(key, bmp);
    }

    const pad = this.PLAT_PAD;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(
      bmp,
      plat.x - pad.x,
      plat.y - pad.top,
      bmp.width / rs,
      bmp.height / rs
    );
    ctx.restore();
  }

  /* ================================================================ */
  /*  Armas Vikings 2D, Catapultas, Braseiros e Enraizamento no Solo   */
  /* ================================================================ */

  static drawProps(
    ctx: CanvasRenderingContext2D,
    props: LevelPropConfig[] | undefined,
    left: number,
    right: number,
    time: number,
    rs: number
  ) {
    if (!props || props.length === 0) return;

    for (const p of props) {
      if (p.x < left - 60 || p.x > right + 60) continue;
      const sc = p.scale ?? 1;

      // 1) Sombra de contato para assentar o objeto fisicamente na plataforma
      const shadowRx =
        p.kind === "catapult"
          ? 24 * sc
          : p.kind === "weapon_rack_axes" || p.kind === "weapon_rack_flails"
            ? 19 * sc
            : p.kind === "lantern_post"
              ? 9 * sc
              : 14 * sc;
      ctx.fillStyle = "rgba(10, 10, 20, 0.42)";
      ctx.beginPath();
      ctx.ellipse(
        Math.round(p.x),
        Math.round(p.y + 1),
        shadowRx,
        2.5,
        0,
        0,
        Math.PI * 2
      );
      ctx.fill();

      // 2) Reflexo quente de fogo sobre o piso sob braseiro/lanterna
      if (p.kind === "brazier" || p.kind === "lantern_post") {
        const pulse = 0.22 + Math.sin(time * 6 + p.x) * 0.05;
        const gx = p.kind === "lantern_post" ? p.x + (p.flip ? 8 : -8) : p.x;
        const gr = p.kind === "brazier" ? 26 : 18;
        const bounce = ctx.createRadialGradient(gx, p.y, 1, gx, p.y, gr);
        bounce.addColorStop(0, `rgba(251, 191, 36, ${pulse})`);
        bounce.addColorStop(1, "rgba(249, 115, 22, 0)");
        ctx.fillStyle = bounce;
        ctx.fillRect(Math.round(gx - gr), Math.round(p.y - 2), gr * 2, 6);
      }

      // 3) Sprite 2D ortográfico nítido assentado exatamente em p.y
      const anchorY = p.y + 2;
      switch (p.kind) {
        case "weapon_rack_axes":
          this.drawStripFrame(
            ctx,
            BERK_WEAPONS_SRC,
            0,
            4,
            p.x,
            anchorY,
            44 * sc,
            rs,
            { flip: p.flip }
          );
          break;
        case "weapon_rack_flails":
          this.drawStripFrame(
            ctx,
            BERK_WEAPONS_SRC,
            1,
            4,
            p.x,
            anchorY,
            44 * sc,
            rs,
            { flip: p.flip }
          );
          break;
        case "catapult":
          this.drawStripFrame(
            ctx,
            BERK_WEAPONS_SRC,
            2,
            4,
            p.x,
            anchorY,
            46 * sc,
            rs,
            { flip: p.flip }
          );
          break;
        case "brazier": {
          const glowR = 26 + Math.sin(time * 7 + p.x) * 3.5;
          const glow = ctx.createRadialGradient(
            p.x,
            p.y - 22,
            2,
            p.x,
            p.y - 22,
            glowR
          );
          glow.addColorStop(0, "rgba(251, 191, 36, 0.36)");
          glow.addColorStop(0.55, "rgba(249, 115, 22, 0.14)");
          glow.addColorStop(1, "rgba(249, 115, 22, 0)");
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(p.x, p.y - 22, glowR, 0, Math.PI * 2);
          ctx.fill();

          this.drawStripFrame(
            ctx,
            BERK_WEAPONS_SRC,
            3,
            4,
            p.x,
            anchorY,
            40 * sc,
            rs,
            { flip: p.flip }
          );
          ctx.fillStyle = "#fde68a";
          for (let i = 0; i < 2; i++) {
            const ph = (time * 1.4 + i * 0.55 + p.x * 0.01) % 1;
            ctx.globalAlpha = 1 - ph;
            ctx.fillRect(
              Math.round(p.x + Math.sin(time * 5 + i * 2) * 4),
              Math.round(p.y - 28 - ph * 18),
              2,
              2
            );
          }
          ctx.globalAlpha = 1;
          break;
        }
        case "rune_pedestal": {
          const glow = ctx.createRadialGradient(
            p.x,
            p.y - 18,
            2,
            p.x,
            p.y - 18,
            22
          );
          glow.addColorStop(0, "rgba(94, 234, 212, 0.28)");
          glow.addColorStop(1, "rgba(94, 234, 212, 0)");
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(p.x, p.y - 18, 22, 0, Math.PI * 2);
          ctx.fill();

          this.drawStripFrame(
            ctx,
            BERK_PROPS_SRC,
            1,
            4,
            p.x,
            anchorY,
            44 * sc,
            rs,
            { flip: p.flip }
          );
          break;
        }
        case "lantern_post": {
          const glowR = 24 + Math.sin(time * 4 + p.x) * 2.5;
          const lX = p.x + (p.flip ? 8 : -8);
          const lY = p.y - 28;
          const glow = ctx.createRadialGradient(lX, lY, 2, lX, lY, glowR);
          glow.addColorStop(0, "rgba(253, 224, 71, 0.36)");
          glow.addColorStop(0.55, "rgba(249, 115, 22, 0.14)");
          glow.addColorStop(1, "rgba(249, 115, 22, 0)");
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(lX, lY, glowR, 0, Math.PI * 2);
          ctx.fill();

          this.drawStripFrame(
            ctx,
            BERK_PROPS_SRC,
            2,
            4,
            p.x,
            anchorY,
            54 * sc,
            rs,
            { flip: p.flip }
          );
          break;
        }
      }

      // 4) Tufo de musgo/grama sobre os 2-3px inferiores para enraizar o objeto no chão!
      const tuftOff = (hash(p.x, 7, 1) - 0.5) * 14;
      const tuftScale = p.kind === "catapult" ? 56 : 48;
      this.drawStripFrame(
        ctx,
        BERK_PROPS_SRC,
        3,
        4,
        p.x + tuftOff,
        p.y + 4,
        tuftScale,
        rs,
        { flip: hash(p.x, 9, 2) > 0.5 }
      );
    }
  }

  /* ================================================================ */
  /*  Câmera Vintage Flutuante no Pedestal                             */
  /* ================================================================ */

  static drawCameraPickup(
    ctx: CanvasRenderingContext2D,
    pickup: CameraPickupConfig | undefined,
    time: number,
    rs: number
  ) {
    if (!pickup || pickup.collected) return;

    const floatY = Math.sin(time * 3.2) * 3.5;
    const cx = pickup.x;
    const cy = pickup.y + floatY;

    const r = 26 + Math.sin(time * 4) * 3.5;
    const glow = ctx.createRadialGradient(cx, cy, 4, cx, cy, r);
    glow.addColorStop(0, "rgba(253, 224, 71, 0.52)");
    glow.addColorStop(0.55, "rgba(94, 234, 212, 0.25)");
    glow.addColorStop(1, "rgba(94, 234, 212, 0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    // Câmera vintage em 16-bit (berk_props_sheet quadro 0)
    const drawn = this.drawStripFrame(
      ctx,
      BERK_PROPS_SRC,
      0,
      4,
      cx,
      cy,
      38,
      rs,
      { align: "center" }
    );
    if (!drawn) {
      ctx.fillStyle = "#e2e8f0";
      ctx.fillRect(Math.round(cx - 10), Math.round(cy - 7), 20, 14);
    }

    ctx.fillStyle = "#fde68a";
    for (let i = 0; i < 3; i++) {
      const a = time * 2.1 + (i * Math.PI * 2) / 3;
      const sx = Math.round(cx + Math.cos(a) * 18);
      const sy = Math.round(cy + Math.sin(a) * 10);
      ctx.fillRect(sx - 1, sy, 3, 1);
      ctx.fillRect(sx, sy - 1, 1, 3);
    }

    const label = "📷 PEGAR CÂMERA";
    ctx.font = "bold 10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const tw = ctx.measureText(label).width + 14;
    const ly = pickup.y - 28 + floatY * 0.6;
    ctx.fillStyle = "rgba(12, 20, 38, 0.88)";
    this.roundRect(ctx, cx - tw / 2, ly - 9, tw, 18, 9);
    ctx.fill();
    ctx.strokeStyle = "#fde047";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = "#fef08a";
    ctx.fillText(label, cx, ly + 0.5);
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
  }

  /* ================================================================ */
  /*  Dragões 16-bit Fiéis às Referências (Nader Mortal & Fúria)       */
  /* ================================================================ */

  static drawDragons(
    ctx: CanvasRenderingContext2D,
    enemies: DragonEnemy[],
    left: number,
    right: number,
    time: number,
    rs: number
  ) {
    for (const enemy of enemies) {
      if (enemy.state === "gone") continue;
      if (enemy.x + enemy.w < left || enemy.x > right) continue;

      const isGroundDragon =
        enemy.kind === "deadly_nadder" || enemy.kind === "terrible_terror";
      const cx = enemy.x + enemy.w / 2;
      const cy = enemy.y + enemy.h / 2;
      const isFlashing = enemy.hitFlashTimer > 0;
      const alpha =
        enemy.state === "fleeing" ? Math.max(0, 1 - enemy.fleeTimer / 1.4) : 1;

      if (enemy.state !== "fleeing") {
        ctx.fillStyle = "rgba(8, 10, 20, 0.42)";
        ctx.beginPath();
        ctx.ellipse(
          Math.round(cx),
          Math.round(enemy.y + enemy.h + 1),
          isGroundDragon ? 20 : 22,
          2.8,
          0,
          0,
          Math.PI * 2
        );
        ctx.fill();
      }

      if (isGroundDragon) {
        let frameIdx = 0;
        let tilt = 0;
        if (enemy.state === "fleeing") {
          frameIdx = Math.floor(enemy.animTimer * 12) % 2 === 0 ? 2 : 3;
          tilt = -0.14;
        } else if (enemy.state === "stunned") {
          frameIdx = 2;
        } else if (Math.abs(enemy.vx) > 95) {
          frameIdx = Math.floor(enemy.animTimer * 10) % 3;
        } else {
          frameIdx = Math.floor(enemy.animTimer * 6.5) % 2;
        }

        const drawn = this.drawStripFrame(
          ctx,
          DRAGON_NADDER_SRC,
          frameIdx,
          4,
          cx,
          enemy.y + enemy.h + 2,
          60,
          rs,
          {
            flip: enemy.facing === "left",
            align: "bottom",
            whiteSilhouette: isFlashing,
            outlineColor: "#fde68a",
            outlineAlpha: 0.16,
            alpha,
            tilt,
          }
        );
        if (!drawn) {
          ctx.fillStyle = "#0ea5e9";
          ctx.fillRect(enemy.x, enemy.y, enemy.w, enemy.h);
        }
      } else {
        const wingCycle = [0, 1, 2, 1];
        let frameIdx = 0;
        let tilt = 0;
        if (enemy.state === "stunned") {
          frameIdx = 3;
          tilt = Math.sin(enemy.animTimer * 8) * 0.08;
        } else if (enemy.state === "fleeing") {
          frameIdx = wingCycle[Math.floor(enemy.animTimer * 13) % wingCycle.length];
          tilt = -0.22;
        } else {
          frameIdx = wingCycle[Math.floor(enemy.animTimer * 8) % wingCycle.length];
        }

        const drawn = this.drawStripFrame(
          ctx,
          DRAGON_FURY_SRC,
          frameIdx,
          4,
          cx,
          cy,
          64,
          rs,
          {
            flip: enemy.facing === "left",
            align: "center",
            whiteSilhouette: isFlashing,
            outlineColor: "#e2e8f0",
            outlineAlpha: 0.36,
            alpha,
            tilt,
          }
        );
        if (!drawn) {
          ctx.fillStyle = "#0f172a";
          ctx.fillRect(enemy.x, enemy.y, enemy.w, enemy.h);
        }
      }

      if (enemy.state === "stunned") {
        ctx.fillStyle = "#fde047";
        for (let i = 0; i < 3; i++) {
          const a = time * 5.2 + (i * Math.PI * 2) / 3;
          const sx = Math.round(cx + Math.cos(a) * 22);
          const sy = Math.round(enemy.y - 12 + Math.sin(a) * 5);
          ctx.fillRect(sx - 2, sy, 5, 1);
          ctx.fillRect(sx, sy - 2, 1, 5);
        }
      }
    }
  }

  /* ================================================================ */
  /*  Personagem Animada Segurando a Câmera & Pose de Tirar Foto       */
  /* ================================================================ */

  private static pickCameraPlayerFrame(
    player: Player,
    combat: CombatRenderState
  ): number {
    if (combat.cameraFlash.shootPoseTimer > 0) return 7;
    if (!player.isGrounded) {
      return player.vy < 60 ? 5 : 6;
    }
    if (Math.abs(player.vx) > 15) {
      return 1 + (Math.floor(player.animTimer * 1.15) % 4);
    }
    return 0;
  }

  static drawPlayerCameraGhosts(
    ctx: CanvasRenderingContext2D,
    player: Player,
    combat: CombatRenderState,
    rs: number
  ): boolean {
    if (!player.ghosts || player.ghosts.length === 0) return true;
    const frameIdx = this.pickCameraPlayerFrame(player, combat);
    const baked = this.getStripFrame(PLAYER_CAMERA_SRC, frameIdx, 8, 64 * rs);
    if (!baked) return false;

    const sil = this.getTintedSilhouette(baked, "#fbbf24");
    const w = baked.width / rs;
    const h = baked.height / rs;

    for (const g of player.ghosts) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, g.alpha) * 0.45;
      ctx.translate(
        Math.round((g.x + player.w / 2) * rs) / rs,
        Math.round((g.y + player.h + 3) * rs) / rs
      );
      ctx.scale(g.facing === "left" ? -1 : 1, 1);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(sil, -w / 2, -h, w, h);
      ctx.restore();
    }
    return true;
  }

  static drawPlayerWithCamera(
    ctx: CanvasRenderingContext2D,
    player: Player,
    combat: CombatRenderState,
    rs: number,
    time: number
  ): boolean {
    const frameIdx = this.pickCameraPlayerFrame(player, combat);
    const baked = this.getStripFrame(PLAYER_CAMERA_SRC, frameIdx, 8, 64 * rs);
    if (!baked) return false;

    const w = baked.width / rs;
    const h = baked.height / rs;

    ctx.save();
    if (player.invulnTimer > 0 && Math.floor(time * 16) % 2 === 0) {
      ctx.globalAlpha = 0.45;
    }
    ctx.translate(
      Math.round((player.x + player.w / 2) * rs) / rs,
      Math.round((player.y + player.h + 3) * rs) / rs
    );
    ctx.scale(
      (player.facing === "left" ? -1 : 1) * (player.scaleX ?? 1),
      player.scaleY ?? 1
    );
    ctx.imageSmoothingEnabled = false;

    const outline = this.getTintedSilhouette(baked, "#ffe4e6");
    const o = 1 / rs;
    const baseAlpha = ctx.globalAlpha;
    ctx.globalAlpha = baseAlpha * 0.5;
    for (const [ox, oy] of [
      [-o, 0],
      [o, 0],
      [0, -o],
      [0, o],
    ]) {
      ctx.drawImage(outline, -w / 2 + ox, -h + oy, w, h);
    }
    ctx.globalAlpha = baseAlpha;
    ctx.drawImage(baked, -w / 2, -h, w, h);
    ctx.restore();
    return true;
  }

  /* ================================================================ */
  /*  Cone de Luz do Flash e Polaroids (SEM ícone flutuante antigo!)   */
  /* ================================================================ */

  static drawPlayerCameraAndFlash(
    ctx: CanvasRenderingContext2D,
    _player: Player,
    combat: CombatRenderState,
    _rs: number
  ) {
    void _player;
    void _rs;
    const burst = combat.cameraFlash.lastBurst;
    if (combat.cameraFlash.burstTimer > 0 && burst) {
      const k = combat.cameraFlash.burstTimer / FLASH_ACTIVE_DURATION;
      const dir = burst.facing === "right" ? 1 : -1;

      ctx.save();
      ctx.globalCompositeOperation = "screen";

      const starR = 16 + k * 16;
      ctx.fillStyle = `rgba(255, 251, 235, ${0.88 * k})`;
      ctx.fillRect(
        Math.round(burst.x - starR),
        Math.round(burst.y - 2),
        Math.round(starR * 2),
        4
      );
      ctx.fillRect(
        Math.round(burst.x - 2),
        Math.round(burst.y - starR),
        4,
        Math.round(starR * 2)
      );

      const step = 4;
      for (let dist = 0; dist <= FLASH_RANGE_X; dist += step) {
        const t = dist / FLASH_RANGE_X;
        const halfH =
          FLASH_HALF_HEIGHT_NEAR +
          t * (FLASH_HALF_HEIGHT_FAR - FLASH_HALF_HEIGHT_NEAR);
        const fade = (1 - t * 0.85) * k;
        const x = Math.round(burst.x + dist * dir - (dir < 0 ? step : 0));

        ctx.fillStyle = `rgba(254, 249, 195, ${0.44 * fade})`;
        ctx.fillRect(
          x,
          Math.round(burst.y - halfH * 0.6),
          step,
          Math.round(halfH * 1.2)
        );

        ctx.fillStyle = `rgba(94, 234, 212, ${0.20 * fade})`;
        ctx.fillRect(x, Math.round(burst.y - halfH), step, Math.round(halfH * 2));
      }

      ctx.restore();
    }

    for (const p of combat.polaroids) {
      const alpha = Math.min(1, p.life / (p.maxLife * 0.45));
      const x = Math.round(p.x - 7);
      const y = Math.round(p.y - 8);
      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.fillStyle = "#f8fafc";
      ctx.fillRect(x, y, 14, 16);
      ctx.fillStyle = "#0f172a";
      ctx.fillRect(x + 2, y + 2, 10, 9);
      ctx.fillStyle = p.kind === "night_fury" ? "#5eead4" : "#fbbf24";
      ctx.fillRect(x + 5, y + 5, 4, 3);
      ctx.fillStyle = "#f43f5e";
      ctx.fillRect(x + 6, y + 12, 2, 2);
      ctx.restore();
    }
  }

  /* ================================================================ */
  /*  Flash na Tela, HUD de Escudos/Câmera e Aviso                     */
  /* ================================================================ */

  static drawScreenFlashAndCombatHUD(
    ctx: CanvasRenderingContext2D,
    combat: CombatRenderState
  ) {
    if (combat.cameraFlash.burstTimer > 0) {
      const k = combat.cameraFlash.burstTimer / FLASH_ACTIVE_DURATION;
      ctx.fillStyle = `rgba(255, 251, 235, ${0.14 * k})`;
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    }

    if (combat.maxShields > 0) {
      const sx = 114;
      const sy = 12;
      const sw = 20 + combat.maxShields * 20;
      ctx.fillStyle = "rgba(12, 20, 38, 0.78)";
      this.roundRect(ctx, sx, sy, sw, 34, 12);
      ctx.fill();
      ctx.strokeStyle = "rgba(251, 191, 36, 0.65)";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      for (let i = 0; i < combat.maxShields; i++) {
        const px = sx + 12 + i * 20;
        const py = sy + 11;
        const active = i < combat.shields;
        ctx.fillStyle = active ? "#ef4444" : "#1e293b";
        ctx.fillRect(px + 2, py, 8, 12);
        ctx.fillRect(px, py + 2, 12, 8);
        if (active) {
          ctx.fillStyle = "#e2e8f0";
          ctx.fillRect(px + 6, py + 2, 4, 4);
          ctx.fillRect(px + 2, py + 6, 4, 4);
          ctx.fillStyle = "#fbbf24";
          ctx.fillRect(px + 4, py + 4, 4, 4);
        } else {
          ctx.strokeStyle = "#475569";
          ctx.lineWidth = 1;
          ctx.strokeRect(px + 1, py + 1, 10, 10);
        }
      }
    }

    const showCamera = combat.hasCameraPickup || combat.cameraFlash.hasCamera;
    if (showCamera) {
      const cx = combat.maxShields > 0 ? 114 + 20 + combat.maxShields * 20 + 8 : 114;
      const cy = 12;
      const ready = combat.cameraFlash.isReady();
      const hasCam = combat.cameraFlash.hasCamera;
      const cw = hasCam ? 96 : 56;

      ctx.fillStyle = "rgba(12, 20, 38, 0.78)";
      this.roundRect(ctx, cx, cy, cw, 34, 12);
      ctx.fill();
      ctx.strokeStyle = !hasCam
        ? "rgba(148, 163, 184, 0.45)"
        : ready
          ? "rgba(253, 224, 71, 0.9)"
          : "rgba(94, 234, 212, 0.55)";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.font = "bold 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      if (!hasCam) {
        ctx.fillStyle = "#94a3b8";
        ctx.fillText("📷 —", cx + 10, cy + 17.5);
      } else if (ready) {
        ctx.fillStyle = "#fde047";
        ctx.fillText("📷 PRONTO", cx + 10, cy + 17.5);
      } else {
        ctx.fillStyle = "#99f6e4";
        ctx.fillText("📷", cx + 10, cy + 17.5);
        const pct = combat.cameraFlash.cooldownProgress();
        ctx.fillStyle = "rgba(255, 255, 255, 0.16)";
        ctx.fillRect(cx + 30, cy + 14, 54, 6);
        ctx.fillStyle = "#5eead4";
        ctx.fillRect(cx + 30, cy + 14, Math.round(54 * pct), 6);
      }
      ctx.textBaseline = "alphabetic";
    }

    if (combat.cameraToastTimer > 0) {
      const a = Math.min(
        1,
        combat.cameraToastTimer / 0.6,
        (3.4 - combat.cameraToastTimer) / 0.25 + 0.01
      );
      const text = "📷 Câmera equipada! Use FLASH [F] nos dragões ✨";
      ctx.font = "bold 12px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const tw = ctx.measureText(text).width + 28;
      const ty = 72 - (1 - a) * 8;
      ctx.globalAlpha = Math.max(0, a);
      ctx.fillStyle = "rgba(12, 20, 38, 0.90)";
      this.roundRect(ctx, VIEW_W / 2 - tw / 2, ty - 13, tw, 26, 13);
      ctx.fill();
      ctx.strokeStyle = "#fde047";
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = "#fef08a";
      ctx.fillText(text, VIEW_W / 2, ty + 0.5);
      ctx.globalAlpha = 1;
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
    }
  }

  private static roundRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number
  ) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }
}
