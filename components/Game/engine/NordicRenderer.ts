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
import { AssetManager } from "./AssetManager";
import {
  CameraFlash,
  FLASH_ACTIVE_DURATION,
  FLASH_HALF_HEIGHT_FAR,
  FLASH_HALF_HEIGHT_NEAR,
  FLASH_RANGE_X,
} from "../entities/CameraFlash";

const VIEW_W = 800;
const VIEW_H = 400;
const SKY_PIXEL = 2;

const STONE_TILESET_SRC = "/sprites/berk_stone_tileset.png";

const PROP_SRC_BY_KIND: Record<NordicPropKind, string> = {
  brazier_shield: "/sprites/viking_brazier_shield.png",
  weapon_rack: "/sprites/viking_weapon_rack.png",
  catapult: "/sprites/viking_catapult.png",
};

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

interface SnowFlake {
  baseX: number;
  baseY: number;
  par: number;
  speed: number;
  phase: number;
  size: number;
  kind: "snow" | "spark";
  color: string;
}

type PixelMatrix = string[];

// Paleta compartilhada dos sprites em pixel art desenhados em grade 2px
const DRAGON_PALETTE: Record<string, string> = {
  // Terror Terrível (verde esmeralda + barriga âmbar)
  g: "#10b981",
  G: "#047857",
  d: "#064e3b",
  a: "#fbbf24",
  A: "#d97706",
  y: "#fef08a",
  // Fúria da Noite (azul-obsidiana + olhos verdes + cauda vermelha!)
  n: "#1e1b4b",
  N: "#0f172a",
  i: "#312e81",
  s: "#4338ca",
  e: "#4ade80",
  E: "#bbf7d0",
  r: "#ef4444",
  R: "#991b1b",
  // Câmera vintage & detalhes
  k: "#09090b",
  c: "#334155",
  S: "#cbd5e1",
  w: "#f8fafc",
  b: "#22d3ee",
  B: "#0284c7",
  // Escudo Viking
  u: "#78350f",
  U: "#b45309",
  m: "#94a3b8",
  t: "#38bdf8",
};

// Terror Terrível olhando para a DIREITA (15x12 art px -> 30x24 logical px)
const TERROR_WALK_0: PixelMatrix = [
  "..........d.d..",
  ".........dgggd.",
  "........gggygd.",
  "...d....gggggg.",
  "..dgd..dggggdd.",
  ".dgGgdGGGGGG...",
  "dG.GGGGggaaA...",
  "d..GGGGggaaA...",
  "...G.GGGGGG....",
  ".....GG..GG....",
  "....dG...dG....",
  "....d.....d....",
];

const TERROR_WALK_1: PixelMatrix = [
  "..........d.d..",
  ".........dgggd.",
  "........gggygd.",
  "..d.....gggggg.",
  "..dgd..dggggdd.",
  ".dgGgdGGGGGG...",
  "dG.GGGGggaaA...",
  "...GGGGggaaA...",
  "...G.GGGGGG....",
  "......GG.GG....",
  ".....dG...dG...",
  ".....d.....d...",
];

const TERROR_FLUTTER: PixelMatrix = [
  "..d.d.....d.d..",
  ".dgggd...dgggd.",
  ".gG.Gg..gggygd.",
  "..dGgd..gggggg.",
  "...dGgd.ggggdd.",
  "dG..GGGGGGGG...",
  "d..GGGGggaaA...",
  "...GGGGggaaA...",
  "....GGGGGGG....",
  "...GG....GG....",
  "..dG......dG...",
  "...............",
];

// Fúria da Noite (homenagem ao Banguela) olhando para a DIREITA (23x14 art px -> 46x28 logical px)
const FURY_WING_UP: PixelMatrix = [
  "........nnNi...........",
  ".......nNiisni...n.n...",
  "......nNiiisni..nniin..",
  ".....nNiissni..nNiiEsn.",
  "......nNissni..Nnieenn.",
  ".......nNisnnn.NNnnnnn.",
  "..rN...nNNiiniiNNnnN...",
  ".rRNnnnnNNiiiiiiiNNN...",
  "..rrnnnnNNNiiiiNNN.....",
  "...N..NN..NNNNNN.......",
  "...........N..N........",
  ".......................",
  ".......................",
  ".......................",
];

const FURY_WING_MID: PixelMatrix = [
  ".......................",
  ".......................",
  ".................n.n...",
  "................nniin..",
  "......nnnnn....nNiiEsn.",
  "....nnNiiisnnn.Nnieenn.",
  "..rNNiiissiiniiNNnnnnn.",
  ".rRNnnnNNiiiiiiiiNNN...",
  "..rrnnnnNNiiiiiNNN.....",
  "...N...nNNiiNNnNN......",
  ".......nNisnn..........",
  "........nnN............",
  ".......................",
  ".......................",
];

