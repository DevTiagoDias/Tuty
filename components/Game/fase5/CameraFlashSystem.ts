// components/Game/fase5/CameraFlashSystem.ts

import type { CameraPickupConfig, Rect } from "../types/game.types";
import { InputHandler } from "../engine/InputHandler";
import type { Player } from "../entities/Player";
import { AssetManager } from "../engine/AssetManager";

export const PLAYER_CAM_MOVE_SRC = "/sprites/fase5/player_camera_move.png";
export const PLAYER_CAM_FLASH_SRC = "/sprites/fase5/player_camera_flash.png";
export const CAMERA_PICKUP_SRC = "/sprites/fase5/camera_pickup.png";
export const CAMERA_HUD_SRC = "/sprites/fase5/camera_hud.png";

// Dimensões exatas das folhas empacotadas em public/sprites/fase5/
const MOVE_CELL_W = 380;
const MOVE_CELL_H = 460;
const MOVE_ANCHOR_X = 200;
const MOVE_ANCHOR_Y = 452;

const FLASH_CELL_W = 480;
const FLASH_CELL_H = 440;
const FLASH_ANCHOR_X = 160;
const FLASH_ANCHOR_Y = 432;

const HUD_CELL_W = 480;
const HUD_CELL_H = 500;

// Altura em pé da personagem (52 px lógicos, igual às Fases 1–4)
const PLAYER_SCALE = 52 / 369;

export const FLASH_ANIM_DURATION = 0.44;
export const FLASH_COOLDOWN = 1.35;
export const FLASH_RANGE_X = 160;
export const FLASH_HALF_H_NEAR = 28;
export const FLASH_HALF_H_FAR = 74;

/** Limites de tempo dos 6 quadros de player_camera_flash.png (Q1..Q6). */
const FLASH_FRAME_ENDS = [0.05, 0.11, 0.17, 0.26, 0.36, FLASH_ANIM_DURATION];

export class CameraFlashSystem {
  public hasCamera = false;
  public cooldownTimer = 0;
  public flashElapsed = -1; // < 0 = inativo; >= 0 = em animação [0..FLASH_ANIM_DURATION]
  public hitIdsThisFlash = new Set<string>();
  private ghostSilCache = new WeakMap<HTMLCanvasElement, HTMLCanvasElement>();
  private frameCache = new Map<string, HTMLCanvasElement>();

  public equip() {
    this.hasCamera = true;
    this.cooldownTimer = 0;
    this.flashElapsed = -1;
    this.hitIdsThisFlash.clear();
  }

  public reset(keepCamera = false) {
    this.hasCamera = keepCamera;
    this.cooldownTimer = 0;
    this.flashElapsed = -1;
    this.hitIdsThisFlash.clear();
  }

  public isFiring(): boolean {
    return this.flashElapsed >= 0 && this.flashElapsed < FLASH_ANIM_DURATION;
  }

  public isReady(): boolean {
    return this.hasCamera && this.cooldownTimer <= 0 && !this.isFiring();
  }

  /** Retorna progresso da recarga de 0 (acabou de disparar) até 1 (pronta). */
  public getCooldownProgress(): number {
    if (!this.hasCamera) return 0;
    if (this.cooldownTimer <= 0) return 1;
    return Math.max(0, Math.min(1, 1 - this.cooldownTimer / FLASH_COOLDOWN));
  }

  /** Retorna o quadro atual [0..5] da animação de disparo, ou -1 se parada/andando. */
  public getFlashFrameIndex(): number {
    if (!this.isFiring()) return -1;
    for (let i = 0; i < FLASH_FRAME_ENDS.length; i++) {
      if (this.flashElapsed < FLASH_FRAME_ENDS[i]) return i;
    }
    return 5;
  }

  /** A hitbox do cone fica ativa SOMENTE nos quadros 4 e 5 (índices 3 e 4). */
  public isHitboxActive(): boolean {
    const f = this.getFlashFrameIndex();
    return f === 3 || f === 4;
  }

  /**
   * Mapeia os 4 quadros de camera_hud.png:
   * 0 = recarregando (< 50%), 1 = quase pronta (50%..99%),
   * 2 = brilho máximo (pronta para disparar), 3 = transição/descanso durante o disparo.
   */
  public getHudFrameIndex(): 0 | 1 | 2 | 3 {
    if (this.isFiring()) return 3;
    const p = this.getCooldownProgress();
    if (p >= 1) return 2;
    if (p >= 0.5) return 1;
    return 0;
  }

