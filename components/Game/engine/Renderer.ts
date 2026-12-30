// components/Game/engine/Renderer.ts

import { LevelConfig, Rect } from "../types/game.types";
import { Player } from "../entities/Player";
import { AssetManager } from "./AssetManager";
import { Camera2D } from "./Camera2D";
import {
  LUNAR_IMAGE_SRCS,
  LunarGardenRenderer,
} from "../fase5/LunarGardenRenderer";
import { LunarTileset } from "../fase5/LunarTileset";
import { CameraFlashSystem } from "../fase5/CameraFlashSystem";
import { ShadowEnemySystem } from "../fase5/ShadowEnemySystem";

export interface LunarRenderState {
  cameraSystem: CameraFlashSystem;
  shadows: ShadowEnemySystem;
  shields: number;
  maxShields: number;
  cameraToastTimer: number;
}

/** Tamanho "lógico" da tela do jogo. O canvas pode ter mais pixels (ex.: 1600x800) para ficar nítido. */
export const GAME_VIEW = { width: 800, height: 400 } as const;

const PLAYER_SRC = "/sprites/player_sheet.png";
const PROPS_SRC = "/sprites/partner_goal.png";
const BG_RUINS_SRC = "/sprites/bg_ruins.png";
const BG_ROSES_SRC = "/sprites/bg_roses_layer.png";

/** Ordem dos objetos em partner_goal.png (da esquerda para a direita). */
const PROP = { BLOCK: 0, BUSH: 1, HEART: 2, ARCH: 3 } as const;

/** Altura (px lógicos) da personagem parada. As outras poses usam a mesma escala. */
const PLAYER_HEIGHT = 52;

/** Tamanho lógico de cada pixel da pixel art do céu (sol, nuvens e estrelas). */
const SKY_PIXEL = 2;

/** Matriz de Bayer 4x4 normalizada [0, 1) para dithering retrô no céu. */
const BAYER_4 = [
  [0 / 16, 8 / 16, 2 / 16, 10 / 16],
  [12 / 16, 4 / 16, 14 / 16, 6 / 16],
  [3 / 16, 11 / 16, 1 / 16, 9 / 16],
  [15 / 16, 7 / 16, 13 / 16, 5 / 16],
] as const;

interface CloudSpritePair {
  base: HTMLCanvasElement;
  rim: HTMLCanvasElement;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
  color: string;
  gravity: number;
}

interface Ambient {
  baseX: number;
  baseY: number;
  par: number;
  speed: number;
  phase: number;
  size: number;
  kind: "petal" | "fly";
  color: string;
}

export class Renderer {
  private static time = 0;
  private static lastNow = 0;
  private static rs = 1; // pixels reais por pixel lógico

  // Estado de efeitos
  private static levelRef: LevelConfig | null = null;
  private static seenCollected = new Set<string>();
  private static particles: Particle[] = [];
  private static stepTimer = 0;
  private static prevGrounded = false;
  private static airVy = 0;
  private static lastPlayerX = 0;
  private static prevAllCollected = false;
  private static hudPulse = 0;
  private static toastTimer = 0;

  // Caches
  private static platformCache = new Map<string, HTMLCanvasElement>();
  private static tintedBush = new WeakMap<HTMLCanvasElement, HTMLCanvasElement>();
  private static silhouettes = new WeakMap<HTMLCanvasElement, HTMLCanvasElement>();
  private static outlines = new WeakMap<HTMLCanvasElement, HTMLCanvasElement>();
  private static ambient: Ambient[] | null = null;
  private static frontPetals: Ambient[] | null = null;
  private static pixelSunFrames: HTMLCanvasElement[] | null = null;
  private static pixelCloudSprites: CloudSpritePair[] | null = null;

  /** Opcional: chame ao trocar de fase para limpar partículas. */
  static reset() {
    this.levelRef = null;
    this.seenCollected.clear();
    this.particles = [];
    this.prevAllCollected = false;
    this.toastTimer = 0;
    this.hudPulse = 0;
  }

  static draw(
    ctx: CanvasRenderingContext2D,
    canvas: HTMLCanvasElement,
    level: LevelConfig,
    player: Player,
    allCollected: boolean,
    camera?: Camera2D,
    lunar?: LunarRenderState
  ) {
    // ---- tempo (independe do FPS) ----
    const now = performance.now();
    const dt = this.lastNow === 0 ? 0.016 : Math.min(0.05, (now - this.lastNow) / 1000);
    this.lastNow = now;
    this.time += dt;

    const isLunar = level.theme.biome === "lunar_garden";

    AssetManager.preload({
      sheets: [PLAYER_SRC, PROPS_SRC],
      images: isLunar ? LUNAR_IMAGE_SRCS : [BG_RUINS_SRC, BG_ROSES_SRC],
    });

    // ---- escala: o jogo sempre pensa em 800x400, o canvas pode ter mais pixels ----
    const rs = canvas.width / GAME_VIEW.width;
    this.rs = rs;
    ctx.setTransform(rs, 0, 0, rs, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, GAME_VIEW.width, GAME_VIEW.height);

    if (this.levelRef !== level) {
      this.reset();
      this.levelRef = level;
      this.prevGrounded = player.isGrounded;
      this.lastPlayerX = player.x;
    }

    const camX = camera ? Math.round(camera.x * rs) / rs : 0;
    const accent = level.theme.accent;

    this.updateEffects(dt, level, player, allCollected);

    // 1. Cenário (fundo)
    if (isLunar) {
      LunarGardenRenderer.drawBackground(ctx, camX, this.time, this.rs);
    } else {
      this.drawBackground(ctx, camX, level);
      this.drawMidground(ctx, camX);
      this.drawAmbient(ctx, camX, this.ambient ?? (this.ambient = this.makeAmbient(30)), 1);
    }

    // 2. Mundo
    ctx.save();
    ctx.translate(-camX, 0);

    const left = camX - 80;
    const right = camX + GAME_VIEW.width + 80;

    if (isLunar && level.lunarDecors && level.lunarDecors.length > 0) {
      LunarTileset.drawDecors(ctx, level.lunarDecors, left, right, this.time, this.rs);
    }

    for (const plat of level.platforms) {
      if (plat.x + plat.w < left || plat.x > right) continue;
      if (isLunar) {
        LunarTileset.drawPlatform(ctx, plat, this.rs);
      } else {
        this.drawPlatform(ctx, plat, accent);
      }
    }

    if (isLunar && lunar) {
      lunar.shadows.drawProps(ctx, left, right, this.rs);
    }

    for (const item of level.collectibles) {
      if (item.collected || item.x < left || item.x > right) continue;
      const floatY = Math.sin(this.time * 2.5 + item.x * 0.03) * 4;
      this.drawCollectible(ctx, item.x, item.y + floatY, accent);
    }

    if (
      isLunar &&
      lunar &&
      level.cameraPickup &&
      level.cameraPickup.x >= left &&
      level.cameraPickup.x <= right
    ) {
      lunar.cameraSystem.drawPickup(ctx, level.cameraPickup, this.time, this.rs);
    }

    this.drawGoal(ctx, level, allCollected, accent);

    if (isLunar && lunar) {
      lunar.shadows.drawShadows(ctx, left, right, this.rs);
    }

    this.drawPlayerShadow(ctx, player, level.platforms);
    this.drawGhosts(ctx, player, lunar);
    this.drawPlayer(ctx, player, lunar);
    this.drawParticles(ctx, this.particles);

    ctx.restore();

    // 3. Atmosfera em primeiro plano + vinheta
    if (isLunar) {
      LunarGardenRenderer.drawForegroundFireflies(ctx, camX, this.time);
    } else {
      this.drawAmbient(ctx, camX, this.frontPetals ?? (this.frontPetals = this.makeFront(9)), 0.7);
    }
    this.drawVignette(ctx);

    // 4. Interface
    this.drawHUD(ctx, level, player, allCollected, accent);
    if (isLunar && lunar) {
      lunar.cameraSystem.drawHudAndScreenFlash(
        ctx,
        lunar.shields,
        lunar.maxShields,
        lunar.cameraToastTimer,
        this.rs
      );
    }
  }