const FURY_WING_DOWN: PixelMatrix = [
  ".......................",
  ".......................",
  ".................n.n...",
  "................nniin..",
  "...............nNiiEsn.",
  "...............Nnieenn.",
  "..rNnnnnnnnniiiNNnnnnn.",
  ".rRNnnnnNNiiiiiiiNNN...",
  "..rrnnnnNNNiiiiNNN.....",
  "...N...nNNiissnNN......",
  "......nNiiissni........",
  ".....nNiissni..........",
  "......nNisni...........",
  ".......nNNi............",
];

// Câmera vintage (11x8 art px -> 22x16 logical px)
const CAMERA_SPRITE: PixelMatrix = [
  "...SSSSS...",
  ".kSSSSSSSSk",
  "kScBBBBBcSk",
  "kScBbbbBcSk",
  "kScBbwBBcSk",
  "kScBbbbBcSk",
  "kScBBBBBcSk",
  ".kkkkkkkkk.",
];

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

function bakeMatrix(matrix: PixelMatrix, forceColor?: string): HTMLCanvasElement {
  const h = matrix.length;
  const w = matrix[0].length;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const c = canvas.getContext("2d")!;
  for (let y = 0; y < h; y++) {
    const row = matrix[y];
    for (let x = 0; x < w; x++) {
      const ch = row[x];
      if (ch === "." || ch === " ") continue;
      const col = forceColor ?? DRAGON_PALETTE[ch];
      if (!col) continue;
      c.fillStyle = col;
      c.fillRect(x, y, 1, 1);
    }
  }
  return canvas;
}

export class NordicRenderer {
  private static moonCanvas: HTMLCanvasElement | null = null;
  private static cloudSprites: HTMLCanvasElement[] | null = null;
  private static fjordTile: HTMLCanvasElement | null = null;
  private static pineTile: HTMLCanvasElement | null = null;
  private static midPineTile: HTMLCanvasElement | null = null;
  private static backSnow: SnowFlake[] | null = null;
  private static frontSnow: SnowFlake[] | null = null;
  private static platformCache = new Map<string, HTMLCanvasElement>();
  private static propFootprints = new WeakMap<HTMLImageElement, PropFootprint>();

  private static terrorFrames: HTMLCanvasElement[] | null = null;
  private static terrorWhiteFrames: HTMLCanvasElement[] | null = null;
  private static furyFrames: HTMLCanvasElement[] | null = null;
  private static furyWhiteFrames: HTMLCanvasElement[] | null = null;
  private static cameraCanvas: HTMLCanvasElement | null = null;

  static getPreloadImages(): string[] {
    return [
      STONE_TILESET_SRC,
      PROP_SRC_BY_KIND.brazier_shield,
      PROP_SRC_BY_KIND.weapon_rack,
      PROP_SRC_BY_KIND.catapult,
    ];
  }

  private static ensureSprites() {
    if (!this.terrorFrames) {
      this.terrorFrames = [
        bakeMatrix(TERROR_WALK_0),
        bakeMatrix(TERROR_WALK_1),
        bakeMatrix(TERROR_FLUTTER),
      ];
      this.terrorWhiteFrames = [
        bakeMatrix(TERROR_WALK_0, "#f8fafc"),
        bakeMatrix(TERROR_WALK_1, "#f8fafc"),
        bakeMatrix(TERROR_FLUTTER, "#f8fafc"),
      ];
    }
    if (!this.furyFrames) {
      this.furyFrames = [
        bakeMatrix(FURY_WING_UP),
        bakeMatrix(FURY_WING_MID),
        bakeMatrix(FURY_WING_DOWN),
      ];
      this.furyWhiteFrames = [
        bakeMatrix(FURY_WING_UP, "#f8fafc"),
        bakeMatrix(FURY_WING_MID, "#f8fafc"),
        bakeMatrix(FURY_WING_DOWN, "#f8fafc"),
      ];
    }
    if (!this.cameraCanvas) {
      this.cameraCanvas = bakeMatrix(CAMERA_SPRITE);
    }
  }

  /* ================================================================ */
  /*  Céu, Lua Nórdica, Aurora Boreal e Montanhas                      */
  /* ================================================================ */

  static drawBackground(ctx: CanvasRenderingContext2D, camX: number, time: number) {
    // 1. Céu noturno ártico + estrelas (0.00x–0.02x)
    const sky = ctx.createLinearGradient(0, 0, 0, VIEW_H);
    sky.addColorStop(0, "#040814");
    sky.addColorStop(0.32, "#0a192f");
    sky.addColorStop(0.68, "#112a46");
    sky.addColorStop(1, "#173b56");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);

    const moonX = 590 - camX * 0.045;
    const moonY = 92;