  public update(dt: number) {
    if (this.cooldownTimer > 0) {
      this.cooldownTimer = Math.max(0, this.cooldownTimer - dt);
    }
    if (this.flashElapsed >= 0) {
      this.flashElapsed += dt;
      if (this.flashElapsed >= FLASH_ANIM_DURATION) {
        this.flashElapsed = -1;
        this.hitIdsThisFlash.clear();
      }
    }
  }

  public tryTrigger(input: InputHandler): boolean {
    if (!this.isReady()) return false;
    if (input.state.flashBufferTimer <= 0) return false;
    input.consumeFlashBuffer();
    this.flashElapsed = 0;
    this.cooldownTimer = FLASH_COOLDOWN;
    this.hitIdsThisFlash.clear();
    return true;
  }

  public getConeOrigin(player: {
    x: number;
    y: number;
    w: number;
    h: number;
    facing: "left" | "right";
  }): { x: number; y: number } {
    return {
      x: player.facing === "right" ? player.x + player.w + 4 : player.x - 4,
      y: player.y + player.h * 0.34,
    };
  }

  static isRectInCone(
    originX: number,
    originY: number,
    facing: "left" | "right",
    rect: Rect
  ): boolean {
    const dir = facing === "right" ? 1 : -1;
    const nearX = dir === 1 ? rect.x + rect.w : rect.x;
    const farX = dir === 1 ? rect.x : rect.x + rect.w;

    const minDist = Math.min((nearX - originX) * dir, (farX - originX) * dir);
    const maxDist = Math.max((nearX - originX) * dir, (farX - originX) * dir);

    if (maxDist < -10 || minDist > FLASH_RANGE_X) return false;

    const sampleDist = Math.max(0, Math.min(FLASH_RANGE_X, (minDist + maxDist) / 2));
    const t = sampleDist / FLASH_RANGE_X;
    const halfH = FLASH_HALF_H_NEAR + (FLASH_HALF_H_FAR - FLASH_HALF_H_NEAR) * t;
    const rectTop = rect.y;
    const rectBottom = rect.y + rect.h;
    return rectBottom >= originY - halfH && rectTop <= originY + halfH;
  }

  /* ---------------------------------------------------------------- */
  /*  Renderização crisp pixel art (imageSmoothingEnabled = false)     */
  /* ---------------------------------------------------------------- */

  private getBakedCell(
    src: string,
    index: number,
    cellW: number,
    cellH: number,
    targetW: number,
    targetH: number
  ): HTMLCanvasElement | null {
    const img = AssetManager.getRawImage(src);
    if (!img) return null;

    const dw = Math.max(1, Math.round(targetW));
    const dh = Math.max(1, Math.round(targetH));
    const key = `${src}|${index}|${dw}x${dh}`;
    const existing = this.frameCache.get(key);
    if (existing) return existing;

    const out = document.createElement("canvas");
    out.width = dw;
    out.height = dh;
    const octx = out.getContext("2d")!;
    octx.imageSmoothingEnabled = false;
    octx.drawImage(img, index * cellW, 0, cellW, cellH, 0, 0, dw, dh);
    this.frameCache.set(key, out);
    return out;
  }

  private pickMoveFrame(player: Player): number {
    if (!player.isGrounded) {
      return player.vy < 60 ? 6 : 7; // Q7 pulo, Q8 queda/aterrissagem
    }
    if (Math.abs(player.vx) > 15) {
      const step = Math.floor(player.animTimer * 1.15);
      return 1 + (step % 5); // Q2..Q6 corrida
    }
    return 0; // Q1 idle
  }

