import type { DragonKind, EnemySpawnConfig, Rect, Vector2D } from "../types/game.types";

export type DragonState = "patrol" | "stunned" | "fleeing" | "gone";

export class DragonEnemy implements Rect {
  public readonly id: string;
  public readonly kind: DragonKind;
  public readonly spawn: EnemySpawnConfig;
  public readonly w: number;
  public readonly h: number;
  public readonly maxHp: number;
  public readonly anchorY: number;
  public readonly minX: number;
  public readonly maxX: number;

  public x: number;
  public y: number;
  public vx: number;
  public vy = 0;
  public hp: number;
  public state: DragonState = "patrol";
  public stunTimer = 0;
  public fleeTimer = 0;
  public animTimer = 0;
  public hitFlashTimer = 0;
  public facing: "left" | "right" = "left";

  constructor(cfg: EnemySpawnConfig) {
    this.id = cfg.id;
    this.kind = cfg.kind;
    this.spawn = { ...cfg };

    if (cfg.kind === "deadly_nadder") {
      this.w = 38;
      this.h = 34;
      this.maxHp = 1;
      this.vx = -78;
    } else if (cfg.kind === "terrible_terror") {
      this.w = 30;
      this.h = 24;
      this.maxHp = 1;
      this.vx = -76;
    } else {
      this.w = 50;
      this.h = 30;
      this.maxHp = 2;
      this.vx = -96;
    }

    this.x = cfg.x;
    this.y = cfg.y;
    this.anchorY = cfg.y;
    this.minX = cfg.minX;
    this.maxX = cfg.maxX;
    this.hp = this.maxHp;
  }

  public update(dt: number, playerCenter: Vector2D) {
    this.animTimer += dt;
    this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);

    if (this.state === "gone") return;

    if (this.state === "fleeing") {
      this.fleeTimer += dt;
      this.vy -= 260 * dt;
      this.x += this.vx * dt;
      this.y += this.vy * dt;
      if (this.fleeTimer >= 1.4 || this.y < -90) {
        this.state = "gone";
      }
      return;
    }

    if (this.state === "stunned") {
      this.stunTimer -= dt;
      this.y =
        this.kind === "night_fury"
          ? this.anchorY + Math.sin(this.animTimer * 4) * 4
          : this.anchorY;
      if (this.stunTimer <= 0) {
        this.stunTimer = 0;
        this.state = "patrol";
      }
      return;
    }

    // state === "patrol"
    const rightBound = Math.max(this.minX, this.maxX - this.w);

    if (this.kind === "terrible_terror" || this.kind === "deadly_nadder") {
      const baseSpeed = this.kind === "deadly_nadder" ? 78 : 76;
      const centerX = this.x + this.w / 2;
      const centerY = this.y + this.h / 2;
      const seesPlayer =
        Math.abs(playerCenter.x - centerX) < 170 &&
        Math.abs(playerCenter.y - centerY) < 56 &&
        playerCenter.x >= this.minX &&
        playerCenter.x <= this.maxX;

      if (seesPlayer) {
        const dir = playerCenter.x < centerX ? -1 : 1;
        this.vx = dir * 118;
      } else {
        const dir = this.vx < 0 ? -1 : 1;
        this.vx = dir * baseSpeed;
      }

      this.x += this.vx * dt;
      if (this.x <= this.minX) {
        this.x = this.minX;
        this.vx = Math.abs(this.vx);
      } else if (this.x >= rightBound) {
        this.x = rightBound;
        this.vx = -Math.abs(this.vx);
      }
      this.y = this.anchorY;
      this.facing = this.vx >= 0 ? "right" : "left";
      return;
    }

    // night_fury sinusoidal flight patrol
    const dir = this.vx < 0 ? -1 : 1;
    this.vx = dir * 96;
    this.x += this.vx * dt;
    if (this.x <= this.minX) {
      this.x = this.minX;
      this.vx = 96;
    } else if (this.x >= rightBound) {
      this.x = rightBound;
      this.vx = -96;
    }
    this.y = this.anchorY + Math.sin(this.animTimer * 2.5 + this.minX * 0.02) * 20;
    this.facing = this.vx >= 0 ? "right" : "left";
  }

  public onFlashed(): "stunned" | "photographed" {
    this.hp -= 1;
    this.hitFlashTimer = 0.22;

    if (this.hp <= 0) {
      this.state = "fleeing";
      this.fleeTimer = 0;
      this.vy = -145;
      this.vx = (this.facing === "right" ? 1 : -1) * 95;
      return "photographed";
    }

    this.state = "stunned";
    this.stunTimer = 2.6;
    return "stunned";
  }

  public canHurtPlayer(): boolean {
    return this.state === "patrol";
  }

  public isTargetable(): boolean {
    return this.state === "patrol" || this.state === "stunned";
  }

  public resetIfActive() {
    if (this.state === "patrol" || this.state === "stunned") {
      this.x = this.spawn.x;
      this.y = this.spawn.y;
      this.hp = this.maxHp;
      this.state = "patrol";
      this.stunTimer = 0;
      this.hitFlashTimer = 0;
      this.vx =
        this.kind === "deadly_nadder"
          ? -78
          : this.kind === "terrible_terror"
            ? -76
            : -96;
      this.facing = "left";
    }
  }
}
