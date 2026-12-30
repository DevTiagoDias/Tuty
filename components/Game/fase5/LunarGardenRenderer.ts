// components/Game/fase5/LunarGardenRenderer.ts

import { AssetManager } from "../engine/AssetManager";
import { TILESET_F5_SRC } from "./LunarTileset";
import {
  CAMERA_HUD_SRC,
  CAMERA_PICKUP_SRC,
  PLAYER_CAM_FLASH_SRC,
  PLAYER_CAM_MOVE_SRC,
} from "./CameraFlashSystem";
import { SHADOW_SHEET_SRC } from "./ShadowEnemySystem";

export const BG_F5_SKY_SRC = "/sprites/fase5/bg_f5_sky.png";
export const BG_F5_MOUNTAINS_SRC = "/sprites/fase5/bg_f5_mountains.png";
export const BG_F5_GARDEN_SRC = "/sprites/fase5/bg_f5_garden.png";
export const BG_F5_TULIPS_SRC = "/sprites/fase5/bg_f5_tulips.png";

export const LUNAR_IMAGE_SRCS: string[] = [
  BG_F5_SKY_SRC,
  BG_F5_MOUNTAINS_SRC,
  BG_F5_GARDEN_SRC,
  BG_F5_TULIPS_SRC,
  TILESET_F5_SRC,
  PLAYER_CAM_MOVE_SRC,
  PLAYER_CAM_FLASH_SRC,
  CAMERA_PICKUP_SRC,
  CAMERA_HUD_SRC,
  SHADOW_SHEET_SRC,
];

const VIEW_W = 800;
const VIEW_H = 400;

interface Firefly {
  baseX: number;
  baseY: number;
  par: number;
  speed: number;
  phase: number;
  size: number;
  color: string;
}