  public drawPickup(
    ctx: CanvasRenderingContext2D,
    pickup: CameraPickupConfig,
    time: number,
    rs: number
  ) {
    if (pickup.collected) return;
    const img = AssetManager.getRawImage(CAMERA_PICKUP_SRC);
    const bob = Math.sin(time * 3.1) * 4;
    const cx = Math.round(pickup.x);
    const cy = Math.round(pickup.y + bob);

    // Halo lunar dourado sutil
    const halo = ctx.createRadialGradient(cx, cy, 3, cx, cy, 24);
    halo.addColorStop(0, "rgba(253, 224, 71, 0.42)");
    halo.addColorStop(0.55, "rgba(196, 181, 253, 0.16)");
    halo.addColorStop(1, "rgba(196, 181, 253, 0)");
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(cx, cy, 24, 0, Math.PI * 2);
    ctx.fill();

    if (img) {
      const targetH = 24;
      const targetW = Math.round(targetH * (img.naturalWidth / img.naturalHeight));
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(
        img,
        Math.round((cx - targetW / 2) * rs) / rs,
        Math.round((cy - targetH / 2) * rs) / rs,
        targetW,
        targetH
      );
      ctx.restore();
    }

    // Pequenos brilhos via código ao redor da câmera
    ctx.fillStyle = "#fef08a";
    for (let i = 0; i < 4; i++) {
      const angle = time * 1.9 + i * (Math.PI / 2);
      const tw = 0.35 + 0.65 * Math.sin(time * 5 + i * 1.7);
      ctx.globalAlpha = tw;
      const sx = Math.round(cx + Math.cos(angle) * 16);
      const sy = Math.round(cy + Math.sin(angle) * 12);
      ctx.fillRect(sx - 1, sy, 3, 1);
      ctx.fillRect(sx, sy - 1, 1, 3);
    }
    ctx.globalAlpha = 1;

    // Etiqueta discreta "PEGAR CÂMERA"
    const label = "PEGAR CÂMERA";
    const ly = cy - 24;
    ctx.font = "bold 9px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const tw = ctx.measureText(label).width + 12;
    ctx.fillStyle = "rgba(14, 12, 34, 0.82)";
    ctx.fillRect(Math.round(cx - tw / 2), Math.round(ly - 8), Math.round(tw), 16);
    ctx.strokeStyle = "#fde047";
    ctx.lineWidth = 1;
    ctx.strokeRect(
      Math.round(cx - tw / 2) + 0.5,
      Math.round(ly - 8) + 0.5,
      Math.round(tw) - 1,
      15
    );
    ctx.fillStyle = "#fef08a";
    ctx.fillText(label, cx, ly + 0.5);
  }

  public drawPlayerWithCamera(
    ctx: CanvasRenderingContext2D,
    player: Player,
    time: number,
    rs: number
  ): boolean {
    const flashFrame = this.getFlashFrameIndex();
    const isFlashPose = flashFrame >= 0;
    const src = isFlashPose ? PLAYER_CAM_FLASH_SRC : PLAYER_CAM_MOVE_SRC;
    const idx = isFlashPose ? flashFrame : this.pickMoveFrame(player);
    const cellW = isFlashPose ? FLASH_CELL_W : MOVE_CELL_W;
    const cellH = isFlashPose ? FLASH_CELL_H : MOVE_CELL_H;
    const anchorX = isFlashPose ? FLASH_ANCHOR_X : MOVE_ANCHOR_X;
    const anchorY = isFlashPose ? FLASH_ANCHOR_Y : MOVE_ANCHOR_Y;

    const w = cellW * PLAYER_SCALE;
    const h = cellH * PLAYER_SCALE;
    const baked = this.getBakedCell(src, idx, cellW, cellH, w * rs, h * rs);
    if (!baked) return false;

    const drawX = -anchorX * PLAYER_SCALE;
    const drawY = -anchorY * PLAYER_SCALE;

    ctx.save();
    if (player.invulnTimer > 0 && Math.floor(time * 16) % 2 === 0) {
      ctx.globalAlpha = 0.45;
    }
    ctx.translate(
      Math.round((player.x + player.w / 2) * rs) / rs,
      Math.round((player.y + player.h + 1) * rs) / rs
    );
    ctx.scale(player.facing === "left" ? -1 : 1, 1);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(baked, drawX, drawY, w, h);
    ctx.restore();
    return true;
  }