  /* ================================================================ */
  /*  Utilidades                                                       */
  /* ================================================================ */

  private static hash(a: number, b = 0, c = 0): number {
    let h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  }

  private static mod(a: number, m: number) {
    return ((a % m) + m) % m;
  }

  private static snap(v: number) {
    return Math.round(v * this.rs) / this.rs;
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

  /** Desenha um quadro de uma folha com altura lógica `targetH` e a base no ponto (cx, bottom). */
  private static drawProp(
    ctx: CanvasRenderingContext2D,
    frameIndex: number,
    centerX: number,
    bottomY: number,
    targetH: number,
    flip = false
  ): { w: number; h: number } | null {
    const sheet = AssetManager.getSpriteSheet(PROPS_SRC);
    const frame = sheet?.frames[frameIndex];
    if (!sheet || !frame) return null;
    const baked = AssetManager.getScaledFrame(PROPS_SRC, frameIndex, (targetH * this.rs) / frame.h);
    if (!baked) return null;

    const w = baked.width / this.rs;
    const h = baked.height / this.rs;
    ctx.save();
    ctx.translate(this.snap(centerX), this.snap(bottomY));
    if (flip) ctx.scale(-1, 1);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(baked, -w / 2, -h, w, h);
    ctx.restore();
    return { w, h };
  }

  /* ================================================================ */
  /*  Efeitos (poeira, brilho ao coletar, avisos)                       */
  /* ================================================================ */

  private static spawn(p: Partial<Particle> & { x: number; y: number }) {
    this.particles.push({
      vx: 0,
      vy: 0,
      size: 2,
      life: 0.5,
      maxLife: 0.5,
      color: "#e9d5ff",
      gravity: 0,
      ...p,
    });
  }

  private static updateEffects(
    dt: number,
    level: LevelConfig,
    player: Player,
    allCollected: boolean
  ) {
    // Respawn (teleporte): limpa o rastro
    if (Math.abs(player.x - this.lastPlayerX) > 250) {
      this.particles = [];
      this.prevGrounded = player.isGrounded;
    }
    this.lastPlayerX = player.x;

    const feetX = player.x + player.w / 2;
    const feetY = player.y + player.h;
    const dir = player.facing === "left" ? -1 : 1;

    // Passos
    if (player.isGrounded && Math.abs(player.vx) > 60) {
      this.stepTimer -= dt;
      if (this.stepTimer <= 0) {
        this.stepTimer = 0.11;
        this.spawn({
          x: feetX - dir * 7 + (this.hash(this.time * 1000) - 0.5) * 4,
          y: feetY - 1,
          vx: -dir * (14 + this.hash(this.time * 777) * 16),
          vy: -(10 + this.hash(this.time * 555) * 18),
          size: 2 + Math.floor(this.hash(this.time * 333) * 2),
          life: 0.38,
          maxLife: 0.38,
          color: "#ead9ff",
          gravity: 30,
        });
      }
    } else {
      this.stepTimer = 0;
    }

    // Pulo e aterrissagem
    if (this.prevGrounded && !player.isGrounded && player.vy < 0) {
      for (let i = 0; i < 6; i++) {
        this.spawn({
          x: feetX + (i - 2.5) * 3,
          y: feetY - 1,
          vx: (i - 2.5) * 16,
          vy: -(10 + this.hash(i, 3) * 20),
          size: 2,
          life: 0.4,
          maxLife: 0.4,
          color: "#ead9ff",
          gravity: 40,
        });
      }
    }
    if (!this.prevGrounded && player.isGrounded) {
      const power = Math.min(1, Math.max(0.35, this.airVy / 650));
      const n = Math.round(6 + power * 8);
      for (let i = 0; i < n; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        this.spawn({
          x: feetX + side * (3 + this.hash(i, 5) * 8),
          y: feetY - 1,
          vx: side * (30 + this.hash(i, 6) * 70 * power),
          vy: -(14 + this.hash(i, 7) * 40 * power),
          size: 2 + Math.floor(this.hash(i, 8) * 2),
          life: 0.5,
          maxLife: 0.5,
          color: "#ead9ff",
          gravity: 90,
        });
      }
    }
    this.airVy = player.isGrounded ? 0 : Math.max(this.airVy, player.vy);
    this.prevGrounded = player.isGrounded;

    // Coleta de coração: explosão de brilhos + pulso no HUD
    for (const item of level.collectibles) {
      if (item.collected && !this.seenCollected.has(item.id)) {
        this.seenCollected.add(item.id);
        this.hudPulse = 1;
        const colors = ["#fb7185", "#fde68a", "#ffffff", "#f43f5e"];
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * Math.PI * 2 + this.hash(i, 1) * 0.4;
          const sp = 50 + this.hash(i, 2) * 90;
          this.spawn({
            x: item.x,
            y: item.y,
            vx: Math.cos(a) * sp,
            vy: Math.sin(a) * sp - 20,
            size: 2 + Math.floor(this.hash(i, 3) * 2),
            life: 0.7,
            maxLife: 0.7,
            color: colors[i % colors.length],
            gravity: 120,
          });
        }
      }
    }

    // Aviso quando o arco é liberado
    if (allCollected && !this.prevAllCollected) this.toastTimer = 3.2;
    this.prevAllCollected = allCollected;
    this.toastTimer = Math.max(0, this.toastTimer - dt);
    this.hudPulse = Math.max(0, this.hudPulse - dt * 3);

    // Atualiza partículas
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
  }

  private static drawParticles(ctx: CanvasRenderingContext2D, list: Particle[]) {
    for (const p of list) {
      const k = Math.max(0, p.life / p.maxLife);
      ctx.globalAlpha = k * 0.9;
      ctx.fillStyle = p.color;
      const s = Math.max(1, p.size * (0.5 + k * 0.5));
      ctx.fillRect(this.snap(p.x - s / 2), this.snap(p.y - s / 2), s, s);
    }
    ctx.globalAlpha = 1;
  }

  /* ================================================================ */
  /*  Cenário                                                          */
  /* ================================================================ */