    // Estrelinhas em pixel art
    const starSpan = VIEW_W + 60;
    for (let i = 0; i < 64; i++) {
      const sx = mod(hash(i, 91) * starSpan - camX * 0.02, starSpan) - 30;
      const sy = 6 + hash(i, 92) * 195;
      const moonFade = Math.min(1, Math.max(0.15, (Math.hypot(sx - moonX, sy - moonY) - 30) / 85));
      const twinkle = 0.4 + 0.6 * Math.sin(time * (1.1 + hash(i, 93) * 2.2) + i * 1.7);
      const alpha = moonFade * twinkle * 0.85;
      if (alpha <= 0.06) continue;

      const x = Math.round(sx);
      const y = Math.round(sy);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = i % 5 === 0 ? "#a5f3fc" : "#f8fafc";
      if (hash(i, 94) > 0.82) {
        ctx.fillRect(x, y - 1, 1, 3);
        ctx.fillRect(x - 1, y, 3, 1);
      } else {
        ctx.fillRect(x, y, 2, 2);
      }
    }
    ctx.globalAlpha = 1;

    // 2. Lua Cheia Nórdica em pixel art (0.045x)
    this.drawMoon(ctx, moonX, moonY);

    // 3. Aurora Boreal animada em cortinas de pixel art (0.07x)
    this.drawAurora(ctx, camX, time);

    // 4. Nuvens noturnas iluminadas pela aurora (0.11x)
    this.drawNightClouds(ctx, camX, time);

    // 5. Fiordes nevados e silhuetas vikings (0.20x)
    this.drawTiledCanvas(ctx, this.getFjordTile(), camX * 0.2);

    // 6. Floresta de pinheiros nevados (0.38x)
    this.drawTiledCanvas(ctx, this.getPineTile(), camX * 0.38);

