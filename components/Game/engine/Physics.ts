import type { PlatformConfig, Rect } from "../types/game.types";

export const PHYSICS_CONFIG = {
  GRAVITY: 1800,       // pixels/s²
  MAX_FALL_SPEED: 750, // velocidade terminal
  FRICTION: 0.85,
};

export class Physics {
  static applyGravity(vy: number, dt: number): number {
    return Math.min(
      vy + PHYSICS_CONFIG.GRAVITY * dt,
      PHYSICS_CONFIG.MAX_FALL_SPEED
    );
  }

  static checkAABB(a: Rect, b: Rect): boolean {
    return (
      a.x < b.x + b.w &&
      a.x + a.w > b.x &&
      a.y < b.y + b.h &&
      a.y + a.h > b.y
    );
  }

  /** Retorna o Y da superfície caminhável de uma plataforma em rampa no ponto X. */
  static getSlopeSurfaceY(plat: PlatformConfig, centerX: number): number {
    const t = Math.max(0, Math.min(1, (centerX - plat.x) / Math.max(1, plat.w)));
    return plat.slope === "up"
      ? plat.y + (1 - t) * plat.h
      : plat.y + t * plat.h;
  }

  static resolveHorizontalCollisions(
    entity: Rect,
    vx: number,
    platforms: PlatformConfig[]
  ): number {
    for (const plat of platforms) {
      if (plat.slope) continue;
      if (this.checkAABB(entity, plat)) {
        if (vx > 0) {
          entity.x = plat.x - entity.w;
        } else if (vx < 0) {
          entity.x = plat.x + plat.w;
        }
        return 0; // Zera velocidade horizontal ao colidir na parede
      }
    }
    return vx;
  }

  static resolveVerticalCollisions(
    entity: Rect,
    vy: number,
    platforms: PlatformConfig[]
  ): { vy: number; isGrounded: boolean } {
    let isGrounded = false;
    const cx = entity.x + entity.w / 2;

    for (const plat of platforms) {
      if (plat.slope) {
        if (cx < plat.x || cx > plat.x + plat.w) continue;
        const surfaceY = this.getSlopeSurfaceY(plat, cx);
        const feetY = entity.y + entity.h;
        if (vy >= 0 && feetY >= surfaceY - 14 && feetY <= surfaceY + 20) {
          entity.y = surfaceY - entity.h;
          vy = 0;
          isGrounded = true;
        }
        continue;
      }

      if (this.checkAABB(entity, plat)) {
        if (vy > 0) {
          // Caindo sobre a plataforma
          entity.y = plat.y - entity.h;
          isGrounded = true;
        } else if (vy < 0) {
          // Batendo a cabeça embaixo da plataforma
          entity.y = plat.y + plat.h;
        }
        vy = 0;
      }
    }

    return { vy, isGrounded };
  }
}