  private static drawBackground(
    ctx: CanvasRenderingContext2D,
    camX: number,
    level: LevelConfig
  ) {
    const W = GAME_VIEW.width;
    const H = GAME_VIEW.height;
    const progress = Math.min(
      1,
      Math.max(0, camX / Math.max(1, level.worldWidth - W))
    );

    // 1. Céu em gradiente (variação sutil por fase) + estrelas discretas (0.00x–0.02x)
    const { sunX, sunY } = this.getSunPosition(camX, level, progress);
    this.drawSky(ctx, camX, level, sunX);

    // 2. Sol em pixel art (único na fase, parallax 0.045x + leve descida)
    this.drawParallaxSun(ctx, sunX, sunY);

    // 3. Nuvens em duas camadas de profundidade (0.08x e 0.13x + deriva contínua)
    this.drawParallaxClouds(ctx, camX, sunX, sunY);

    // 4. Colinas, gazebos e arcos recortados (0.20x) — o sol brilha por trás dos arcos
    this.drawTiledLayer(ctx, BG_RUINS_SRC, camX * 0.2);

    // 5. Névoa atmosférica + vazamento suave da luz do sol sobre os arcos
    this.drawAtmosphericHaze(ctx, sunX, sunY);

    // 6. Jardim de rosas em primeiro plano (0.38x)
    this.drawTiledLayer(ctx, BG_ROSES_SRC, camX * 0.38);

    // 7. Véu: escurece levemente a parte de baixo, onde ficam plataformas e personagem
    const veil = ctx.createLinearGradient(0, 0, 0, H);
    veil.addColorStop(0, "rgba(20, 8, 40, 0.04)");
    veil.addColorStop(0.55, "rgba(20, 8, 40, 0.16)");
    veil.addColorStop(1, "rgba(14, 4, 28, 0.40)");
    ctx.fillStyle = veil;
    ctx.fillRect(0, 0, W, H);
  }

  private static getSunPosition(
    camX: number,
    level: LevelConfig,
    progress: number
  ): { sunX: number; sunY: number } {
    const levelOffset = Math.min(3, Math.max(0, level.id - 1));
    const baseSunY = 168 + levelOffset * 6;
    // Sem snap(): movimento contínuo para o sol deslizar suavemente por trás dos arcos
    return {
      sunX: 450 - camX * 0.045,
      sunY: baseSunY + progress * 16,
    };
  }

