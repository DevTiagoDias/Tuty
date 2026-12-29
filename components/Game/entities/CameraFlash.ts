import type { DragonKind, Rect } from "../types/game.types";
import { InputHandler } from "../engine/InputHandler";
import { DragonEnemy } from "./DragonEnemy";

export const FLASH_COOLDOWN = 0.65;
export const FLASH_ACTIVE_DURATION = 0.2;
export const FLASH_SHOOT_POSE_DURATION = 0.36;
export const FLASH_RANGE_X = 148;
export const FLASH_BACK_PAD = 14;
export const FLASH_HALF_HEIGHT_NEAR = 28;
export const FLASH_HALF_HEIGHT_FAR = 58;

export interface FlashHitEvent {
  enemyId: string;
  x: number;
  y: number;
  kind: DragonKind;
  outcome: "stunned" | "photographed";
}

export interface FlashBurst {
  x: number;
  y: number;
  facing: "left" | "right";
}

export class CameraFlash {
  public hasCamera = false;
  public cooldownTimer = 0;
  public burstTimer = 0;
  public shootPoseTimer = 0;
  public lastBurst: FlashBurst | null = null;

  public equip() {
    this.hasCamera = true;
  }

  public update(dt: number) {
    if (this.cooldownTimer > 0) {
      this.cooldownTimer = Math.max(0, this.cooldownTimer - dt);
    }
    if (this.burstTimer > 0) {
      this.burstTimer = Math.max(0, this.burstTimer - dt);
    }
    if (this.shootPoseTimer > 0) {
      this.shootPoseTimer = Math.max(0, this.shootPoseTimer - dt);
    }
  }

  public isReady(): boolean {
    return this.hasCamera && this.cooldownTimer <= 0;
  }

  public cooldownProgress(): number {
    if (!this.hasCamera) return 0;
    if (this.cooldownTimer <= 0) return 1;
    return 1 - this.cooldownTimer / FLASH_COOLDOWN;
  }

  public static isRectInCone(
    originX: number,
    originY: number,
    facing: "left" | "right",
    rect: Rect
  ): boolean {
    const dir = facing === "right" ? 1 : -1;
    const d1 = (rect.x - originX) * dir;
    const d2 = (rect.x + rect.w - originX) * dir;
    const fMin = Math.min(d1, d2);
    const fMax = Math.max(d1, d2);

    if (fMax < -FLASH_BACK_PAD || fMin > FLASH_RANGE_X) {
      return false;
    }

    const fSample = Math.max(
      0,
      Math.min(
        FLASH_RANGE_X,
        (Math.max(0, fMin) + Math.min(FLASH_RANGE_X, fMax)) / 2
      )
    );
    const t = fSample / FLASH_RANGE_X;
    const halfH =
      FLASH_HALF_HEIGHT_NEAR +
      t * (FLASH_HALF_HEIGHT_FAR - FLASH_HALF_HEIGHT_NEAR);

    return rect.y < originY + halfH && rect.y + rect.h > originY - halfH;
  }

  public tryFire(
    player: { x: number; y: number; w: number; h: number; facing: "left" | "right" },
    input: InputHandler,
    enemies: DragonEnemy[]
  ): FlashHitEvent[] {
    if (
      !this.hasCamera ||
      input.state.flashBufferTimer <= 0 ||
      this.cooldownTimer > 0
    ) {
      return [];
    }

    input.consumeFlashBuffer();
    this.cooldownTimer = FLASH_COOLDOWN;
    this.burstTimer = FLASH_ACTIVE_DURATION;
    this.shootPoseTimer = FLASH_SHOOT_POSE_DURATION;

    const originX =
      player.facing === "right" ? player.x + player.w + 2 : player.x - 2;
    const originY = player.y + player.h * 0.36;
    this.lastBurst = { x: originX, y: originY, facing: player.facing };

    const hits: FlashHitEvent[] = [];
    for (const enemy of enemies) {
      if (!enemy.isTargetable()) continue;
      if (!CameraFlash.isRectInCone(originX, originY, player.facing, enemy)) {
        continue;
      }
      const outcome = enemy.onFlashed();
      hits.push({
        enemyId: enemy.id,
        x: enemy.x + enemy.w / 2,
        y: enemy.y + enemy.h / 2,
        kind: enemy.kind,
        outcome,
      });
    }

    return hits;
  }
}
