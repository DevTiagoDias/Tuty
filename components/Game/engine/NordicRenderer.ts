// components/Game/engine/NordicRenderer.ts

import {
  CameraPickupConfig,
  DragonKind,
  LevelPropConfig,
  NordicPropKind,
  PlatformConfig,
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

export const BG_BERK_VILLAGE_SRC = "/sprites/bg_berk_village.png";
export const BG_BERK_FG_SRC = "/sprites/bg_berk_fg.png";
export const PLAYER_CAMERA_SRC = "/sprites/player_camera_sheet.png";
export const DRAGON_NADDER_SRC = "/sprites/dragon_nadder_sheet.png";
export const DRAGON_FURY_SRC = "/sprites/dragon_fury_sheet.png";
export const BERK_PROPS_SRC = "/sprites/berk_props_sheet.png";

const STONE_TILESET_SRC = "/sprites/berk_stone_tileset.png";

const PROP_SRC_BY_KIND: Record<NordicPropKind, string> = {
  brazier_shield: "/sprites/viking_brazier_shield.png",
  weapon_rack: "/sprites/viking_weapon_rack.png",
  catapult: "/sprites/viking_catapult.png",
};

export const BERK_IMAGE_SRCS = [
  BG_BERK_VILLAGE_SRC,
  BG_BERK_FG_SRC,
  PLAYER_CAMERA_SRC,
  DRAGON_NADDER_SRC,
  DRAGON_FURY_SRC,
  BERK_PROPS_SRC,
  STONE_TILESET_SRC,
  PROP_SRC_BY_KIND.brazier_shield,
  PROP_SRC_BY_KIND.weapon_rack,
  PROP_SRC_BY_KIND.catapult,
];

const BERK = {
  outline: "#241524",
  stoneDark: "#1c182b",
  stoneMid: "#302945",
  stoneLight: "#51466b",
  rim: "#c78a65",
  woodDark: "#241524",
  woodMid: "#4d2d36",
  woodLight: "#825048",
  mossDark: "#183635",
  mossMid: "#366e4e",
  mossLight: "#7eb559",
} as const;

interface PropFootprint {
  bottomY: number;
  baseMinX: number;
  baseMaxX: number;
}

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
  private static backMotes: DawnMote[] | null = null;
  private static frontMotes: DawnMote[] | null = null;

  private static platformCache = new Map<string, HTMLCanvasElement>();
  private static propFootprints = new WeakMap<HTMLImageElement, PropFootprint>();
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
  /*  Ilha de Berk ao Amanhecer (PNGs em parallax + céu/sol/nuvens)    */
  /* ================================================================ */

  static drawBackground(
    ctx: CanvasRenderingContext2D,
    camX: number,
    time: number,
    rs: number
  ) {
    // 0. Céu do amanhecer nórdico em faixas suaves + estrelas sutis (0.02x)
    const sky = ctx.createLinearGradient(0, 0, 0, VIEW_H);
    sky.addColorStop(0, "#182342");
    sky.addColorStop(0.27, "#3c4470");
    sky.addColorStop(0.52, "#9d5c78");
    sky.addColorStop(0.76, "#e29564");
    sky.addColorStop(1, "#fce08b");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);

    const starSpan = VIEW_W + 60;
    for (let i = 0; i < 28; i++) {
      const sx = mod(hash(i, 91) * starSpan - camX * 0.02, starSpan) - 30;
      const sy = 6 + hash(i, 92) * 72;
      const altFade = Math.max(0, 1 - sy / 80);
      const twinkle = 0.45 + 0.55 * Math.sin(time * (1.2 + hash(i, 93) * 1.8) + i * 2.1);
      const alpha = altFade * twinkle * 0.58;
      if (alpha <= 0.05) continue;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = "#fef9c3";
      const sz = i % 3 === 0 ? 2 : 1;
      ctx.fillRect(Math.round(sx), Math.round(sy), sz, sz);
    }
    ctx.globalAlpha = 1;

    // 1. Sol do amanhecer em pixel art (0.02x)
    const sunX = Math.round(480 - camX * 0.02);
    const sunY = 168;
    this.drawDawnSun(ctx, sunX, sunY, time);

    // 2. Nuvens suaves em movimento (0.05x + deslocamento próprio constante)
    this.drawDawnClouds(ctx, camX, time, sunX, sunY);

    // 3. Base visual de Berk restaurada (PNG real bg_berk_village.png, 0.14x)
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

    // 5. Margem escura contínua em primeiro plano de Berk (PNG real bg_berk_fg.png, 0.30x)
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
    const artW = 240;
    const artH = 180;
    const cx = 120;
    const cy = 90;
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

          if (dist > 28 && dist <= 88) {
            let g = Math.max(0, 1 - (dist - 28) / 60);
            const ray = Math.max(0, Math.cos(Math.atan2(dy, dx) * 8));
            g += 0.14 * Math.pow(ray, 3) * Math.max(0, 1 - dist / 86);
            const d = g + (bayer - 0.5) * 0.2;
            if (d > 0.72) setPx(px, py, 254, 243, 160, 210);
            else if (d > 0.48) setPx(px, py, 253, 214, 112, 155);
            else if (d > 0.26) setPx(px, py, 247, 162, 102, 100);
            else if (d > 0.12) setPx(px, py, 204, 112, 130, 52);
          }

          if (Math.abs(dy) <= 34 && py % 4 === 0 && dist > 28) {
            const halfSpan = Math.round(78 * Math.exp(-(dy * dy) / 520));
            const adx = Math.abs(dx);
            if (adx <= halfSpan - 8) {
              setPx(px, py, 254, 236, 152, Math.abs(dy) <= 14 ? 175 : 120);
            } else {
              const shimmer = ((fi + Math.abs(dy)) % 4) - 1;
              if (adx >= halfSpan - 4 + shimmer && adx <= halfSpan - 1 + shimmer) {
                setPx(px, py, 255, 248, 200, 165);
              }
            }
          }

          if (dist <= 28) {
            if (dist < 22) setPx(px, py, 255, 255, 246, 255);
            else if (dist < 25.5) {
              const bevel = (dist - 22) / 3.5;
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
    const glow = ctx.createRadialGradient(sunX, sunY, 24, sunX, sunY, 210);
    glow.addColorStop(0, "rgba(254, 240, 138, 0.25)");
    glow.addColorStop(0.5, "rgba(251, 146, 60, 0.11)");
    glow.addColorStop(1, "rgba(244, 114, 182, 0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(sunX, sunY, 210, 0, Math.PI * 2);
    ctx.fill();

    const frames = this.getDawnSunFrames();
    const frame = frames[Math.floor(time * 2.5) % frames.length];
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(
      frame,
      Math.round(sunX - frame.width / 2),
      Math.round(sunY - frame.height / 2)
    );
    ctx.restore();
  }

  private static getDawnClouds(): CloudSpritePair[] {
    if (this.dawnCloudSprites) return this.dawnCloudSprites;
    const sprites: CloudSpritePair[] = [];

    for (let v = 0; v < 5; v++) {
      const artW = 136 + Math.floor(hash(v + 400, 1) * 48);
      const artH = 42 + Math.floor(hash(v + 400, 2) * 16);
      const peakT = v % 2 === 0 ? 0.34 : 0.66;
      const litDirX = v % 2 === 0 ? 0.45 : -0.45;
      const puffCount = 6 + Math.floor(hash(v + 400, 3) * 3);

      const puffs: { cx: number; cy: number; rx: number; ry: number }[] = [];
      for (let p = 0; p < puffCount; p++) {
        const tP = p / (puffCount - 1);
        const env = Math.max(0.24, Math.exp(-Math.pow(tP - peakT, 2) / 0.16));
        puffs.push({
          cx: 20 + tP * (artW - 40) + (hash(v + 400, p + 10) - 0.5) * 9,
          cy: artH * 0.62 - env * (artH * 0.2) + (hash(v + 400, p + 40) - 0.5) * 6,
          rx: 10 + env * 13 + hash(v + 400, p + 20) * 5,
          ry: 5.5 + env * 10 + hash(v + 400, p + 30) * 3.5,
        });
      }

      const tailSide = v % 2 === 0 ? 1 : -1;
      puffs.push({
        cx: tailSide > 0 ? artW - 22 : 22,
        cy: artH * 0.63,
        rx: 16,
        ry: 3.4,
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
            bdata[idx] = 66;
            bdata[idx + 1] = 80;
            bdata[idx + 2] = 122;
            bdata[idx + 3] = isEdge ? 130 : 185;
          } else if (d < 0.58) {
            bdata[idx] = 148;
            bdata[idx + 1] = 104;
            bdata[idx + 2] = 132;
            bdata[idx + 3] = isEdge ? 140 : 192;
          } else if (d < 0.76) {
            bdata[idx] = 224;
            bdata[idx + 1] = 144;
            bdata[idx + 2] = 120;
            bdata[idx + 3] = isEdge ? 155 : 204;
          } else {
            bdata[idx] = 252;
            bdata[idx + 1] = 200;
            bdata[idx + 2] = 138;
            bdata[idx + 3] = isEdge ? 175 : 216;
          }

          if (d >= 0.72 && (isEdge || d >= 0.82)) {
            rdata[idx] = 254;
            rdata[idx + 1] = 240;
            rdata[idx + 2] = 166;
            rdata[idx + 3] = isEdge ? 210 : 145;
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
    const span = VIEW_W + 320;
    const count = 6;
    const scroll = camX * 0.05 + time * 2.6;

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    for (let i = 0; i < count; i++) {
      const pair = sprites[i % sprites.length];
      const cx =
        mod(i * (span / count) + hash(220 + i, 1) * 58 - scroll, span) - 160;
      const cy = 20 + hash(220 + i, 2) * 92;
      const dx = Math.round(cx - pair.base.width / 2);
      const dy = Math.round(cy - pair.base.height / 2);
      const warmth = Math.max(
        0.18,
        Math.min(1, 1 - Math.hypot(cx - sunX, (cy - sunY) * 1.35) / 390)
      );

      ctx.globalAlpha = i % 2 === 0 ? 0.56 : 0.68;
      ctx.drawImage(pair.base, dx, dy);
      if (warmth > 0.24) {
        ctx.globalAlpha = 0.34 * warmth;
        ctx.drawImage(pair.rim, dx, dy);
      }
    }
    ctx.restore();
    ctx.globalAlpha = 1;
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
  /*  Plataformas Berk (Tilesets nativos 1:1 + fallback na paleta)     */
  /* ================================================================ */

  private static readonly PLAT_PAD = { x: 4, top: 8, bottom: 16 };

  static drawPlatform(
    ctx: CanvasRenderingContext2D,
    plat: PlatformConfig,
    rs: number,
    hashFn: (a: number, b?: number, c?: number) => number
  ) {
    const isBridge = plat.style === "bridge";
    const atlas = isBridge ? null : AssetManager.getRawImage(STONE_TILESET_SRC);
    const visualH = Math.min(Math.floor(plat.h), 18);
    const key = `berk|${plat.style ?? "stone"}|${atlas ? "t" : "f"}|${plat.x}|${plat.y}|${plat.w}|${visualH}|${rs}`;
    let bmp = this.platformCache.get(key);

    if (!bmp) {
      const pad = this.PLAT_PAD;
      const w = Math.floor(plat.w);
      const h = visualH;
      const seed = Math.floor(plat.x * 7 + plat.y * 13);

      bmp = document.createElement("canvas");
      bmp.width = Math.ceil((w + pad.x * 2) * rs);
      bmp.height = Math.ceil((h + pad.top + pad.bottom) * rs);
      const c = bmp.getContext("2d")!;
      c.scale(rs, rs);
      c.translate(pad.x, pad.top);
      c.imageSmoothingEnabled = false;

      // Sombra projetada curta chapada #1c182b
      c.fillStyle = "rgba(28, 24, 43, 0.52)";
      c.fillRect(2, 3, w, h);

      if (atlas) {
        this.drawStoneTilesetPlatform(c, atlas, w, h);
      } else {
        this.drawBerkFallbackPlatform(c, w, h, isBridge, hashFn, seed);
      }

      if (!isBridge) {
        this.drawStoneHangingVines(c, w, h, hashFn, seed);
      }

      this.platformCache.set(key, bmp);
    }

    const pad = this.PLAT_PAD;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(
      bmp,
      Math.round(plat.x - pad.x),
      Math.round(plat.y - pad.top),
      bmp.width / rs,
      bmp.height / rs
    );
    ctx.restore();
  }

  private static drawStoneTilesetPlatform(
    c: CanvasRenderingContext2D,
    atlas: HTMLImageElement,
    w: number,
    h: number
  ) {
    // Coordenadas nativas 16x16 dos tiles Wang gerados pelo PixelLab (berk_stone_tileset.png)
    const tileXY = (idx: number) => ({
      sx: (idx % 4) * 16,
      sy: Math.floor(idx / 4) * 16,
    });
    const w0 = tileXY(0);
    const w3 = tileXY(3);
    const w5 = tileXY(5);
    const w7 = tileXY(7);
    const w10 = tileXY(10);
    const w11 = tileXY(11);
    const w12 = tileXY(12);
    const w13 = tileXY(13);
    const w14 = tileXY(14);

    const topY = 9;
    const topH = 7;
    const botH = 5;
    const edgeW = 5;
    const innerH = Math.max(0, h - topH - botH);

    // Interior estritamente dentro de plat.w x 18px (sem paredões nem pilares finos)
    for (let py = topH; py < topH + innerH; py += 16) {
      const ch = Math.min(16, topH + innerH - py);
      for (let px = edgeW; px < w - edgeW; px += 16) {
        const cw = Math.min(16, w - edgeW - px);
        c.drawImage(atlas, w0.sx, w0.sy, cw, ch, px, py, cw, ch);
      }
      c.drawImage(atlas, w10.sx + 11, w10.sy, edgeW, ch, 0, py, edgeW, ch);
      c.drawImage(atlas, w5.sx, w5.sy, edgeW, ch, w - edgeW, py, edgeW, ch);
    }

    // Faixa superior
    for (let px = edgeW; px < w - edgeW; px += 16) {
      const cw = Math.min(16, w - edgeW - px);
      c.drawImage(atlas, w12.sx, w12.sy + topY, cw, topH, px, 0, cw, topH);
    }
    c.drawImage(atlas, w14.sx + 11, w14.sy + topY, edgeW, topH, 0, 0, edgeW, topH);
    c.drawImage(atlas, w13.sx, w13.sy + topY, edgeW, topH, w - edgeW, 0, edgeW, topH);

    // Faixa inferior
    for (let px = edgeW; px < w - edgeW; px += 16) {
      const cw = Math.min(16, w - edgeW - px);
      c.drawImage(atlas, w3.sx, w3.sy, cw, botH, px, h - botH, cw, botH);
    }
    c.drawImage(atlas, w11.sx + 11, w11.sy, edgeW, botH, 0, h - botH, edgeW, botH);
    c.drawImage(atlas, w7.sx, w7.sy, edgeW, botH, w - edgeW, h - botH, edgeW, botH);

    // Filete superior quente #c78a65 característico da paleta Berk
    c.fillStyle = BERK.rim;
    c.globalAlpha = 0.85;
    c.fillRect(2, 0, Math.max(1, w - 4), 1);
    c.globalAlpha = 1;
  }

  private static drawBerkFallbackPlatform(
    c: CanvasRenderingContext2D,
    w: number,
    h: number,
    isBridge: boolean,
    hashFn: (a: number, b?: number, c?: number) => number,
    seed: number
  ) {
    // Contorno externo #241524
    c.fillStyle = BERK.outline;
    c.fillRect(0, 0, w, h);

    if (isBridge) {
      // Ponte de madeira com tábuas horizontais largas (#241524, #4d2d36, #825048, filete #c78a65)
      const upperDeckH = Math.min(6, Math.max(3, Math.floor(h * 0.36)));
      const lowerDeckY = 1 + upperDeckH + 1;
      const lowerDeckH = Math.max(2, h - lowerDeckY - 4);

      // Tábua horizontal superior (mais iluminada)
      c.fillStyle = BERK.woodLight;
      c.fillRect(1, 1, w - 2, upperDeckH);
      c.fillStyle = BERK.rim;
      c.fillRect(2, 0, Math.max(1, w - 4), 1);

      // Fresta horizontal entre as tábuas largas
      c.fillStyle = BERK.woodDark;
      c.fillRect(1, 1 + upperDeckH, w - 2, 1);

      // Tábua horizontal inferior (corpo médio)
      c.fillStyle = BERK.woodMid;
      c.fillRect(1, lowerDeckY, w - 2, lowerDeckH);

      // Emendas largas escalonadas + rebites de ferro (#51466b)
      const plankW = 34;
      for (let bx = plankW; bx < w - 4; bx += plankW) {
        c.fillStyle = BERK.woodDark;
        c.fillRect(bx, 1, 1, upperDeckH);
        c.fillStyle = BERK.stoneLight;
        c.fillRect(bx - 3, 3, 1, 1);
        c.fillRect(bx + 2, 3, 1, 1);
      }
      for (let bx = Math.floor(plankW / 2); bx < w - 4; bx += plankW) {
        c.fillStyle = BERK.woodDark;
        c.fillRect(bx, lowerDeckY, 1, lowerDeckH);
        c.fillStyle = BERK.stoneLight;
        c.fillRect(bx - 3, lowerDeckY + 2, 1, 1);
        c.fillRect(bx + 2, lowerDeckY + 2, 1, 1);
      }

      // Viga inferior de reforço #241524
      c.fillStyle = BERK.woodDark;
      c.fillRect(1, Math.max(1, h - 3), w - 2, 2);

      // Tufos discretos de musgo Berk em ambas as pontas da ponte (topo e pequeno pingo na quina inferior)
      const bridgeEnds = [
        { tx: 2, cornerX: 3 },
        { tx: Math.max(4, w - 10), cornerX: Math.max(5, w - 6) },
      ];
      for (const end of bridgeEnds) {
        c.fillStyle = BERK.mossDark;
        c.fillRect(end.tx, -1, 8, 4);
        c.fillStyle = BERK.mossMid;
        c.fillRect(end.tx + 1, -2, 6, 3);
        c.fillStyle = BERK.mossLight;
        c.fillRect(end.tx + 2, -2, 3, 1);

        // Pequeno fio de musgo descendo 1–2 px abaixo da quina inferior
        c.fillStyle = BERK.mossDark;
        c.fillRect(end.cornerX, h - 1, 3, 2);
        c.fillStyle = BERK.mossMid;
        c.fillRect(end.cornerX + 1, h - 1, 2, 3);
      }
      return;
    }

    // Laje de pedra roxo-ardósia lisa com musgo (#1c182b, #302945, #51466b, #c78a65)
    c.fillStyle = BERK.stoneMid;
    c.fillRect(1, 1, w - 2, h - 2);
    c.fillStyle = BERK.stoneLight;
    c.fillRect(1, 1, w - 2, Math.min(4, Math.max(1, h - 2)));
    c.fillStyle = BERK.stoneDark;
    c.fillRect(1, Math.max(1, h - 4), w - 2, 3);

    // Juntas sutis de blocos largos
    const rowH = 12;
    const brickW = 28;
    for (let r = 0; r * rowH < h - 2; r++) {
      const y0 = 1 + r * rowH;
      const off = (r % 2) * (brickW / 2);
      if (r > 0) {
        c.fillStyle = BERK.stoneDark;
        c.fillRect(1, y0, w - 2, 1);
      }
      for (let bx = off + brickW; bx < w - 2; bx += brickW) {
        c.fillStyle = BERK.stoneDark;
        c.fillRect(bx, y0, 1, Math.min(rowH, h - 1 - y0));
      }
    }

    // Filete superior quente #c78a65
    c.fillStyle = BERK.rim;
    c.fillRect(2, 0, Math.max(1, w - 4), 1);

    // Musgo Berk no topo
    c.fillStyle = BERK.mossDark;
    c.fillRect(1, 1, w - 2, 4);
    c.fillStyle = BERK.mossMid;
    c.fillRect(1, 1, w - 2, 2);
    for (let x = 2; x < w - 3; x += 4) {
      const v = hashFn(seed, x, 19);
      if (v > 0.5) {
        c.fillStyle = BERK.mossDark;
        c.fillRect(x, 5, 3, v > 0.8 ? 4 : 2);
        c.fillStyle = BERK.mossLight;
        c.fillRect(x, 1, 2, 1);
      }
    }
  }

  private static drawStoneHangingVines(
    c: CanvasRenderingContext2D,
    w: number,
    h: number,
    hashFn: (a: number, b?: number, c?: number) => number,
    seed: number
  ) {
    // 1. Musgo pendente curto sob a borda inferior (2 a 4 px abaixo de h)
    for (let x = 8; x < w - 10; x += 24) {
      const jitter = Math.floor(hashFn(seed, x, 51) * 9);
      const mx = Math.min(w - 9, x + jitter);
      if (hashFn(seed, x, 52) < 0.25) continue;
      const drop = 2 + Math.floor(hashFn(seed, x, 53) * 3);
      const mw = 4 + Math.floor(hashFn(seed, x, 54) * 3);

      c.fillStyle = BERK.mossDark;
      c.fillRect(mx, h - 1, mw, drop + 1);
      c.fillStyle = BERK.mossMid;
      c.fillRect(mx + 1, h - 1, Math.max(2, mw - 2), Math.max(2, drop));
      if (hashFn(seed, x, 55) > 0.5) {
        c.fillStyle = BERK.mossLight;
        c.fillRect(mx + 1, h, 1, 1);
      }
    }

    // 2. Pequenos cipós pendentes descendo 5 a 10 px abaixo da borda inferior
    const vineCount = Math.max(1, Math.floor(w / 52));
    const usableW = Math.max(12, w - 24);
    for (let i = 0; i < vineCount; i++) {
      const slotW = usableW / vineCount;
      const vx = Math.round(
        12 + i * slotW + hashFn(seed, i, 61) * Math.max(1, slotW - 6)
      );
      const len = 5 + Math.floor(hashFn(seed, i, 62) * 6);
      const startY = h - 3;

      for (let dy = 0; dy <= len + 2; dy++) {
        const yy = startY + dy;
        const sway = dy % 5 < 3 ? 0 : hashFn(seed, i, 63) > 0.5 ? 1 : -1;
        c.fillStyle = dy % 3 === 0 ? BERK.mossMid : BERK.mossDark;
        c.fillRect(vx + sway, yy, 2, 1);

        if (dy > 2 && dy % 3 === 0) {
          const leafSide = dy % 6 === 0 ? 2 : -2;
          c.fillStyle = dy >= len ? BERK.mossLight : BERK.mossMid;
          c.fillRect(vx + sway + leafSide, yy, 2, 1);
          if (dy % 6 === 0) {
            c.fillStyle = BERK.mossDark;
            c.fillRect(vx + sway + leafSide, yy + 1, 2, 1);
          }
        }
      }
    }
  }

  /* ================================================================ */
  /*  Props Vikings (Ordem sanduíche: plat -> sombra -> prop -> musgo)  */
  /* ================================================================ */

  private static getPropFootprint(img: HTMLImageElement): PropFootprint {
    const cached = this.propFootprints.get(img);
    if (cached) return cached;

    const w = img.naturalWidth;
    const h = img.naturalHeight;
    let bottomY = h - 1;
    let baseMinX = Math.floor(w * 0.15);
    let baseMaxX = Math.floor(w * 0.85);

    if (typeof document !== "undefined" && w > 0 && h > 0) {
      const tmp = document.createElement("canvas");
      tmp.width = w;
      tmp.height = h;
      const tctx = tmp.getContext("2d", { willReadFrequently: true });
      if (tctx) {
        tctx.drawImage(img, 0, 0);
        const data = tctx.getImageData(0, 0, w, h).data;
        let foundBottom = -1;
        for (let y = h - 1; y >= 0; y--) {
          for (let x = 0; x < w; x++) {
            if (data[(y * w + x) * 4 + 3] > 0) {
              foundBottom = y;
              break;
            }
          }
          if (foundBottom >= 0) break;
        }
        if (foundBottom >= 0) {
          bottomY = foundBottom;
          const minRow = Math.max(0, bottomY - 5);
          let mn = w;
          let mx = 0;
          for (let y = minRow; y <= bottomY; y++) {
            for (let x = 0; x < w; x++) {
              if (data[(y * w + x) * 4 + 3] > 0) {
                if (x < mn) mn = x;
                if (x > mx) mx = x;
              }
            }
          }
          if (mn <= mx) {
            baseMinX = mn;
            baseMaxX = mx;
          }
        }
      }
    }

    const fp: PropFootprint = { bottomY, baseMinX, baseMaxX };
    this.propFootprints.set(img, fp);
    return fp;
  }

  static drawProps(
    ctx: CanvasRenderingContext2D,
    props: LevelPropConfig[],
    left: number,
    right: number
  ) {
    for (const prop of props) {
      if (prop.x + 64 < left || prop.x - 64 > right) continue;
      const img = AssetManager.getRawImage(PROP_SRC_BY_KIND[prop.kind]);
      if (!img) continue;

      const imgW = img.naturalWidth;
      const imgH = img.naturalHeight;
      const fp = this.getPropFootprint(img);
      const cx = Math.round(prop.x);
      const groundY = Math.round(prop.y);

      const localLeft = prop.flip ? imgW - 1 - fp.baseMaxX : fp.baseMinX;
      const localRight = prop.flip ? imgW - 1 - fp.baseMinX : fp.baseMaxX;
      const baseLeft = Math.round(cx - imgW / 2 + localLeft);
      const baseW = Math.max(6, localRight - localLeft + 1);
      const shadowX = baseLeft - 2;
      const shadowW = baseW + 4;

      // Camada 2: sombra curta chapada #1c182b
      ctx.save();
      ctx.globalAlpha = 0.78;
      ctx.fillStyle = BERK.stoneDark;
      ctx.fillRect(shadowX, groundY - 1, shadowW, 2);
      ctx.fillRect(shadowX + 1, groundY + 1, Math.max(1, shadowW - 2), 1);
      ctx.restore();

      // Camada 3: prop nativo 1:1 (sem rotação, sem blur)
      const drawY = Math.round(groundY - (fp.bottomY + 1));
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      if (prop.flip) {
        ctx.translate(cx, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(img, Math.round(-imgW / 2), drawY, imgW, imgH);
      } else {
        ctx.drawImage(img, Math.round(cx - imgW / 2), drawY, imgW, imgH);
      }
      ctx.restore();

      // Camada 4: tufos de musgo cobrindo 2 a 3 px da base do prop
      const tuftCount = baseW >= 34 ? 4 : baseW >= 20 ? 3 : 2;
      const span = Math.max(1, shadowW - 6);
      for (let i = 0; i < tuftCount; i++) {
        const tFrac = i / (tuftCount - 1);
        const jitter = Math.round((hash(cx, i, 71) - 0.5) * 4);
        const tx = Math.max(
          shadowX,
          Math.min(shadowX + shadowW - 5, Math.round(shadowX + 1 + tFrac * span + jitter))
        );
        const tw = 5 + Math.floor(hash(cx, i, 72) * 3);
        const coverH = hash(cx, i, 73) > 0.45 ? 3 : 2;
        const topMossY = groundY - coverH;

        ctx.fillStyle = BERK.mossDark;
        ctx.fillRect(tx, topMossY + 1, tw, coverH);
        ctx.fillStyle = BERK.mossMid;
        ctx.fillRect(tx + 1, topMossY, Math.max(2, tw - 2), coverH);
        ctx.fillStyle = BERK.mossLight;
        ctx.fillRect(tx + 1 + (i % 2), topMossY, Math.max(1, tw - 4), 1);
      }
    }
  }

  /* ================================================================ */
  /*  Pedestal Rúnico & Câmera Vintage 16-bit                          */
  /* ================================================================ */

  static drawCameraPickup(
    ctx: CanvasRenderingContext2D,
    pickup: CameraPickupConfig | undefined,
    time: number,
    rs: number
  ) {
    if (!pickup) return;

    const cx = Math.round(pickup.x);
    const pedestalY = Math.round(pickup.y + 47);

    // 1) Pedestal rúnico sempre apoiado sobre a plataforma (permanece após coleta)
    ctx.save();
    ctx.globalAlpha = 0.78;
    ctx.fillStyle = BERK.stoneDark;
    ctx.fillRect(cx - 18, pedestalY - 1, 36, 2);
    ctx.fillRect(cx - 17, pedestalY + 1, 34, 1);
    ctx.restore();

    const pedGlow = ctx.createRadialGradient(
      cx,
      pedestalY - 18,
      2,
      cx,
      pedestalY - 18,
      22
    );
    pedGlow.addColorStop(0, "rgba(94, 234, 212, 0.28)");
    pedGlow.addColorStop(1, "rgba(94, 234, 212, 0)");
    ctx.fillStyle = pedGlow;
    ctx.beginPath();
    ctx.arc(cx, pedestalY - 18, 22, 0, Math.PI * 2);
    ctx.fill();

    this.drawStripFrame(
      ctx,
      BERK_PROPS_SRC,
      1,
      4,
      cx,
      pedestalY + 2,
      44,
      rs
    );

    // Tufos discretos de musgo Berk cobrindo 2–3 px da base do pedestal
    for (const mx of [cx - 15, cx - 2, cx + 9]) {
      ctx.fillStyle = BERK.mossDark;
      ctx.fillRect(mx, pedestalY - 2, 6, 3);
      ctx.fillStyle = BERK.mossMid;
      ctx.fillRect(mx + 1, pedestalY - 3, 4, 3);
      ctx.fillStyle = BERK.mossLight;
      ctx.fillRect(mx + 2, pedestalY - 3, 2, 1);
    }

    if (pickup.collected) return;

    // 2) Câmera vintage 16-bit flutuando sobre o pedestal
    const floatY = Math.sin(time * 3.2) * 3.5;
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

    // Plaquinha translúcida no estilo da Fase 1
    const label = "PEGAR CÂMERA";
    ctx.font = "bold 10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const tw = ctx.measureText(label).width + 16;
    const ly = pickup.y - 28 + floatY * 0.6;
    this.roundRect(ctx, cx - tw / 2, ly - 10, tw, 20, 10);
    ctx.fillStyle = "rgba(28, 24, 43, 0.68)";
    ctx.fill();
    ctx.strokeStyle = "rgba(253, 224, 71, 0.72)";
    ctx.lineWidth = 1;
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
  /*  Flash na Tela, HUD Compacto Translúcido e Aviso                  */
  /* ================================================================ */

  private static drawMiniCameraIcon(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number
  ) {
    // Ícone pixel art 11x8 nativo 1:1 da câmera vintage
    ctx.fillStyle = "#cbd5e1";
    ctx.fillRect(x + 3, y, 5, 1);
    ctx.fillRect(x + 1, y + 1, 9, 1);
    ctx.fillStyle = "#09090b";
    ctx.fillRect(x, y + 2, 11, 5);
    ctx.fillRect(x + 1, y + 7, 9, 1);
    ctx.fillStyle = "#cbd5e1";
    ctx.fillRect(x + 1, y + 2, 1, 5);
    ctx.fillRect(x + 9, y + 2, 1, 5);
    ctx.fillStyle = "#334155";
    ctx.fillRect(x + 2, y + 2, 7, 5);
    ctx.fillStyle = "#0284c7";
    ctx.fillRect(x + 3, y + 2, 5, 5);
    ctx.fillStyle = "#22d3ee";
    ctx.fillRect(x + 4, y + 3, 3, 3);
    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(x + 5, y + 4, 1, 1);
  }

  static drawScreenFlashAndCombatHUD(
    ctx: CanvasRenderingContext2D,
    combat: CombatRenderState
  ) {
    if (combat.cameraFlash.burstTimer > 0) {
      const k = combat.cameraFlash.burstTimer / FLASH_ACTIVE_DURATION;
      ctx.fillStyle = `rgba(255, 251, 235, ${0.14 * k})`;
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    }

    const showShields = combat.maxShields > 0;
    const showCamera = combat.hasCameraPickup || combat.cameraFlash.hasCamera;

    // Pílula única compacta e translúcida (escudos + câmera) no estilo da Fase 1
    if (showShields || showCamera) {
      const px = 112;
      const py = 15;
      const ph = 28;
      const padX = 10;
      const shieldSectionW = showShields ? combat.maxShields * 13 - 3 : 0;
      const dividerW = showShields && showCamera ? 13 : 0;
      const hasCam = combat.cameraFlash.hasCamera;
      const ready = combat.cameraFlash.isReady();
      const cameraSectionW = showCamera ? (!hasCam ? 26 : ready ? 34 : 50) : 0;
      const pw = padX * 2 + shieldSectionW + dividerW + cameraSectionW;

      ctx.fillStyle = "rgba(28, 24, 43, 0.58)";
      this.roundRect(ctx, px, py, pw, ph, 10);
      ctx.fill();
      ctx.strokeStyle =
        showCamera && hasCam && ready
          ? "rgba(253, 224, 71, 0.65)"
          : showCamera && hasCam
            ? "rgba(94, 234, 212, 0.45)"
            : "rgba(199, 138, 101, 0.5)";
      ctx.lineWidth = 1;
      ctx.stroke();

      let curX = px + padX;

      // Escudos vikings compactos (10x10 px, passo 13 px) na paleta Berk
      if (showShields) {
        for (let i = 0; i < combat.maxShields; i++) {
          const sx = curX + i * 13;
          const sy = py + 9;
          const active = i < combat.shields;
          if (active) {
            ctx.fillStyle = BERK.outline;
            ctx.fillRect(sx + 2, sy, 6, 10);
            ctx.fillRect(sx, sy + 2, 10, 6);
            ctx.fillRect(sx + 1, sy + 1, 8, 8);

            ctx.fillStyle = BERK.stoneLight;
            ctx.fillRect(sx + 1, sy + 1, 8, 8);
            ctx.fillStyle = "#5eead4";
            ctx.fillRect(sx + 2, sy + 2, 3, 3);
            ctx.fillRect(sx + 5, sy + 5, 3, 3);
            ctx.fillStyle = BERK.stoneMid;
            ctx.fillRect(sx + 5, sy + 2, 3, 3);
            ctx.fillRect(sx + 2, sy + 5, 3, 3);
            ctx.fillStyle = BERK.rim;
            ctx.fillRect(sx + 4, sy + 4, 2, 2);
          } else {
            ctx.fillStyle = "rgba(255, 255, 255, 0.14)";
            ctx.fillRect(sx + 2, sy, 6, 10);
            ctx.fillRect(sx, sy + 2, 10, 6);
          }
        }
        curX += shieldSectionW;
      }

      if (showShields && showCamera) {
        ctx.fillStyle = "rgba(255, 255, 255, 0.16)";
        ctx.fillRect(curX + 6, py + 7, 1, ph - 14);
        curX += dividerW;
      }

      // Ícone nativo 1:1 da câmera + estado compacto
      if (showCamera) {
        ctx.save();
        ctx.globalAlpha = hasCam ? 1 : 0.45;
        this.drawMiniCameraIcon(ctx, Math.round(curX), py + 10);
        ctx.restore();

        ctx.font = "bold 10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";

        if (!hasCam) {
          ctx.fillStyle = "rgba(226, 232, 240, 0.65)";
          ctx.fillText("—", curX + 15, py + ph / 2 + 0.5);
        } else if (ready) {
          ctx.fillStyle = "#fde047";
          ctx.fillText("F", curX + 15, py + ph / 2 + 0.5);
          ctx.fillRect(curX + 25, py + ph / 2 - 1, 3, 3);
        } else {
          const pct = combat.cameraFlash.cooldownProgress();
          ctx.fillStyle = "rgba(255, 255, 255, 0.14)";
          ctx.fillRect(curX + 15, py + ph / 2 - 2, 34, 4);
          ctx.fillStyle = "#5eead4";
          ctx.fillRect(curX + 15, py + ph / 2 - 2, Math.round(34 * pct), 4);
        }

        ctx.textAlign = "left";
        ctx.textBaseline = "alphabetic";
      }
    }

    // Aviso translúcido ao coletar a câmera
    if (combat.cameraToastTimer > 0) {
      const a = Math.min(
        1,
        combat.cameraToastTimer / 0.6,
        (3.4 - combat.cameraToastTimer) / 0.25 + 0.01
      );
      const text = "Câmera equipada! Use FLASH [F] nos dragões";
      ctx.font = "bold 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const tw = ctx.measureText(text).width + 24;
      const ty = 68 - (1 - a) * 8;
      ctx.globalAlpha = Math.max(0, a);
      ctx.fillStyle = "rgba(28, 24, 43, 0.68)";
      this.roundRect(ctx, VIEW_W / 2 - tw / 2, ty - 11, tw, 22, 10);
      ctx.fill();
      ctx.strokeStyle = "rgba(253, 224, 71, 0.72)";
      ctx.lineWidth = 1;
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