  public drawPlayerGhosts(
    ctx: CanvasRenderingContext2D,
    player: Player,
    rs: number
  ): boolean {
    if (!player.ghosts || player.ghosts.length === 0) return true;
    const idx = this.pickMoveFrame(player);
    const w = MOVE_CELL_W * PLAYER_SCALE;
    const h = MOVE_CELL_H * PLAYER_SCALE;
    const baked = this.getBakedCell(
      PLAYER_CAM_MOVE_SRC,
      idx,
      MOVE_CELL_W,
      MOVE_CELL_H,
      w * rs,
      h * rs
    );
    if (!baked) return false;

    let sil = this.ghostSilCache.get(baked);
    if (!sil) {
      sil = document.createElement("canvas");
      sil.width = baked.width;
      sil.height = baked.height;
      const s = sil.getContext("2d")!;
      s.imageSmoothingEnabled = false;
      s.drawImage(baked, 0, 0);
      s.globalCompositeOperation = "source-in";
      s.fillStyle = "#c4b5fd";
      s.fillRect(0, 0, sil.width, sil.height);
      this.ghostSilCache.set(baked, sil);
    }

    const drawX = -MOVE_ANCHOR_X * PLAYER_SCALE;
    const drawY = -MOVE_ANCHOR_Y * PLAYER_SCALE;
    for (const g of player.ghosts) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, g.alpha) * 0.36;
      ctx.translate(
        Math.round((g.x + player.w / 2) * rs) / rs,
        Math.round((g.y + player.h + 1) * rs) / rs
      );
      ctx.scale(g.facing === "left" ? -1 : 1, 1);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(sil, drawX, drawY, w, h);
      ctx.restore();
    }
    return true;
  }

  public drawHudAndScreenFlash(
    ctx: CanvasRenderingContext2D,
    shields: number,
    maxShields: number,
    toastTimer: number,
    rs: number
  ) {
    // Clarão suave de tela apenas nos quadros 4 e 5 do disparo
    if (this.isHitboxActive()) {
      ctx.save();
      ctx.fillStyle = "rgba(254, 249, 195, 0.14)";
      ctx.fillRect(0, 0, 800, 400);
      ctx.restore();
    }

    // Painel compacto ao lado do contador de corações: camera_hud.png + barra + [F] + vidas
    const x = 114;
    const y = 12;
    const w = this.hasCamera ? 136 : 74;
    const h = 34;

    ctx.save();
    ctx.fillStyle = "rgba(14, 12, 34, 0.76)";
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = this.isReady() ? "#fde047" : "rgba(167, 139, 250, 0.6)";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);

    // Ícone de camera_hud.png (4 quadros)
    const hudFrame = this.getHudFrameIndex();
    const iconH = 26;
    const iconW = Math.round(iconH * (HUD_CELL_W / HUD_CELL_H));
    if (this.hasCamera) {
      const cell = this.getBakedCell(
        CAMERA_HUD_SRC,
        hudFrame,
        HUD_CELL_W,
        HUD_CELL_H,
        iconW * rs,
        iconH * rs
      );
      if (cell) {
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(cell, x + 6, y + 4, iconW, iconH);
      }

      // Barra de cooldown dourada limpa
      const bx = x + 36;
      const by = y + 20;
      const bw = 42;
      const bh = 5;
      const prog = this.getCooldownProgress();
      ctx.fillStyle = "rgba(255, 255, 255, 0.16)";
      ctx.fillRect(bx, by, bw, bh);
      ctx.fillStyle = prog >= 1 ? "#fde047" : "#a78bfa";
      ctx.fillRect(bx, by, Math.round(bw * prog), bh);

      ctx.font = "bold 9px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillStyle = prog >= 1 ? "#fef08a" : "#cbd5e1";
      ctx.fillText(prog >= 1 ? "[F] OK" : "[F] ...", bx, y + 12);
    }

    // Indicadores discretos de escudo/vida lunar
    const pipsStartX = this.hasCamera ? x + 88 : x + 14;
    for (let i = 0; i < maxShields; i++) {
      const px = pipsStartX + i * 14;
      const py = y + 13;
      const full = i < shields;
      ctx.fillStyle = full ? "#c4b5fd" : "rgba(255, 255, 255, 0.18)";
      ctx.fillRect(px, py, 9, 9);
      if (full) {
        ctx.fillStyle = "#fde68a";
        ctx.fillRect(px + 2, py + 2, 5, 5);
      }
    }
    ctx.restore();

    // Toast breve ao coletar a câmera
    if (toastTimer > 0) {
      const a = Math.min(1, toastTimer / 0.55, (3.4 - toastTimer) / 0.25 + 0.05);
      const text = "Câmera coletada! Aperte F para iluminar as sombras";
      ctx.save();
      ctx.globalAlpha = Math.max(0, a);
      ctx.font = "bold 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const tw = ctx.measureText(text).width + 26;
      const ty = 72;
      ctx.fillStyle = "rgba(14, 12, 34, 0.86)";
      ctx.fillRect(Math.round(400 - tw / 2), ty - 12, Math.round(tw), 24);
      ctx.strokeStyle = "#fde047";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(
        Math.round(400 - tw / 2) + 0.5,
        ty - 12 + 0.5,
        Math.round(tw) - 1,
        23
      );
      ctx.fillStyle = "#fef08a";
      ctx.fillText(text, 400, ty + 0.5);
      ctx.restore();
    }
  }
}