    // Névoa gelada sutil no rodapé para destacar plataformas e dragões
    const veil = ctx.createLinearGradient(0, 0, 0, VIEW_H);
    veil.addColorStop(0, "rgba(4, 12, 28, 0.02)");
    veil.addColorStop(0.65, "rgba(4, 14, 30, 0.14)");
    veil.addColorStop(1, "rgba(4, 12, 26, 0.34)");
    ctx.fillStyle = veil;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  }

  private static getMoonCanvas(): HTMLCanvasElement {
    if (this.moonCanvas) return this.moonCanvas;
    const size = 92;
    const c = size / 2;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d")!;
    const img = ctx.createImageData(size, size);
    const data = img.data;

    const craters = [
      { cx: -5, cy: -4, r: 3.4 },
      { cx: 5, cy: 2, r: 4.1 },
      { cx: -3, cy: 6, r: 2.5 },
      { cx: 3, cy: -6, r: 2.0 },
    ];

    for (let py = 0; py < size; py++) {
      const dy = py - c;
      const bayerRow = BAYER_4[py & 3];
      for (let px = 0; px < size; px++) {
        const dx = px - c;
        const dist = Math.hypot(dx, dy);
        const bayer = bayerRow[px & 3];
        const i = (py * size + px) * 4;

        if (dist <= 13.4) {
          let isCrater = false;
          for (const cr of craters) {
            if (Math.hypot(dx - cr.cx, dy - cr.cy) <= cr.r) {
              isCrater = true;
              break;
            }
          }
          if (isCrater) {
            data[i] = 148;
            data[i + 1] = 163;
            data[i + 2] = 184;
            data[i + 3] = 255;
          } else if (dist > 11.4 || dx - dy < -9) {
            data[i] = 248;
            data[i + 1] = 250;
            data[i + 2] = 252;
            data[i + 3] = 255;
          } else {
            data[i] = 226;
            data[i + 1] = 232;
            data[i + 2] = 240;
            data[i + 3] = 255;
          }
        } else if (dist <= 42) {
          const g = Math.max(0, 1 - (dist - 13) / 29);
          const d = g + (bayer - 0.5) * 0.24;
          if (d > 0.65) {
            data[i] = 186;
            data[i + 1] = 230;
            data[i + 2] = 253;
            data[i + 3] = 115;
          } else if (d > 0.35) {
            data[i] = 56;
            data[i + 1] = 189;
            data[i + 2] = 248;
            data[i + 3] = 56;
          } else if (d > 0.14) {
            data[i] = 34;
            data[i + 1] = 211;
            data[i + 2] = 238;
            data[i + 3] = 28;
          }
        }
      }
    }

    ctx.putImageData(img, 0, 0);
    this.moonCanvas = canvas;
    return canvas;
  }

  private static drawMoon(ctx: CanvasRenderingContext2D, moonX: number, moonY: number) {
    const glow = ctx.createRadialGradient(moonX, moonY, 18, moonX, moonY, 145);
    glow.addColorStop(0, "rgba(186, 230, 253, 0.22)");
    glow.addColorStop(0.55, "rgba(56, 189, 248, 0.08)");
    glow.addColorStop(1, "rgba(56, 189, 248, 0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(moonX, moonY, 145, 0, Math.PI * 2);
    ctx.fill();

    const moon = this.getMoonCanvas();
    const dw = moon.width * SKY_PIXEL;
    const dh = moon.height * SKY_PIXEL;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(moon, Math.round(moonX - dw / 2), Math.round(moonY - dh / 2), dw, dh);
    ctx.restore();
  }

  private static drawAurora(ctx: CanvasRenderingContext2D, camX: number, time: number) {
    ctx.save();
    ctx.globalCompositeOperation = "screen";

    const step = 4;
    const scroll = camX * 0.07;

    for (let x = 0; x < VIEW_W; x += step) {
      const wx = x + scroll;
      const wave1 = Math.sin(wx * 0.0085 + time * 0.55);
      const wave2 = Math.cos(wx * 0.017 - time * 0.38);
      const intensity = 0.45 + 0.55 * Math.max(0, Math.sin(wx * 0.005 + time * 0.25));
      const baseTop = 26 + wave1 * 18 + wave2 * 10;
      const ribbonH = 68 + Math.sin(wx * 0.013 + time * 0.42) * 26;

      // Cortina em 3 faixas pixeladas (esmeralda embaixo, ciano no meio, violeta no topo)
      const bands: { offset: number; h: number; color: string; alpha: number }[] = [
        { offset: 0, h: ribbonH * 0.32, color: "#a855f7", alpha: 0.12 * intensity },
        { offset: ribbonH * 0.26, h: ribbonH * 0.38, color: "#22d3ee", alpha: 0.18 * intensity },
        { offset: ribbonH * 0.58, h: ribbonH * 0.44, color: "#34d399", alpha: 0.24 * intensity },
      ];

      for (const band of bands) {
        ctx.globalAlpha = band.alpha;
        ctx.fillStyle = band.color;
        const y0 = Math.max(12, Math.round((baseTop + band.offset) / 2) * 2);
        const h0 = Math.max(4, Math.round(band.h / 2) * 2);
        ctx.fillRect(x, y0, step, h0);
      }
    }

    ctx.restore();
    ctx.globalAlpha = 1;
  }

  private static getNightClouds(): HTMLCanvasElement[] {
    if (this.cloudSprites) return this.cloudSprites;
    const list: HTMLCanvasElement[] = [];

    for (let v = 0; v < 4; v++) {
      const artW = 74 + v * 8;
      const artH = 26;
      const puffs = 5 + (v % 2);
      const peakT = v % 2 === 0 ? 0.36 : 0.64;
      const arr: { cx: number; cy: number; rx: number; ry: number }[] = [];

      for (let p = 0; p < puffs; p++) {
        const tP = p / (puffs - 1);
        const env = Math.max(0.26, Math.exp(-Math.pow(tP - peakT, 2) / 0.18));
        arr.push({
          cx: 12 + tP * (artW - 24),
          cy: 16 - env * 4 + (hash(v + 50, p) - 0.5) * 3,
          rx: 6 + env * 7.5,
          ry: 3 + env * 5.2,
        });
      }

      const canvas = document.createElement("canvas");
      canvas.width = artW;
      canvas.height = artH;
      const c = canvas.getContext("2d")!;
      const img = c.createImageData(artW, artH);
      const data = img.data;

      for (let py = 0; py < artH; py++) {
        const bayerRow = BAYER_4[py & 3];
        for (let px = 0; px < artW; px++) {
          let bestNy = 0;
          let hit = false;
          for (const pf of arr) {
            const nx = (px - pf.cx) / pf.rx;
            const ny = (py - pf.cy) / pf.ry;
            if (nx * nx + ny * ny <= 1) {
              hit = true;
              bestNy = Math.max(bestNy, ny);
            }
          }
          if (!hit) continue;
          const d = 0.5 + bestNy * 0.45 + (bayerRow[px & 3] - 0.5) * 0.2;
          const idx = (py * artW + px) * 4;
          if (d > 0.72) {
            data[idx] = 94;
            data[idx + 1] = 234;
            data[idx + 2] = 212;
            data[idx + 3] = 105;
          } else if (d > 0.45) {
            data[idx] = 30;
            data[idx + 1] = 58;
            data[idx + 2] = 95;
            data[idx + 3] = 135;
          } else {
            data[idx] = 15;
            data[idx + 1] = 23;
            data[idx + 2] = 42;
            data[idx + 3] = 150;
          }
        }
      }
      c.putImageData(img, 0, 0);
      list.push(canvas);
    }

    this.cloudSprites = list;
    return list;
  }

  private static drawNightClouds(ctx: CanvasRenderingContext2D, camX: number, time: number) {
    const sprites = this.getNightClouds();
    const span = VIEW_W + 320;
    const scroll = camX * 0.11 + time * 2.5;

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    for (let i = 0; i < 4; i++) {
      const sp = sprites[i % sprites.length];
      const dw = sp.width * SKY_PIXEL;
      const dh = sp.height * SKY_PIXEL;
      const cx = mod(i * (span / 4) + hash(i, 77) * 60 - scroll, span) - 160;
      const cy = 54 + hash(i, 78) * 84;
      ctx.globalAlpha = 0.75;
      ctx.drawImage(sp, Math.round(cx - dw / 2), Math.round(cy - dh / 2), dw, dh);
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  private static getFjordTile(): HTMLCanvasElement {
    if (this.fjordTile) return this.fjordTile;
    const w = 720;
    const h = VIEW_H;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const c = canvas.getContext("2d")!;

    // Camada traseira de picos nevados
    const backPeaks = [
      { cx: 80, topY: 165, hw: 120 },
      { cx: 250, topY: 140, hw: 145 },
      { cx: 455, topY: 170, hw: 135 },
      { cx: 635, topY: 148, hw: 125 },
    ];
    for (const pk of backPeaks) {
      for (let x = Math.max(0, pk.cx - pk.hw); x <= Math.min(w - 1, pk.cx + pk.hw); x += 2) {
        const t = Math.abs(x - pk.cx) / pk.hw;
        const jag = Math.floor((hash(x, pk.cx, 3) - 0.5) * 6);
        const ridgeY = Math.round((pk.topY + t * (h - pk.topY - 70) + jag) / 2) * 2;
        c.fillStyle = "#132036";
        c.fillRect(x, ridgeY, 2, h - ridgeY);
        // Face nevada voltada à esquerda/lua
        const snowDepth = Math.max(0, Math.round((1 - t * 2.1) * 34));
        if (snowDepth > 0) {
          c.fillStyle = x < pk.cx ? "#e2e8f0" : "#94a3b8";
          c.fillRect(x, ridgeY, 2, snowDepth);
        }
      }
    }

    // Camada frontal mais escura de fiordes com torre/cabana viking em silhueta
    const frontPeaks = [
      { cx: 160, topY: 215, hw: 160 },
      { cx: 380, topY: 205, hw: 160 },
      { cx: 590, topY: 222, hw: 170 },
    ];
    for (const pk of frontPeaks) {
      for (let x = Math.max(0, pk.cx - pk.hw); x <= Math.min(w - 1, pk.cx + pk.hw); x += 2) {
        const t = Math.abs(x - pk.cx) / pk.hw;
        const ridgeY = Math.round((pk.topY + t * 145) / 2) * 2;
        c.fillStyle = "#1c2d48";
        c.fillRect(x, ridgeY, 2, h - ridgeY);
        if (t < 0.25) {
          c.fillStyle = "#cbd5e1";
          c.fillRect(x, ridgeY, 2, 6);
        }
      }
    }

    // Silhueta discreta de casa comunal viking (com chifres/vigas no telhado) no topo do pico central
    const hx = 368;
    const hy = 192;
    c.fillStyle = "#0b1322";
    c.fillRect(hx, hy + 8, 26, 12);
    c.fillRect(hx - 4, hy + 6, 34, 4);
    c.fillRect(hx + 2, hy + 2, 22, 4);
    c.fillRect(hx - 4, hy + 2, 3, 5);
    c.fillRect(hx + 27, hy + 2, 3, 5);
    // Janelinhas quentes de fogueira viking
    c.fillStyle = "#fbbf24";
    c.fillRect(hx + 6, hy + 12, 3, 3);
    c.fillRect(hx + 17, hy + 12, 3, 3);

    // Base sólida
    c.fillStyle = "#0f1c30";
    c.fillRect(0, 320, w, h - 320);

    this.fjordTile = canvas;
    return canvas;
  }

  private static drawPixelSpruce(
    c: CanvasRenderingContext2D,
    cx: number,
    baseY: number,
    treeH: number,
    bodyColor: string,
    snowColor: string
  ) {
    const tiers = Math.max(4, Math.floor(treeH / 14));
    for (let t = 0; t < tiers; t++) {
      const k = t / tiers;
      const tierTop = Math.round((baseY - treeH + k * (treeH * 0.72)) / 2) * 2;
      const tierH = 18;
      const maxHalf = Math.round((6 + k * (treeH * 0.28)) / 2) * 2;
      for (let yy = 0; yy < tierH; yy += 2) {
        const hw = Math.max(2, Math.round((yy / tierH) * maxHalf));
        c.fillStyle = bodyColor;
        c.fillRect(cx - hw, tierTop + yy, hw * 2, 2);
        if (yy <= 2 && snowColor) {
          c.fillStyle = snowColor;
          c.fillRect(cx - hw, tierTop + yy, Math.max(2, Math.round(hw * 0.9)), 2);
        }
      }
    }
    c.fillStyle = "#08121e";
    c.fillRect(cx - 2, baseY - 8, 4, 8);
  }

  private static getPineTile(): HTMLCanvasElement {
    if (this.pineTile) return this.pineTile;
    const w = 640;
    const h = VIEW_H;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const c = canvas.getContext("2d")!;

    c.fillStyle = "#0b1c2c";
    c.fillRect(0, 344, w, h - 344);

    for (let i = 0; i < 16; i++) {
      const cx = i * 40 + 18 + Math.round((hash(i, 21) - 0.5) * 14);
      const treeH = 54 + Math.floor(hash(i, 22) * 46);
      const body = i % 2 === 0 ? "#0b1c2c" : "#163247";
      this.drawPixelSpruce(c, cx, 356, treeH, body, "#7dd3fc");
    }

    // Neve suave na base das árvores
    c.fillStyle = "#12263a";
    c.fillRect(0, 350, w, 50);

    this.pineTile = canvas;
    return canvas;
  }

  private static getMidPineTile(): HTMLCanvasElement {
    if (this.midPineTile) return this.midPineTile;
    const w = 640;
    const h = 110;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const c = canvas.getContext("2d")!;

    for (let i = 0; i < 10; i++) {
      const cx = i * 64 + 28 + Math.round((hash(i, 31) - 0.5) * 18);
      const treeH = 44 + Math.floor(hash(i, 32) * 34);
      this.drawPixelSpruce(c, cx, h + 6, treeH, "#06111e", "#bae6fd");
    }

    this.midPineTile = canvas;
    return canvas;
  }

  private static drawTiledCanvas(
    ctx: CanvasRenderingContext2D,
    tile: HTMLCanvasElement,
    scroll: number,
    yOffset = 0
  ) {
    const tw = tile.width;
    const first = Math.floor(scroll / tw);
    const count = Math.ceil(VIEW_W / tw) + 2;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    for (let i = 0; i < count; i++) {
      const ti = first + i;
      const x = Math.floor(ti * tw - scroll);
      ctx.drawImage(tile, x, yOffset);
    }
    ctx.restore();
  }

  static drawMidground(ctx: CanvasRenderingContext2D, camX: number) {
    const tile = this.getMidPineTile();
    this.drawTiledCanvas(ctx, tile, camX * 0.55, VIEW_H - tile.height + 8);
  }

  /* ================================================================ */
  /*  Neve e faíscas da aurora                                         */
  /* ================================================================ */

  private static makeSnow(count: number, front: boolean): SnowFlake[] {
    return Array.from({ length: count }, (_, i) => {
      const spark = !front && i % 4 === 0;
      const seed = front ? i + 200 : i + 10;
      return {
        baseX: hash(seed, 1) * 1400,
        baseY: hash(seed, 2) * VIEW_H,
        par: front ? 1.25 + hash(seed, 3) * 0.45 : 0.25 + hash(seed, 3) * 0.65,
        speed: front ? 0.8 + hash(seed, 4) * 0.7 : 0.45 + hash(seed, 4) * 0.8,
        phase: hash(seed, 5) * Math.PI * 2,
        size: front ? 3 : spark ? 2 : 2,
        kind: spark ? "spark" : "snow",
        color: spark ? "#5eead4" : i % 2 === 0 ? "#f1f5f9" : "#bae6fd",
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
      ? (this.frontSnow ?? (this.frontSnow = this.makeSnow(14, true)))
      : (this.backSnow ?? (this.backSnow = this.makeSnow(36, false)));
    const span = VIEW_W + 60;
    const baseAlpha = front ? 0.72 : 0.88;

    for (const f of list) {
      if (f.kind === "snow") {
        const x =
          mod(f.baseX - camX * f.par - time * (10 + f.speed * 10), span) -
          30 +
          Math.sin(time * 1.4 + f.phase) * 7;
        const y = mod(f.baseY + time * (18 + f.speed * 18), VIEW_H + 24) - 12;
        ctx.globalAlpha = baseAlpha;
        ctx.fillStyle = f.color;
        ctx.fillRect(Math.round(x), Math.round(y), f.size, f.size);
      } else {
        const x = mod(f.baseX - camX * f.par + Math.sin(time * 0.6 + f.phase) * 14, span) - 30;
        const y = f.baseY * 0.85 + 24 + Math.sin(time * 0.9 + f.phase) * 10;
        const tw = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(time * 2.6 + f.phase));
        ctx.globalAlpha = tw * 0.8;
        ctx.fillStyle = f.color;
        ctx.fillRect(Math.round(x), Math.round(y), 2, 2);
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
  /*  Pedestal da Câmera                                               */
  /* ================================================================ */

  static drawCameraPickup(
    ctx: CanvasRenderingContext2D,
    pickup: CameraPickupConfig | undefined,
    time: number
  ) {
    if (!pickup || pickup.collected) return;
    this.ensureSprites();

    const floatY = Math.sin(time * 3.2) * 4;
    const cx = pickup.x;
    const cy = pickup.y + floatY;

    // Halo pulsante dourado + ciano
    const r = 28 + Math.sin(time * 4) * 4;
    const glow = ctx.createRadialGradient(cx, cy, 4, cx, cy, r);
    glow.addColorStop(0, "rgba(253, 224, 71, 0.55)");
    glow.addColorStop(0.55, "rgba(94, 234, 212, 0.25)");
    glow.addColorStop(1, "rgba(94, 234, 212, 0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    // Pedestal de pedra Berk sob a câmera
    const px = Math.round(pickup.x - 14);
    const py = Math.round(pickup.y + 20);
    ctx.fillStyle = BERK.outline;
    ctx.fillRect(px - 1, py - 1, 30, 19);
    ctx.fillStyle = BERK.stoneMid;
    ctx.fillRect(px, py, 28, 17);
    ctx.fillStyle = BERK.outline;
    ctx.fillRect(px - 3, py - 5, 34, 7);
    ctx.fillStyle = BERK.stoneLight;
    ctx.fillRect(px - 2, py - 4, 32, 5);
    ctx.fillStyle = BERK.rim;
    ctx.fillRect(px - 1, py - 4, 30, 1);
    ctx.fillStyle = BERK.mossLight;
    ctx.fillRect(Math.round(pickup.x - 3), Math.round(pickup.y + 24), 6, 2);

    // Câmera pixel art (22x16)
    const cam = this.cameraCanvas!;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(
      cam,
      Math.round(cx - cam.width),
      Math.round(cy - cam.height),
      cam.width * 2,
      cam.height * 2
    );
    ctx.restore();

    // Brilhos orbitando
    ctx.fillStyle = "#fde68a";
    for (let i = 0; i < 3; i++) {
      const a = time * 2.1 + (i * Math.PI * 2) / 3;
      const sx = Math.round(cx + Math.cos(a) * 19);
      const sy = Math.round(cy + Math.sin(a) * 11);
      ctx.fillRect(sx - 1, sy, 3, 1);
      ctx.fillRect(sx, sy - 1, 1, 3);
    }

    // Plaquinha translúcida acima do pedestal no estilo da Fase 1
    const label = "PEGAR CÂMERA";
    ctx.font = "bold 10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const tw = ctx.measureText(label).width + 16;
    const ly = pickup.y - 30 + floatY * 0.6;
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
  /*  Dragões (Terror Terrível & Fúria da Noite)                       */
  /* ================================================================ */

  static drawDragons(
    ctx: CanvasRenderingContext2D,
    enemies: DragonEnemy[],
    left: number,
    right: number,
    time: number
  ) {
    this.ensureSprites();

    for (const enemy of enemies) {
      if (enemy.state === "gone") continue;
      if (enemy.x + enemy.w < left || enemy.x > right) continue;

      const isTerror = enemy.kind === "terrible_terror";
      const bank = isTerror
        ? enemy.hitFlashTimer > 0
          ? this.terrorWhiteFrames!
          : this.terrorFrames!
        : enemy.hitFlashTimer > 0
          ? this.furyWhiteFrames!
          : this.furyFrames!;

      let frameIdx = 0;
      if (isTerror) {
        if (enemy.state === "fleeing") {
          frameIdx = 2;
        } else if (enemy.state === "stunned") {
          frameIdx = 0;
        } else {
          frameIdx = Math.floor(enemy.animTimer * 7) % 2;
        }
      } else {
        frameIdx = Math.floor(enemy.animTimer * (enemy.state === "fleeing" ? 12 : 6)) % 3;
      }

      const sprite = bank[frameIdx];
      const dw = sprite.width * SKY_PIXEL;
      const dh = sprite.height * SKY_PIXEL;
      const cx = enemy.x + enemy.w / 2;
      const cy = enemy.y + enemy.h / 2;

      // Sombra suave sob dragão terrestre ou voador
      if (enemy.state !== "fleeing") {
        ctx.fillStyle = "rgba(2, 6, 20, 0.35)";
        ctx.beginPath();
        ctx.ellipse(Math.round(cx), Math.round(enemy.y + enemy.h + 1), dw * 0.34, 2.5, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.translate(Math.round(cx), Math.round(cy));
      if (enemy.facing === "left") ctx.scale(-1, 1);
      if (enemy.state === "fleeing") {
        ctx.globalAlpha = Math.max(0, 1 - enemy.fleeTimer / 1.4);
      }
      ctx.drawImage(sprite, -Math.round(dw / 2), -Math.round(dh / 2), dw, dh);
      ctx.restore();

      // Estrelinhas orbitando enquanto tonto/ofuscado
      if (enemy.state === "stunned") {
        ctx.fillStyle = "#fde047";
        for (let i = 0; i < 3; i++) {
          const a = time * 5.2 + (i * Math.PI * 2) / 3;
          const sx = Math.round(cx + Math.cos(a) * 18);
          const sy = Math.round(enemy.y - 8 + Math.sin(a) * 5);
          ctx.fillRect(sx - 2, sy, 5, 1);
          ctx.fillRect(sx, sy - 2, 1, 5);
        }
      }
    }
  }

  /* ================================================================ */
  /*  Câmera na Mão, Cone do Flash e Fotos Polaroid                    */
  /* ================================================================ */

  static drawPlayerCameraAndFlash(
    ctx: CanvasRenderingContext2D,
    player: Player,
    combat: CombatRenderState
  ) {
    this.ensureSprites();
    const cam = this.cameraCanvas!;

    // Mini câmera nas mãos (ou presa ao quadril quando sem disparar)
    if (combat.cameraFlash.hasCamera) {
      const firing = combat.cameraFlash.burstTimer > 0;
      const dir = player.facing === "right" ? 1 : -1;
      const hx = player.x + player.w / 2 + dir * (firing ? 11 : 4);
      const hy = player.y + (firing ? player.h * 0.42 : player.h * 0.62);
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(cam, Math.round(hx - 6), Math.round(hy - 4), 12, 9);
      ctx.restore();
    }

    // Cone de clarão em pixel art com dithering Bayer
    const burst = combat.cameraFlash.lastBurst;
    if (combat.cameraFlash.burstTimer > 0 && burst) {
      const k = combat.cameraFlash.burstTimer / FLASH_ACTIVE_DURATION;
      const dir = burst.facing === "right" ? 1 : -1;

      ctx.save();
      ctx.globalCompositeOperation = "screen";

      // Estrela brilhante na lente
      const starR = 14 + k * 14;
      ctx.fillStyle = `rgba(255, 251, 235, ${0.85 * k})`;
      ctx.fillRect(Math.round(burst.x - starR), Math.round(burst.y - 2), Math.round(starR * 2), 4);
      ctx.fillRect(Math.round(burst.x - 2), Math.round(burst.y - starR), 4, Math.round(starR * 2));

      // Feixe em degraus de pixel art (alcance 148px)
      const step = 4;
      for (let dist = 0; dist <= FLASH_RANGE_X; dist += step) {
        const t = dist / FLASH_RANGE_X;
        const halfH =
          FLASH_HALF_HEIGHT_NEAR +
          t * (FLASH_HALF_HEIGHT_FAR - FLASH_HALF_HEIGHT_NEAR);
        const fade = (1 - t * 0.85) * k;
        const x = Math.round(burst.x + dist * dir - (dir < 0 ? step : 0));

        ctx.fillStyle = `rgba(254, 249, 195, ${0.42 * fade})`;
        ctx.fillRect(x, Math.round(burst.y - halfH * 0.6), step, Math.round(halfH * 1.2));

        ctx.fillStyle = `rgba(94, 234, 212, ${0.22 * fade})`;
        ctx.fillRect(x, Math.round(burst.y - halfH), step, Math.round(halfH * 2));
      }

      ctx.restore();
    }

    // Polaroids flutuantes quando um dragão é fotografado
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
    // Clarão rápido sutil na tela inteira ao bater o flash
    if (combat.cameraFlash.burstTimer > 0) {
      const k = combat.cameraFlash.burstTimer / FLASH_ACTIVE_DURATION;
      ctx.fillStyle = `rgba(255, 251, 235, ${0.14 * k})`;
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    }

    const showShields = combat.maxShields > 0;
    const showCamera = combat.hasCameraPickup || combat.cameraFlash.hasCamera;

    // Pílula única compacta e translúcida (escudos + câmera) no estilo da Fase 1
    if (showShields || showCamera) {
      this.ensureSprites();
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
        const cam = this.cameraCanvas!;
        ctx.save();
        ctx.imageSmoothingEnabled = false;
        ctx.globalAlpha = hasCam ? 1 : 0.45;
        ctx.drawImage(cam, Math.round(curX), py + 10, cam.width, cam.height);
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
      const a = Math.min(1, combat.cameraToastTimer / 0.6, (3.4 - combat.cameraToastTimer) / 0.25 + 0.01);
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