function hash(a: number, b = 0): number {
  let h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function mod(a: number, m: number): number {
  return ((a % m) + m) % m;
}

export class LunarGardenRenderer {
  private static backFireflies: Firefly[] | null = null;
  private static frontFireflies: Firefly[] | null = null;

  private static makeFireflies(count: number, front: boolean): Firefly[] {
    return Array.from({ length: count }, (_, i) => {
      const seed = front ? i + 500 : i + 100;
      const warm = i % 3 !== 0;
      return {
        baseX: hash(seed, 1) * 1200,
        baseY: 40 + hash(seed, 2) * (VIEW_H - 65),
        par: front ? 1.18 + hash(seed, 3) * 0.25 : 0.28 + hash(seed, 3) * 0.5,
        speed: 0.5 + hash(seed, 4) * 0.8,
        phase: hash(seed, 5) * Math.PI * 2,
        size: front ? (i % 4 === 0 ? 3 : 2) : 2,
        color: warm ? (i % 2 === 0 ? "#fde68a" : "#fcd34d") : "#c4b5fd",
      };
    });
  }

  /**
   * Renderiza as 4 camadas de parallax PNG (0.02x, 0.10x, 0.22x, 0.42x),
   * TODAS atrás das plataformas, usando imageSmoothingEnabled = false.
   */
  static drawBackground(
    ctx: CanvasRenderingContext2D,
    camX: number,
    time: number,
    rs: number
  ) {
    // Fallback índigo noturno enquanto os PNGs decodificam
    ctx.fillStyle = "#161535";
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);

    // Camada 1 (0.02x): céu em faixas + lua cheia
    this.drawTiledLayer(ctx, BG_F5_SKY_SRC, camX * 0.02, rs, {
      tileH: VIEW_H,
      y: 0,
      mirror: false,
    });

    // Camada 2 (0.10x): montanhas e nuvens baixas com base estendida até o rodapé
    this.drawTiledLayer(ctx, BG_F5_MOUNTAINS_SRC, camX * 0.1, rs, {
      tileH: VIEW_H,
      y: 0,
      mirror: true,
    });

    // Camada 3 (0.22x): jardim noturno com ciprestes, arco e lanternas (base estendida)
    this.drawTiledLayer(ctx, BG_F5_GARDEN_SRC, camX * 0.22, rs, {
      tileH: VIEW_H,
      y: 0,
      mirror: true,
    });

    // Partículas sutis de vaga-lumes/esporos flutuando entre jardim e tulipas
    this.drawFireflies(
      ctx,
      camX,
      time,
      this.backFireflies ?? (this.backFireflies = this.makeFireflies(28, false)),
      0.72
    );

    // Camada 4 (0.42x, ainda ATRÁS das plataformas): tulipas ancoradas na borda inferior
    const tulips = AssetManager.getRawImage(BG_F5_TULIPS_SRC);
    if (tulips) {
      const tulipH = 340;
      const tulipW = Math.round(tulipH * (tulips.naturalWidth / tulips.naturalHeight));
      this.drawTiledLayer(ctx, BG_F5_TULIPS_SRC, camX * 0.42, rs, {
        tileW: tulipW,
        tileH: tulipH,
        y: VIEW_H - tulipH,
        mirror: false,
      });
    }

    // Véu bem sutil atrás das plataformas para destacar o terreno e a protagonista
    const veil = ctx.createLinearGradient(0, 0, 0, VIEW_H);
    veil.addColorStop(0, "rgba(18, 16, 42, 0.04)");
    veil.addColorStop(0.65, "rgba(18, 16, 42, 0.09)");
    veil.addColorStop(1, "rgba(12, 12, 32, 0.16)");
    ctx.fillStyle = veil;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  }

  /** Vaga-lumes/esporos dourados discretos na frente do cenário (nenhum elemento figurativo). */
  static drawForegroundFireflies(
    ctx: CanvasRenderingContext2D,
    camX: number,
    time: number
  ) {
    this.drawFireflies(
      ctx,
      camX,
      time,
      this.frontFireflies ?? (this.frontFireflies = this.makeFireflies(10, true)),
      0.6
    );
  }

  private static drawFireflies(
    ctx: CanvasRenderingContext2D,
    camX: number,
    time: number,
    list: Firefly[],
    maxAlpha: number
  ) {
    const span = VIEW_W + 60;
    for (const f of list) {
      const x =
        mod(f.baseX - camX * f.par + Math.sin(time * 0.7 + f.phase) * 18, span) - 30;
      const y =
        mod(f.baseY - time * (4 + f.speed * 7) + Math.cos(time * 1.1 + f.phase) * 6, VIEW_H + 20) -
        10;
      const tw = 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(time * 2.6 + f.phase));
      ctx.globalAlpha = tw * maxAlpha;
      ctx.fillStyle = f.color;
      ctx.fillRect(Math.round(x), Math.round(y), f.size, f.size);
    }
    ctx.globalAlpha = 1;
  }

  private static drawTiledLayer(
    ctx: CanvasRenderingContext2D,
    src: string,
    scroll: number,
    rs: number,
    options: { tileW?: number; tileH: number; y: number; mirror: boolean }
  ) {
    const img = AssetManager.getRawImage(src);
    if (!img) return;
    const tileH = options.tileH;
    const tileW =
      options.tileW ?? Math.round(tileH * (img.naturalWidth / img.naturalHeight));
    const y = options.y;

    const first = Math.floor(scroll / tileW);
    const count = Math.ceil(VIEW_W / tileW) + 2;

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    for (let i = 0; i < count; i++) {
      const tileIndex = first + i;
      const x0 = Math.floor((tileIndex * tileW - scroll) * rs) / rs;
      const x1 = Math.floor(((tileIndex + 1) * tileW - scroll) * rs) / rs;
      const drawW = x1 - x0;
      const flip = options.mirror && Math.abs(tileIndex) % 2 === 1;
      if (flip) {
        ctx.save();
        ctx.translate(x0 + drawW, y);
        ctx.scale(-1, 1);
        ctx.drawImage(img, 0, 0, drawW, tileH);
        ctx.restore();
      } else {
        ctx.drawImage(img, x0, y, drawW, tileH);
      }
    }
    ctx.restore();
  }
}
