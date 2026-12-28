// components/Game/engine/NordicRenderer.ts

import { CameraPickupConfig, DragonKind, Rect } from "../types/game.types";
import { Player } from "../entities/Player";
import { DragonEnemy } from "../entities/DragonEnemy";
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

  private static terrorFrames: HTMLCanvasElement[] | null = null;
  private static terrorWhiteFrames: HTMLCanvasElement[] | null = null;
  private static furyFrames: HTMLCanvasElement[] | null = null;
  private static furyWhiteFrames: HTMLCanvasElement[] | null = null;
  private static cameraCanvas: HTMLCanvasElement | null = null;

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
  /*  Plataformas Nórdicas com Runas, Neve e Escudos Vikings           */
  /* ================================================================ */

  private static readonly PLAT_PAD = { x: 6, top: 14, bottom: 26 };

  static drawPlatform(
    ctx: CanvasRenderingContext2D,
    plat: Rect,
    rs: number,
    hashFn: (a: number, b?: number, c?: number) => number
  ) {
    const key = `nordic|${plat.x}|${plat.y}|${plat.w}|${plat.h}|${rs}`;
    let bmp = this.platformCache.get(key);
    if (!bmp) {
      const pad = this.PLAT_PAD;
      const w = Math.floor(plat.w);
      const h = Math.floor(plat.h);
      const seed = Math.floor(plat.x * 7 + plat.y * 13);

      bmp = document.createElement("canvas");
      bmp.width = Math.ceil((w + pad.x * 2) * rs);
      bmp.height = Math.ceil((h + pad.top + pad.bottom) * rs);
      const c = bmp.getContext("2d")!;
      c.scale(rs, rs);
      c.translate(pad.x, pad.top);

      // Sombra projetada
      c.fillStyle = "rgba(2, 6, 18, 0.42)";
      c.fillRect(3, 5, w, h);

      // Basalto nórdico escuro
      const stone = c.createLinearGradient(0, 0, 0, h);
      stone.addColorStop(0, "#263449");
      stone.addColorStop(1, "#0f172a");
      c.fillStyle = stone;
      c.fillRect(0, 0, w, h);

      // Tijolos + runas brilhantes em ciano
      const rowH = 10;
      const brickW = 24;
      for (let r = 0; r * rowH < h; r++) {
        const y0 = r * rowH;
        const bh = Math.min(rowH, h - y0);
        const off = (r % 2) * (brickW / 2);
        for (let bx = -off; bx < w; bx += brickW) {
          const x0 = Math.max(0, bx);
          const x1 = Math.min(w, bx + brickW);
          if (x1 <= x0) continue;
          const v = hashFn(seed, r, Math.floor(bx));
          if (v > 0.65) {
            c.fillStyle = "rgba(186, 230, 253, 0.08)";
            c.fillRect(x0, y0, x1 - x0, bh);
          } else if (v < 0.28) {
            c.fillStyle = "rgba(2, 6, 23, 0.24)";
            c.fillRect(x0, y0, x1 - x0, bh);
          }
          c.fillStyle = "rgba(2, 6, 23, 0.55)";
          c.fillRect(x0, y0 + bh - 1, x1 - x0, 1);
          if (bx >= 0) c.fillRect(bx, y0, 1, bh);

          // Runas vikings brilhantes ocasionais em tijolos visíveis
          if (r >= 0 && bh >= 8 && x1 - x0 >= 14 && v > 0.78 && y0 + 2 >= 6) {
            const rx = Math.floor((x0 + x1) / 2);
            const ry = y0 + 2;
            c.fillStyle = hashFn(seed, r, 99) > 0.5 ? "#38bdf8" : "#5eead4";
            c.fillRect(rx, ry, 1, 5);
            c.fillRect(rx + 1, ry + 1, 2, 1);
            c.fillRect(rx - 1, ry + 3, 2, 1);
          }
        }
      }

      // Contorno de luz gélida
      c.fillStyle = "rgba(186, 230, 253, 0.14)";
      c.fillRect(0, 0, 1, h);
      c.fillStyle = "rgba(2, 6, 23, 0.45)";
      c.fillRect(w - 2, 0, 2, h);
      c.fillRect(0, h - 2, w, 2);

      // Camada de neve no topo + pingentes de gelo
      c.fillStyle = "#cbd5e1";
      c.fillRect(0, 0, w, 6);
      c.fillStyle = "#f8fafc";
      c.fillRect(0, 0, w, 3);
      c.fillStyle = "#e0f2fe";
      c.fillRect(0, -1, w, 1);

      for (let x = 0; x < w; x += 4) {
        const iv = hashFn(seed, x, 41);
        if (iv > 0.58) {
          const dropH = iv > 0.85 ? 9 : 5;
          c.fillStyle = "#cbd5e1";
          c.fillRect(x, 6, 3, dropH);
          c.fillStyle = "#bae6fd";
          c.fillRect(x + 1, 6 + dropH, 1, 3);
        }
      }

      // Pequenos escudos vikings decorativos nas plataformas largas
      if (w >= 140) {
        const shieldCount = w >= 240 ? 2 : 1;
        for (let si = 0; si < shieldCount; si++) {
          const sx =
            shieldCount === 1
              ? Math.floor(w * 0.5)
              : Math.floor(w * (si === 0 ? 0.25 : 0.78));
          this.drawMiniShield(c, sx - 6, -12, si % 2 === 0 ? "#38bdf8" : "#ef4444");
        }
      }

      this.platformCache.set(key, bmp);
    }

    const pad = this.PLAT_PAD;
    ctx.drawImage(
      bmp,
      plat.x - pad.x,
      plat.y - pad.top,
      bmp.width / rs,
      bmp.height / rs
    );
  }

  private static drawMiniShield(
    c: CanvasRenderingContext2D,
    x: number,
    y: number,
    paint: string
  ) {
    // Escudo redondo viking pixel art (12x12)
    c.fillStyle = "#0f172a";
    c.fillRect(x + 3, y, 6, 12);
    c.fillRect(x, y + 3, 12, 6);
    c.fillRect(x + 1, y + 1, 10, 10);

    c.fillStyle = "#94a3b8";
    c.fillRect(x + 2, y + 1, 8, 10);
    c.fillRect(x + 1, y + 2, 10, 8);

    c.fillStyle = paint;
    c.fillRect(x + 2, y + 2, 4, 4);
    c.fillRect(x + 6, y + 6, 4, 4);
    c.fillStyle = "#e2e8f0";
    c.fillRect(x + 6, y + 2, 4, 4);
    c.fillRect(x + 2, y + 6, 4, 4);

    // Bossa central de ferro
    c.fillStyle = "#475569";
    c.fillRect(x + 4, y + 4, 4, 4);
    c.fillStyle = "#f8fafc";
    c.fillRect(x + 5, y + 5, 2, 2);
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

    // Pedestal de pedra sob a câmera
    ctx.fillStyle = "#334155";
    ctx.fillRect(Math.round(pickup.x - 14), Math.round(pickup.y + 20), 28, 17);
    ctx.fillStyle = "#475569";
    ctx.fillRect(Math.round(pickup.x - 16), Math.round(pickup.y + 16), 32, 5);
    ctx.fillStyle = "#5eead4";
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

    // Plaquinha acima do pedestal
    const label = "📷 PEGAR CÂMERA";
    ctx.font = "bold 10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const tw = ctx.measureText(label).width + 14;
    const ly = pickup.y - 30 + floatY * 0.6;
    ctx.fillStyle = "rgba(6, 16, 31, 0.85)";
    ctx.fillRect(Math.round(cx - tw / 2), Math.round(ly - 9), Math.round(tw), 18);
    ctx.strokeStyle = "#fde047";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(Math.round(cx - tw / 2), Math.round(ly - 9), Math.round(tw), 18);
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

    // Pílula de Escudos Vikings (à direita do contador de corações)
    if (combat.maxShields > 0) {
      const sx = 114;
      const sy = 12;
      const sw = 20 + combat.maxShields * 20;
      ctx.fillStyle = "rgba(6, 16, 31, 0.78)";
      this.roundRect(ctx, sx, sy, sw, 34, 12);
      ctx.fill();
      ctx.strokeStyle = "rgba(56, 189, 248, 0.65)";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      for (let i = 0; i < combat.maxShields; i++) {
        const px = sx + 12 + i * 20;
        const py = sy + 11;
        const active = i < combat.shields;
        ctx.fillStyle = active ? "#38bdf8" : "#1e293b";
        ctx.fillRect(px + 2, py, 8, 12);
        ctx.fillRect(px, py + 2, 12, 8);
        if (active) {
          ctx.fillStyle = "#e0f2fe";
          ctx.fillRect(px + 2, py + 2, 4, 4);
          ctx.fillStyle = "#fbbf24";
          ctx.fillRect(px + 4, py + 4, 4, 4);
        } else {
          ctx.strokeStyle = "#475569";
          ctx.lineWidth = 1;
          ctx.strokeRect(px + 1, py + 1, 10, 10);
        }
      }
    }

    // Pílula da Câmera com indicador de recarga
    const showCamera = combat.hasCameraPickup || combat.cameraFlash.hasCamera;
    if (showCamera) {
      const cx = combat.maxShields > 0 ? 114 + 20 + combat.maxShields * 20 + 8 : 114;
      const cy = 12;
      const ready = combat.cameraFlash.isReady();
      const hasCam = combat.cameraFlash.hasCamera;
      const cw = hasCam ? 96 : 56;

      ctx.fillStyle = "rgba(6, 16, 31, 0.78)";
      this.roundRect(ctx, cx, cy, cw, 34, 12);
      ctx.fill();
      ctx.strokeStyle = !hasCam
        ? "rgba(148, 163, 184, 0.45)"
        : ready
          ? "rgba(253, 224, 71, 0.85)"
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

    // Aviso ao coletar a câmera
    if (combat.cameraToastTimer > 0) {
      const a = Math.min(1, combat.cameraToastTimer / 0.6, (3.4 - combat.cameraToastTimer) / 0.25 + 0.01);
      const text = "📷 Câmera equipada! Use FLASH [F] nos dragões ✨";
      ctx.font = "bold 12px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const tw = ctx.measureText(text).width + 28;
      const ty = 72 - (1 - a) * 8;
      ctx.globalAlpha = Math.max(0, a);
      ctx.fillStyle = "rgba(6, 16, 31, 0.88)";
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