  private static drawSky(
    ctx: CanvasRenderingContext2D,
    camX: number,
    level: LevelConfig,
    sunX: number
  ) {
    const W = GAME_VIEW.width;
    const H = GAME_VIEW.height;

    const palettes: Record<number, [string, string, string, string, string]> = {
      1: ["#2a0f5c", "#7e226e", "#d94f6e", "#f78852", "#fdc872"],
      2: ["#281054", "#8a236b", "#e14a7c", "#f97a58", "#fdb972"],
      3: ["#220d4a", "#6e1f6e", "#be3d78", "#eb6a6b", "#f8a978"],
      4: ["#1d093d", "#5e1a66", "#aa2e6e", "#db5269", "#f49876"],
    };
    const stops = palettes[level.id] ?? palettes[1];

    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, stops[0]);
    grad.addColorStop(0.28, stops[1]);
    grad.addColorStop(0.54, stops[2]);
    grad.addColorStop(0.76, stops[3]);
    grad.addColorStop(1, stops[4]);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // Estrelinhas em pixel art no topo do céu, sumindo perto do brilho do sol
    const t = this.time;
    const span = W + 60;
    for (let i = 0; i < 36; i++) {
      const sx = this.mod(this.hash(i, 41) * span - camX * 0.02, span) - 30;
      const sy = 8 + this.hash(i, 42) * 118;
      const sunFade = Math.min(1, Math.max(0, (Math.abs(sx - sunX) - 70) / 170));
      const altFade = Math.max(0, 1 - sy / 132);
      const twinkle = 0.45 + 0.55 * Math.sin(t * (1.2 + this.hash(i, 43) * 1.8) + i * 2.1);
      const alpha = sunFade * altFade * twinkle * 0.72;
      if (alpha <= 0.03) continue;

      const x = Math.round(sx);
      const y = Math.round(sy);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = "#fff7ed";
      if (this.hash(i, 44) > 0.78) {
        ctx.fillRect(x, y - 1, 1, 3);
        ctx.fillRect(x - 1, y, 3, 1);
      } else {
        ctx.fillRect(x, y, SKY_PIXEL, SKY_PIXEL);
      }
    }
    ctx.globalAlpha = 1;
  }

  private static getPixelSunFrames(): HTMLCanvasElement[] {
    if (this.pixelSunFrames) return this.pixelSunFrames;

    const artW = 200;
    const artH = 140;
    const cx = 100;
    const cy = 70;
    const frames: HTMLCanvasElement[] = [];

    for (let frameIdx = 0; frameIdx < 4; frameIdx++) {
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
        const bayerRow = BAYER_4[py & 3];

        for (let px = 0; px < artW; px++) {
          const dx = px - cx;
          const dist = Math.hypot(dx, dy);
          const bayer = bayerRow[px & 3];

          // Camada A: corona com dithering Bayer 4x4 e 8 raios em pixel art
          if (dist > 15.2 && dist <= 66) {
            let g = Math.max(0, 1 - (dist - 15) / 50);
            const angle = Math.atan2(dy, dx);
            const ray = Math.max(0, Math.cos(angle * 8));
            g += 0.16 * Math.pow(ray, 3) * Math.max(0, 1 - dist / 64);

            const d = g + (bayer - 0.5) * 0.23;
            if (d > 0.74) {
              setPx(px, py, 254, 240, 138, 220);
            } else if (d > 0.5) {
              setPx(px, py, 253, 206, 82, 165);
            } else if (d > 0.28) {
              setPx(px, py, 251, 146, 60, 112);
            } else if (d > 0.11) {
              setPx(px, py, 244, 96, 130, 68);
            }
          }

          // Camada B: faixas horizontais retrô de pôr do sol ao redor do disco
          if (Math.abs(dy) <= 24 && py % 3 === 0 && dist > 15.2) {
            const halfSpan = Math.round(54 * Math.exp(-(dy * dy) / 250));
            const adx = Math.abs(dx);
            if (adx <= halfSpan - 6) {
              if (Math.abs(dy) <= 12) {
                setPx(px, py, 254, 234, 138, 190);
              } else {
                setPx(px, py, 253, 186, 116, 145);
              }
            } else {
              const shimmer = ((frameIdx + Math.abs(dy)) % 4) - 1;
              if (adx >= halfSpan - 3 + shimmer && adx <= halfSpan - 1 + shimmer) {
                setPx(px, py, 254, 243, 160, 180);
              }
            }
          }

          // Camada C: disco solar pixelado nítido (sem suavização/anti-aliasing)
          if (dist <= 15.2) {
            if (dist < 11.8) {
              setPx(px, py, 255, 255, 248, 255);
            } else if (dist < 13.8) {
              const bevel = (dist - 11.8) / 2.0;
              if (bevel > bayer) {
                setPx(px, py, 254, 240, 138, 255);
              } else {
                setPx(px, py, 255, 255, 248, 255);
              }
            } else {
              setPx(px, py, 253, 212, 68, 255);
            }
          }
        }
      }

      c.putImageData(img, 0, 0);
      frames.push(canvas);
    }

    this.pixelSunFrames = frames;
    return frames;
  }

  private static drawParallaxSun(
    ctx: CanvasRenderingContext2D,
    sunX: number,
    sunY: number
  ) {
    // Calor sutil no horizonte por trás do sol em pixel art
    const ambientGlow = ctx.createRadialGradient(sunX, sunY, 24, sunX, sunY, 230);
    ambientGlow.addColorStop(0, "rgba(253, 206, 92, 0.22)");
    ambientGlow.addColorStop(0.5, "rgba(251, 146, 60, 0.10)");
    ambientGlow.addColorStop(1, "rgba(244, 114, 182, 0)");
    ctx.fillStyle = ambientGlow;
    ctx.beginPath();
    ctx.arc(sunX, sunY, 230, 0, Math.PI * 2);
    ctx.fill();

    const frames = this.getPixelSunFrames();
    const frame = frames[Math.floor(this.time * 2.5) % frames.length];
    const dw = frame.width * SKY_PIXEL;
    const dh = frame.height * SKY_PIXEL;

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(frame, Math.round(sunX - dw / 2), Math.round(sunY - dh / 2), dw, dh);
    ctx.restore();
  }

  private static getPixelCloudSprites(): CloudSpritePair[] {
    if (this.pixelCloudSprites) return this.pixelCloudSprites;

    const sprites: CloudSpritePair[] = [];
    for (let v = 0; v < 6; v++) {
      const artW = 88 + Math.floor(this.hash(v + 300, 1) * 32);
      const artH = 34 + Math.floor(this.hash(v + 300, 2) * 12);
      const peakT =
        v % 2 === 0
          ? 0.32 + this.hash(v + 300, 3) * 0.1
          : 0.68 - this.hash(v + 300, 3) * 0.1;
      const litDirX = v % 2 === 0 ? 0.45 : -0.45;
      const puffCount = 7 + Math.floor(this.hash(v + 300, 4) * 3);

      const puffs: { cx: number; cy: number; rx: number; ry: number }[] = [];
      for (let p = 0; p < puffCount; p++) {
        const tP = puffCount === 1 ? 0.5 : p / (puffCount - 1);
        const dPeak = Math.abs(tP - peakT);
        const env = Math.max(0.22, Math.exp(-(dPeak * dPeak) / 0.14));
        const pcx = 14 + tP * (artW - 28) + (this.hash(v + 300, p + 10) - 0.5) * 6;
        const rx = 6 + env * 8 + this.hash(v + 300, p + 20) * 3.5;
        const ry = 4 + env * 8.5 + this.hash(v + 300, p + 30) * 2.5;
        const pcy =
          artH * 0.62 - env * (artH * 0.18) + (this.hash(v + 300, p + 40) - 0.5) * 4.5;
        puffs.push({ cx: pcx, cy: pcy, rx, ry });
      }

      // Caudas horizontais finas nas pontas externas para silhueta natural de pôr do sol
      const tailSide = v % 2 === 0 ? 1 : -1;
      const wisp1X = tailSide > 0 ? artW - 20 : 20;
      const wisp2X = tailSide > 0 ? artW - 12 : 12;
      puffs.push({
        cx: wisp1X,
        cy: artH * 0.64 + (this.hash(v + 300, 50) - 0.5) * 3,
        rx: 9 + this.hash(v + 300, 51) * 5,
        ry: 2.2 + this.hash(v + 300, 52) * 0.8,
      });
      puffs.push({
        cx: wisp2X,
        cy: artH * 0.56 + (this.hash(v + 300, 53) - 0.5) * 3,
        rx: 9 + this.hash(v + 300, 54) * 5,
        ry: 2.2 + this.hash(v + 300, 55) * 0.8,
      });
      // Pequeno filete solto além da ponta da cauda (~5x2)
      const tipX = tailSide > 0 ? artW - 4 : 4;
      puffs.push({
        cx: tipX,
        cy: artH * 0.6 + (this.hash(v + 300, 56) - 0.5) * 3,
        rx: 2.6,
        ry: 1.15,
      });

      const inside = new Uint8Array(artW * artH);
      for (let py = 0; py < artH; py++) {
        for (let px = 0; px < artW; px++) {
          for (const puff of puffs) {
            const nx = (px - puff.cx) / puff.rx;
            const ny = (py - puff.cy) / puff.ry;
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

          // Normal média ponderada pelos puffs que cobrem este pixel (sombreado 3D curvo)
          let sumNx = 0;
          let sumNy = 0;
          let sumW = 0;
          for (const puff of puffs) {
            const nx = (px - puff.cx) / puff.rx;
            const ny = (py - puff.cy) / puff.ry;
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
            Math.min(
              1,
              0.48 + avgNx * litDirX * 0.28 + avgNy * 0.42 - (py / artH - 0.5) * 0.08
            )
          );
          const d = shade + (bayerRow[px & 3] - 0.5) * 0.15;
          const idx = cell * 4;

          if (d < 0.36) {
            bdata[idx] = 110;
            bdata[idx + 1] = 44;
            bdata[idx + 2] = 126;
            bdata[idx + 3] = isEdge ? 175 : 215;
          } else if (d < 0.58) {
            bdata[idx] = 162;
            bdata[idx + 1] = 58;
            bdata[idx + 2] = 122;
            bdata[idx + 3] = isEdge ? 185 : 220;
          } else if (d < 0.76) {
            bdata[idx] = 218;
            bdata[idx + 1] = 92;
            bdata[idx + 2] = 112;
            bdata[idx + 3] = isEdge ? 195 : 225;
          } else {
            bdata[idx] = 248;
            bdata[idx + 1] = 156;
            bdata[idx + 2] = 104;
            bdata[idx + 3] = isEdge ? 205 : 232;
          }

          if (d >= 0.72 && (isEdge || d >= 0.82)) {
            rdata[idx] = 254;
            rdata[idx + 1] = 224;
            rdata[idx + 2] = 132;
            rdata[idx + 3] = isEdge ? 235 : 170;
          }
        }
      }

      bctx.putImageData(bimg, 0, 0);
      rctx.putImageData(rimg, 0, 0);
      sprites.push({ base: baseCanvas, rim: rimCanvas });
    }

    this.pixelCloudSprites = sprites;
    return sprites;
  }

  private static drawParallaxClouds(
    ctx: CanvasRenderingContext2D,
    camX: number,
    sunX: number,
    sunY: number
  ) {
    const W = GAME_VIEW.width;
    const t = this.time;
    const sprites = this.getPixelCloudSprites();
    const layers = [
      {
        count: 5,
        par: 0.08,
        drift: 2.2,
        yMin: 18,
        yMax: 92,
        alphaMin: 0.52,
        alphaMax: 0.68,
        seed: 70,
        span: W + 340,
      },
      {
        count: 4,
        par: 0.13,
        drift: 3.8,
        yMin: 56,
        yMax: 136,
        alphaMin: 0.62,
        alphaMax: 0.78,
        seed: 130,
        span: W + 380,
      },
    ];

    ctx.save();
    ctx.imageSmoothingEnabled = false;

    for (const layer of layers) {
      const scroll = camX * layer.par + t * layer.drift;
      for (let i = 0; i < layer.count; i++) {
        const s = layer.seed + i;
        const pair = sprites[(i + (layer.seed === 130 ? 3 : 0)) % sprites.length];
        const dw = pair.base.width * SKY_PIXEL;
        const dh = pair.base.height * SKY_PIXEL;
        const baseX = (i / layer.count) * layer.span + this.hash(s, 1) * 90;
        const cx = this.mod(baseX - scroll, layer.span) - 170;
        const cy = layer.yMin + this.hash(s, 2) * (layer.yMax - layer.yMin);
        const dx = Math.round(cx - dw / 2);
        const dy = Math.round(cy - dh / 2);

        const dist = Math.hypot(cx - sunX, (cy - sunY) * 1.4);
        const warmth = Math.max(0.12, Math.min(1, 1 - dist / 390));
        const alpha =
          layer.alphaMin + (layer.alphaMax - layer.alphaMin) * (0.35 + 0.65 * warmth);

        ctx.globalAlpha = alpha;
        ctx.drawImage(pair.base, dx, dy, dw, dh);

        // Realça a borda dourada inferior conforme a nuvem se aproxima do sol
        if (warmth > 0.2) {
          ctx.globalAlpha = alpha * warmth * 0.58;
          ctx.drawImage(pair.rim, dx, dy, dw, dh);
        }
      }
    }

    ctx.restore();
  }

  private static drawAtmosphericHaze(
    ctx: CanvasRenderingContext2D,
    sunX: number,
    sunY: number
  ) {
    const W = GAME_VIEW.width;

    // Névoa suave de perspectiva aérea separando ruínas distantes do jardim próximo
    const haze = ctx.createLinearGradient(0, 155, 0, 265);
    haze.addColorStop(0, "rgba(251, 146, 120, 0)");
    haze.addColorStop(0.5, "rgba(251, 146, 120, 0.10)");
    haze.addColorStop(1, "rgba(76, 29, 95, 0)");
    ctx.fillStyle = haze;
    ctx.fillRect(0, 155, W, 110);

    // Vazamento discreto da luz solar sobre a borda dos arcos
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    const spill = ctx.createRadialGradient(sunX, sunY, 8, sunX, sunY, 120);
    spill.addColorStop(0, "rgba(254, 240, 138, 0.08)");
    spill.addColorStop(0.55, "rgba(251, 146, 60, 0.04)");
    spill.addColorStop(1, "rgba(251, 146, 60, 0)");
    ctx.fillStyle = spill;
    ctx.beginPath();
    ctx.arc(sunX, sunY, 120, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private static drawTiledLayer(
    ctx: CanvasRenderingContext2D,
    src: string,
    scroll: number
  ) {
    const W = GAME_VIEW.width;
    const H = GAME_VIEW.height;
    const img = AssetManager.getRawImage(src);
    if (!img) return;

    // Mantém a proporção original da camada extraída
    const tileH = H;
    const tileW = Math.round(H * (img.naturalWidth / img.naturalHeight));
    const baked = AssetManager.getScaledImage(src, tileW * this.rs, tileH * this.rs);
    if (!baked) return;

    const first = Math.floor(scroll / tileW);
    const count = Math.ceil(W / tileW) + 2;

    for (let i = 0; i < count; i++) {
      const tileIndex = first + i;
      const x = Math.floor((tileIndex * tileW - scroll) * this.rs) / this.rs;
      const mirrored = Math.abs(tileIndex) % 2 === 1;
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      if (mirrored) {
        ctx.translate(x + tileW + 0.5, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(baked, 0, 0, tileW + 1, tileH);
      } else {
        ctx.drawImage(baked, x, 0, tileW + 1, tileH);
      }
      ctx.restore();
    }
  }

  /** Fileira de moitas escuras com parallax entre o fundo e as plataformas (dá profundidade nos buracos). */
  private static drawMidground(ctx: CanvasRenderingContext2D, camX: number) {
    const sheet = AssetManager.getSpriteSheet(PROPS_SRC);
    const frame = sheet?.frames[PROP.BUSH];
    if (!sheet || !frame) return;

    const slot = 120;
    const scroll = camX * 0.55;
    const first = Math.floor((scroll - 120) / slot);
    const last = Math.ceil((scroll + GAME_VIEW.width + 120) / slot);
    const sizes = [44, 56, 70];

    for (let k = first; k <= last; k++) {
      const size = sizes[Math.floor(this.hash(k, 1) * sizes.length)];
      const x = k * slot + this.hash(k, 2) * 60 - scroll;
      const baked = AssetManager.getScaledFrame(PROPS_SRC, PROP.BUSH, (size * this.rs) / frame.h);
      if (!baked) continue;

      let tinted = this.tintedBush.get(baked);
      if (!tinted) {
        tinted = document.createElement("canvas");
        tinted.width = baked.width;
        tinted.height = baked.height;
        const t = tinted.getContext("2d")!;
        t.drawImage(baked, 0, 0);
        t.globalCompositeOperation = "source-atop";
        t.fillStyle = "rgba(34, 10, 54, 0.6)";
        t.fillRect(0, 0, tinted.width, tinted.height);
        this.tintedBush.set(baked, tinted);
      }

      const w = tinted.width / this.rs;
      const h = tinted.height / this.rs;
      ctx.save();
      ctx.translate(this.snap(x), GAME_VIEW.height + 6);
      if (this.hash(k, 3) > 0.5) ctx.scale(-1, 1);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(tinted, -w / 2, -h, w, h);
      ctx.restore();
    }
  }

  private static makeAmbient(count: number): Ambient[] {
    const petals = ["#fb7185", "#f43f5e", "#fda4af"];
    return Array.from({ length: count }, (_, i) => {
      const fly = i % 3 === 0;
      return {
        baseX: this.hash(i, 1) * 1400,
        baseY: this.hash(i, 2) * GAME_VIEW.height,
        par: 0.25 + this.hash(i, 3) * 0.7,
        speed: 0.4 + this.hash(i, 4),
        phase: this.hash(i, 5) * Math.PI * 2,
        size: fly ? 1.5 : 2 + this.hash(i, 6) * 1.5,
        kind: fly ? "fly" : "petal",
        color: fly ? "#fde68a" : petals[i % petals.length],
      };
    });
  }

  private static makeFront(count: number): Ambient[] {
    return Array.from({ length: count }, (_, i) => ({
      baseX: this.hash(i + 100, 1) * 1400,
      baseY: this.hash(i + 100, 2) * GAME_VIEW.height,
      par: 1.3 + this.hash(i + 100, 3) * 0.5,
      speed: 0.7 + this.hash(i + 100, 4),
      phase: this.hash(i + 100, 5) * Math.PI * 2,
      size: 3.5,
      kind: "petal" as const,
      color: i % 2 === 0 ? "#fb7185" : "#fda4af",
    }));
  }

  private static drawAmbient(
    ctx: CanvasRenderingContext2D,
    camX: number,
    list: Ambient[],
    alpha: number
  ) {
    const span = GAME_VIEW.width + 80;
    const t = this.time;

    for (const a of list) {
      if (a.kind === "petal") {
        const x = this.mod(a.baseX - camX * a.par - t * (10 + a.speed * 12), span) - 40;
        const y =
          this.mod(a.baseY + t * (12 + a.speed * 14), GAME_VIEW.height + 30) -
          15 +
          Math.sin(t * 1.3 + a.phase) * 8;
        ctx.save();
        ctx.globalAlpha = 0.85 * alpha;
        ctx.translate(this.snap(x), this.snap(y));
        ctx.rotate(t * a.speed + a.phase);
        ctx.fillStyle = a.color;
        ctx.fillRect(-a.size, -a.size / 2, a.size * 2, a.size);
        ctx.restore();
      } else {
        const x = this.mod(a.baseX - camX * a.par + Math.sin(t * 0.5 + a.phase) * 18, span) - 40;
        const y = a.baseY * 0.9 + 30 + Math.sin(t * 0.8 + a.phase * 2) * 14;
        const tw = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 2.2 + a.phase));
        ctx.globalAlpha = tw * 0.28 * alpha;
        ctx.fillStyle = a.color;
        ctx.beginPath();
        ctx.arc(x, y, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = tw * alpha;
        ctx.fillRect(this.snap(x - 1), this.snap(y - 1), 2, 2);
        ctx.globalAlpha = 1;
      }
    }
    ctx.globalAlpha = 1;
  }

  private static drawVignette(ctx: CanvasRenderingContext2D) {
    const W = GAME_VIEW.width;
    const H = GAME_VIEW.height;
    const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.55, W / 2, H / 2, W * 0.62);
    g.addColorStop(0, "rgba(10, 2, 20, 0)");
    g.addColorStop(1, "rgba(10, 2, 20, 0.5)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }

  /* ================================================================ */
  /*  Plataformas                                                      */
  /* ================================================================ */

  private static readonly PLAT_PAD = { x: 6, top: 14, bottom: 28 };

  private static drawPlatform(ctx: CanvasRenderingContext2D, plat: Rect, accent: string) {
    const bmp = this.getPlatformBitmap(plat, accent);
    const pad = this.PLAT_PAD;
    ctx.drawImage(
      bmp,
      plat.x - pad.x,
      plat.y - pad.top,
      bmp.width / this.rs,
      bmp.height / this.rs
    );
    this.drawPlatformBushes(ctx, plat);
  }

  private static drawPlatformBushes(ctx: CanvasRenderingContext2D, plat: Rect) {
    if (plat.w < 100) return;
    const sheet = AssetManager.getSpriteSheet(PROPS_SRC);
    const frame = sheet?.frames[PROP.BUSH];
    if (!sheet || !frame) return;

    const count = plat.w >= 300 ? 3 : plat.w >= 190 ? 2 : 1;
    const sizes = [18, 22, 26];
    const aspect = frame.w / frame.h;

    for (let k = 0; k < count; k++) {
      const size = sizes[Math.floor(this.hash(plat.x, k, 11) * sizes.length)];
      const bw = size * aspect;
      const slotW = (plat.w - 16) / count;
      const cx = plat.x + 8 + slotW * k + bw / 2 + this.hash(plat.x, k, 12) * Math.max(0, slotW - bw);
      this.drawProp(ctx, PROP.BUSH, cx, plat.y + 5, size, this.hash(plat.x, k, 13) > 0.5);
    }
  }

  private static getPlatformBitmap(plat: Rect, accent: string): HTMLCanvasElement {
    const key = `${plat.x}|${plat.y}|${plat.w}|${plat.h}|${accent}|${this.rs}`;
    const cached = this.platformCache.get(key);
    if (cached) return cached;

    const pad = this.PLAT_PAD;
    const w = Math.floor(plat.w);
    const h = Math.floor(plat.h);
    const seed = Math.floor(plat.x * 7 + plat.y * 13);

    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil((w + pad.x * 2) * this.rs);
    canvas.height = Math.ceil((h + pad.top + pad.bottom) * this.rs);
    const c = canvas.getContext("2d")!;
    c.scale(this.rs, this.rs);
    c.translate(pad.x, pad.top);

    // Sombra projetada
    c.fillStyle = "rgba(8, 2, 16, 0.32)";
    c.fillRect(3, 5, w, h);

    // Pedra
    const stone = c.createLinearGradient(0, 0, 0, h);
    stone.addColorStop(0, "#463562");
    stone.addColorStop(1, "#1a1128");
    c.fillStyle = stone;
    c.fillRect(0, 0, w, h);

    // Tijolos
    const rowH = 9;
    const brickW = 20;
    for (let r = 0; r * rowH < h; r++) {
      const y0 = r * rowH;
      const bh = Math.min(rowH, h - y0);
      const off = (r % 2) * (brickW / 2);
      for (let bx = -off; bx < w; bx += brickW) {
        const x0 = Math.max(0, bx);
        const x1 = Math.min(w, bx + brickW);
        if (x1 <= x0) continue;
        const v = this.hash(seed, r, Math.floor(bx));
        if (v > 0.68) {
          c.fillStyle = "rgba(255, 225, 255, 0.07)";
          c.fillRect(x0, y0, x1 - x0, bh);
        } else if (v < 0.24) {
          c.fillStyle = "rgba(0, 0, 0, 0.16)";
          c.fillRect(x0, y0, x1 - x0, bh);
        }
        c.fillStyle = "rgba(10, 4, 20, 0.5)";
        c.fillRect(x0, y0 + bh - 1, x1 - x0, 1);
        if (bx >= 0) c.fillRect(bx, y0, 1, bh);
      }
    }

    // Luz na esquerda, sombra na direita e embaixo
    c.fillStyle = "rgba(255, 255, 255, 0.07)";
    c.fillRect(0, 0, 1, h);
    c.fillStyle = "rgba(0, 0, 0, 0.3)";
    c.fillRect(w - 2, 0, 2, h);
    c.fillRect(0, h - 2, w, 2);

    // Musgo no topo (com pontinhas de grama e "pingos" na borda)
    c.fillStyle = "#1f5a35";
    c.fillRect(0, 0, w, 6);
    c.fillStyle = "#2f8a4a";
    c.fillRect(0, 0, w, 3);
    c.fillStyle = "#86e093";
    c.fillRect(0, 0, w, 1);

    for (let x = 0; x < w; x += 3) {
      const v = this.hash(seed, x, 1);
      if (v > 0.55) {
        c.fillStyle = "#1f5a35";
        c.fillRect(x, 6, 3, v > 0.85 ? 6 : 3);
      }
      const tv = this.hash(seed, x, 2);
      if (tv > 0.55) {
        const t = 1 + Math.floor((tv - 0.55) * 6.5);
        c.fillStyle = tv > 0.85 ? "#86e093" : "#3fa05a";
        c.fillRect(x, -t, 3, t);
      }
    }

    // Brilho quente do pôr do sol na quina
    c.fillStyle = "rgba(253, 224, 71, 0.35)";
    c.fillRect(0, 0, Math.min(w, 14), 1);

    // Vinhas com rosinhas
    const vines = Math.max(1, Math.floor(w / 40));
    for (let i = 0; i < vines; i++) {
      const vx = Math.floor(6 + this.hash(seed, i, 3) * (w - 12));
      const len = 8 + Math.floor(this.hash(seed, i, 4) * 18);
      for (let yy = 4; yy < 4 + len; yy++) {
        const sway = yy % 6 < 3 ? 0 : 1;
        c.fillStyle = "#2a7a43";
        c.fillRect(vx + sway, yy, 2, 1);
        if (yy % 4 === 0) {
          c.fillStyle = "#4cc468";
          c.fillRect(vx + sway + (yy % 8 === 0 ? -2 : 2), yy, 2, 2);
        }
      }
      if (len > 12) {
        const ry = 4 + Math.floor(len * 0.7);
        const useAccent = this.hash(seed, i, 5) > 0.66;
        c.fillStyle = useAccent ? accent : "#e11d48";
        c.fillRect(vx - 1, ry, 4, 3);
        c.fillStyle = "rgba(255, 255, 255, 0.55)";
        c.fillRect(vx, ry, 1, 1);
      }
    }

    this.platformCache.set(key, canvas);
    return canvas;
  }

  /* ================================================================ */
  /*  Itens e portão                                                   */
  /* ================================================================ */

  private static drawCollectible(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    accent: string
  ) {
    const t = this.time;

    // Halo pulsante
    const r = 20 + Math.sin(t * 4) * 2.5;
    const glow = ctx.createRadialGradient(x, y, 2, x, y, r);
    glow.addColorStop(0, "rgba(251, 113, 133, 0.5)");
    glow.addColorStop(1, "rgba(251, 113, 133, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);

    const drawn = this.drawProp(ctx, PROP.HEART, x, y + 14, 32);
    if (!drawn) {
      ctx.fillStyle = "#f43f5e";
      ctx.beginPath();
      ctx.arc(x, y, 8, 0, Math.PI * 2);
      ctx.fill();
    }

    // Brilhinhos orbitando
    ctx.fillStyle = accent;
    for (let i = 0; i < 2; i++) {
      const a = t * 1.8 + i * Math.PI;
      const tw = 0.5 + 0.5 * Math.sin(t * 5 + i * 2);
      ctx.globalAlpha = 0.35 + tw * 0.65;
      const sx = this.snap(x + Math.cos(a) * 15);
      const sy = this.snap(y + Math.sin(a) * 10 - 2);
      ctx.fillRect(sx - 1, sy, 3, 1);
      ctx.fillRect(sx, sy - 1, 1, 3);
    }
    ctx.globalAlpha = 1;
  }

  private static drawGoal(
    ctx: CanvasRenderingContext2D,
    level: LevelConfig,
    unlocked: boolean,
    accent: string
  ) {
    const goal = level.goal;
    const centerX = Math.floor(goal.x + goal.w / 2);
    const bottomY = Math.floor(goal.y + goal.h);
    const t = this.time;

    if (unlocked) {
      const beam = ctx.createLinearGradient(0, 0, 0, bottomY);
      beam.addColorStop(0, "rgba(251, 191, 36, 0)");
      beam.addColorStop(1, "rgba(251, 113, 133, 0.3)");
      ctx.fillStyle = beam;
      ctx.fillRect(centerX - 28, 0, 56, bottomY);

      const pulse = 46 + Math.sin(t * 3) * 4;
      const halo = ctx.createRadialGradient(centerX, bottomY - 40, 4, centerX, bottomY - 40, pulse);
      halo.addColorStop(0, "rgba(253, 224, 71, 0.38)");
      halo.addColorStop(1, "rgba(253, 224, 71, 0)");
      ctx.fillStyle = halo;
      ctx.fillRect(centerX - pulse, bottomY - 40 - pulse, pulse * 2, pulse * 2);
    }

    ctx.globalAlpha = unlocked ? 1 : 0.72;
    this.drawProp(ctx, PROP.ARCH, centerX, bottomY + 2, 88);
    ctx.globalAlpha = 1;

    if (unlocked) {
      for (let i = 0; i < 5; i++) {
        const ph = t * 1.2 + i * 1.7;
        const tw = 0.5 + 0.5 * Math.sin(ph * 2.3);
        const sx = this.snap(centerX + Math.sin(ph) * 30);
        const sy = this.snap(bottomY - 20 - this.mod(ph * 14, 70));
        ctx.globalAlpha = tw;
        ctx.fillStyle = "#fde68a";
        ctx.fillRect(sx - 1, sy, 3, 1);
        ctx.fillRect(sx, sy - 1, 1, 3);
      }
      ctx.globalAlpha = 1;
    }

    // Plaquinha flutuante
    const remaining = level.collectibles.filter((c) => !c.collected).length;
    const label = unlocked ? "♥ ENCONTRO ♥" : `FALTAM ${remaining} ♥`;
    const floatY = Math.sin(t * 3) * 2;
    ctx.font = "bold 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const tw = ctx.measureText(label).width + 16;
    const ly = goal.y - 34 + floatY;
    this.roundRect(ctx, centerX - tw / 2, ly - 10, tw, 20, 10);
    ctx.fillStyle = "rgba(18, 8, 32, 0.78)";
    ctx.fill();
    ctx.strokeStyle = unlocked ? "#fde047" : accent;
    ctx.globalAlpha = unlocked ? 1 : 0.6;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.fillStyle = unlocked ? "#fde047" : "#e2e8f0";
    ctx.fillText(label, centerX, ly + 0.5);
  }

  /* ================================================================ */
  /*  Personagem                                                       */
  /* ================================================================ */

  /** Descobre quais quadros são parado / corrida / pulo / queda (a folha atual tem 8). */
  private static getAnim(total: number) {
    const fall = Math.max(0, total - 1);
    const jump = Math.max(0, total - 2);
    const run: number[] = [];
    for (let i = 1; i < jump; i++) run.push(i);
    if (run.length === 0) run.push(0);
    return { idle: 0, run, jump, fall };
  }

  private static pickPlayerFrame(player: Player, total: number): number {
    const anim = this.getAnim(total);
    if (!player.isGrounded) {
      return player.vy < 60 ? anim.jump : anim.fall;
    }
    if (Math.abs(player.vx) > 15) {
      // animTimer vem do Player e só avança quando ela realmente anda
      const step = Math.floor(player.animTimer * 1.15);
      return anim.run[step % anim.run.length];
    }
    return anim.idle;
  }

  private static getBakedPlayerFrame(frameIndex: number) {
    const sheet = AssetManager.getSpriteSheet(PLAYER_SRC);
    if (!sheet || sheet.frames.length === 0) return null;
    const idle = sheet.frames[0];
    const scale = (PLAYER_HEIGHT * this.rs) / idle.h;
    const frame = sheet.frames[frameIndex];
    const baked = AssetManager.getScaledFrame(PLAYER_SRC, frameIndex, scale);
    if (!frame || !baked) return null;
    return {
      baked,
      w: baked.width / this.rs,
      h: baked.height / this.rs,
      cx: ((frame.cx ?? frame.w / 2) * baked.width) / frame.w / this.rs,
    };
  }

  private static drawPlayerShadow(
    ctx: CanvasRenderingContext2D,
    player: Player,
    platforms: Rect[]
  ) {
    const feetY = player.y + player.h;
    const cx = player.x + player.w / 2;
    let groundY = Infinity;
    for (const p of platforms) {
      if (cx > p.x + 2 && cx < p.x + p.w - 2 && p.y >= feetY - 2 && p.y < groundY) {
        groundY = p.y;
      }
    }
    if (!isFinite(groundY)) return;

    const dist = Math.max(0, groundY - feetY);
    const alpha = Math.max(0, 0.4 - dist / 320);
    if (alpha <= 0.01) return;
    const rx = Math.max(6, 13 - dist / 22);
    ctx.fillStyle = `rgba(8, 2, 16, ${alpha})`;
    ctx.beginPath();
    ctx.ellipse(this.snap(cx), groundY + 1, rx, 2.6, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  /** Cópia do quadro pintada de uma cor só (usada no rastro e no contorno). */
  private static getSilhouette(
    baked: HTMLCanvasElement,
    color: string,
    store: WeakMap<HTMLCanvasElement, HTMLCanvasElement>
  ): HTMLCanvasElement {
    let sil = store.get(baked);
    if (!sil) {
      sil = document.createElement("canvas");
      sil.width = baked.width;
      sil.height = baked.height;
      const s = sil.getContext("2d")!;
      s.drawImage(baked, 0, 0);
      s.globalCompositeOperation = "source-in";
      s.fillStyle = color;
      s.fillRect(0, 0, sil.width, sil.height);
      store.set(baked, sil);
    }
    return sil;
  }

  private static drawGhosts(
    ctx: CanvasRenderingContext2D,
    player: Player,
    lunar?: LunarRenderState
  ) {
    if (
      lunar?.cameraSystem.hasCamera &&
      lunar.cameraSystem.drawPlayerGhosts(ctx, player, this.rs)
    ) {
      return;
    }
    if (!player.ghosts || player.ghosts.length === 0) return;
    const sheet = AssetManager.getSpriteSheet(PLAYER_SRC);
    if (!sheet) return;
    const info = this.getBakedPlayerFrame(this.pickPlayerFrame(player, sheet.frames.length));
    if (!info) return;

    const sil = this.getSilhouette(info.baked, "#fb7185", this.silhouettes);

    for (const g of player.ghosts) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, g.alpha) * 0.5;
      ctx.translate(this.snap(g.x + player.w / 2), this.snap(g.y + player.h + 1));
      ctx.scale(g.facing === "left" ? -1 : 1, 1);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(sil, -info.cx, -info.h, info.w, info.h);
      ctx.restore();
    }
  }

  private static drawPlayer(
    ctx: CanvasRenderingContext2D,
    player: Player,
    lunar?: LunarRenderState
  ) {
    if (
      lunar?.cameraSystem.hasCamera &&
      lunar.cameraSystem.drawPlayerWithCamera(ctx, player, this.time, this.rs)
    ) {
      return;
    }
    const sheet = AssetManager.getSpriteSheet(PLAYER_SRC);
    const info = sheet
      ? this.getBakedPlayerFrame(this.pickPlayerFrame(player, sheet.frames.length))
      : null;

    if (!info) {
      // Ainda carregando: marcador discreto no lugar da personagem
      ctx.fillStyle = "rgba(244, 63, 94, 0.55)";
      ctx.fillRect(player.x, player.y, player.w, player.h);
      return;
    }

    ctx.save();
    if (player.invulnTimer > 0 && Math.floor(this.time * 16) % 2 === 0) {
      ctx.globalAlpha = 0.45;
    }
    ctx.translate(this.snap(player.x + player.w / 2), this.snap(player.y + player.h + 1));
    ctx.scale((player.facing === "left" ? -1 : 1) * (player.scaleX ?? 1), player.scaleY ?? 1);
    ctx.imageSmoothingEnabled = true; // o quadro já foi reduzido para o tamanho final

    // Contorno claro bem fino: separa a personagem do fundo cheio de rosas
    const outline = this.getSilhouette(info.baked, "#ffe4e6", this.outlines);
    const o = 1 / this.rs;
    ctx.globalAlpha = 0.5;
    for (const [ox, oy] of [[-o, 0], [o, 0], [0, -o], [0, o]]) {
      ctx.drawImage(outline, -info.cx + ox, -info.h + oy, info.w, info.h);
    }
    ctx.globalAlpha = 1;

    ctx.drawImage(info.baked, -info.cx, -info.h, info.w, info.h);
    ctx.restore();
  }

  /* ================================================================ */
  /*  HUD                                                              */
  /* ================================================================ */

  private static drawHUD(
    ctx: CanvasRenderingContext2D,
    level: LevelConfig,
    player: Player,
    allCollected: boolean,
    accent: string
  ) {
    const W = GAME_VIEW.width;
    const total = level.collectibles.length;
    const collected = level.collectibles.filter((c) => c.collected).length;
    const pulse = this.hudPulse;

    // Contador de corações
    const px = 14;
    const py = 12;
    const pw = 22 + 24 + 46;
    this.roundRect(ctx, px, py, pw, 34, 12);
    ctx.fillStyle = "rgba(18, 8, 32, 0.74)";
    ctx.fill();
    ctx.strokeStyle = pulse > 0 ? "#fde68a" : accent;
    ctx.globalAlpha = pulse > 0 ? 1 : 0.65;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.globalAlpha = 1;

    const iconScale = 1 + pulse * 0.35;
    ctx.save();
    ctx.translate(px + 24, py + 17);
    ctx.scale(iconScale, iconScale);
    const heart = this.drawProp(ctx, PROP.HEART, 0, 11, 24);
    if (!heart) {
      ctx.fillStyle = "#fb7185";
      ctx.fillRect(-6, -6, 12, 12);
    }
    ctx.restore();

    ctx.font = "bold 15px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "rgba(0, 0, 0, 0.5)";
    ctx.fillText(`${collected}/${total}`, px + 44, py + 18.5);
    ctx.fillStyle = allCollected ? "#fde047" : "#ffe4e6";
    ctx.fillText(`${collected}/${total}`, px + 44, py + 17.5);

    // Barra de progresso com a personagenzinha
    const barW = 150;
    const barH = 8;
    const barX = W - barW - 34;
    const barY = 24;
    const progress = Math.min(1, Math.max(0, player.x / Math.max(1, level.worldWidth - 100)));

    this.roundRect(ctx, barX - 8, barY - 8, barW + 36, barH + 16, 10);
    ctx.fillStyle = "rgba(18, 8, 32, 0.6)";
    ctx.fill();

    this.roundRect(ctx, barX, barY, barW, barH, 4);
    ctx.fillStyle = "rgba(255, 255, 255, 0.12)";
    ctx.fill();

    if (progress > 0.01) {
      const fillW = Math.max(barH, barW * progress);
      const fillGrad = ctx.createLinearGradient(barX, 0, barX + barW, 0);
      fillGrad.addColorStop(0, accent);
      fillGrad.addColorStop(1, "#fde68a");
      this.roundRect(ctx, barX, barY, fillW, barH, 4);
      ctx.fillStyle = fillGrad;
      ctx.fill();
    }

    // Marcador: mini personagem no progresso e arco no fim
    const markX = barX + barW * progress;
    const sheet = AssetManager.getSpriteSheet(PLAYER_SRC);
    const idle = sheet?.frames[0];
    const baked = idle
      ? AssetManager.getScaledFrame(PLAYER_SRC, 0, (18 * this.rs) / idle.h)
      : null;
    if (baked) {
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(
        baked,
        this.snap(markX - baked.width / this.rs / 2),
        barY + barH + 3 - baked.height / this.rs,
        baked.width / this.rs,
        baked.height / this.rs
      );
    } else {
      ctx.fillStyle = "#fff";
      ctx.fillRect(markX - 2, barY - 3, 4, barH + 6);
    }
    ctx.fillStyle = allCollected ? "#fde047" : "rgba(255, 255, 255, 0.55)";
    ctx.font = "bold 12px ui-monospace, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("♥", barX + barW + 15, barY + barH / 2 + 0.5);

    // Aviso: arco liberado
    if (this.toastTimer > 0) {
      const a = Math.min(1, this.toastTimer / 0.6, (3.2 - this.toastTimer) / 0.25 + 0.01);
      const text = "Arco liberado! Corra até o encontro ♥";
      ctx.font = "bold 12px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
      ctx.textAlign = "center";
      const tw = ctx.measureText(text).width + 28;
      const ty = 72 - (1 - a) * 8;
      ctx.globalAlpha = Math.max(0, a);
      this.roundRect(ctx, W / 2 - tw / 2, ty - 13, tw, 26, 13);
      ctx.fillStyle = "rgba(18, 8, 32, 0.82)";
      ctx.fill();
      ctx.strokeStyle = "#fde047";
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = "#fde68a";
      ctx.fillText(text, W / 2, ty + 0.5);
      ctx.globalAlpha = 1;
    }

    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
  }
}