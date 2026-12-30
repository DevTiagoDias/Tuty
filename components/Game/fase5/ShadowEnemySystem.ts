// components/Game/fase5/ShadowEnemySystem.ts

import type {
  AmbushPropConfig,
  LevelConfig,
  PlatformConfig,
  Rect,
  ShadowPropKind,
} from "../types/game.types";
import { AssetManager } from "../engine/AssetManager";
import { CameraFlashSystem } from "./CameraFlashSystem";

export const SHADOW_SHEET_SRC = "/sprites/fase5/shadow_enemy_sheet.png";

// Grade empacotada: 11 linhas x 6 colunas, célula 250x200, linha de chão em y=194
const CELL_W = 250;
const CELL_H = 200;
const CELL_BASELINE_Y = 194;
const SHADOW_SCALE = 48 / 156;

const ROW_INDEX = {
  spawn_puddle: 0,
  spawn_smoke: 1,
  rock: 2,
  crate: 3,
  barrel: 4,
  bush: 5,
  signpost: 6,
  lunge: 7,
  walk: 8,
  stunned: 9,
  dissipate: 10,
} as const;

export const PROP_AMBUSH_PROBABILITY = 0.7;
export const PROP_DETECT_RANGE_X = 175;
export const PROP_DETECT_RANGE_Y = 115;
export const PROP_PEEK_DURATION = 0.54;
export const PROP_EMERGE_DURATION = 0.28;

export const SPAWN_TELEGRAPH_DURATION = 0.75;
export const SHADOW_STUN_DURATION = 0.6;
export const SHADOW_DISSIPATE_DURATION = 0.55;
export const SHADOW_LUNGE_DURATION = 0.85;
export const SHADOW_LUNGE_COOLDOWN = 1.4;

export const BACK_SPAWN_MIN_COOLDOWN = 9.0;
export const BACK_SPAWN_MAX_COOLDOWN = 14.0;
export const BACK_SPAWN_MIN_DIST = 120;
export const BACK_SPAWN_MAX_DIST = 160;

export type AmbushPropState =
  | "idle_decorative"
  | "hidden"
  | "peeking"
  | "emerging"
  | "empty";

export type ShadowSpawnKind = "spawn_puddle" | "spawn_smoke";

export type ShadowState =
  | "spawning"
  | "walk"
  | "lunge"
  | "stunned"
  | "dissipate"
  | "removed";

export interface AmbushPropInstance {
  id: string;
  kind: ShadowPropKind;
  x: number;
  y: number;
  guaranteed: boolean;
  flip: boolean;
  hasShadow: boolean;
  state: AmbushPropState;
  stateTimer: number;
  frame: number;
}

export class ShadowEntity implements Rect {
  public id: string;
  public x: number;
  public y: number;
  public w = 28;
  public h = 44;
  public facing: "left" | "right";
  public state: ShadowState = "spawning";
  public spawnKind: ShadowSpawnKind;
  public stateTimer = 0;
  public animTimer = 0;
  public lungeCooldown = 0.4;
  public patrolMinX: number;
  public patrolMaxX: number;
  public supportY: number;

  constructor(params: {
    id: string;
    centerX: number;
    groundY: number;
    patrolMinX: number;
    patrolMaxX: number;
    facing: "left" | "right";
    spawnKind: ShadowSpawnKind;
    initialState?: ShadowState;
  }) {
    this.id = params.id;
    this.w = 28;
    this.h = 44;
    this.x = params.centerX - this.w / 2;
    this.y = params.groundY - this.h;
    this.supportY = params.groundY;
    this.patrolMinX = params.patrolMinX;
    this.patrolMaxX = params.patrolMaxX;
    this.facing = params.facing;
    this.spawnKind = params.spawnKind;
    this.state = params.initialState ?? "spawning";
  }

  public canHurtPlayer(): boolean {
    return this.state === "walk" || this.state === "lunge";
  }

  public onFlashed(): boolean {
    if (
      this.state === "stunned" ||
      this.state === "dissipate" ||
      this.state === "removed"
    ) {
      return false;
    }
    this.state = "stunned";
    this.stateTimer = 0;
    this.animTimer = 0;
    return true;
  }

  public update(dt: number, playerCenter: { x: number; y: number }) {
    this.stateTimer += dt;
    this.animTimer += dt;
    if (this.lungeCooldown > 0) {
      this.lungeCooldown = Math.max(0, this.lungeCooldown - dt);
    }

    const cx = this.x + this.w / 2;

    if (this.state === "spawning") {
      this.facing = playerCenter.x >= cx ? "right" : "left";
      if (this.stateTimer >= SPAWN_TELEGRAPH_DURATION) {
        this.state = "walk";
        this.stateTimer = 0;
        this.animTimer = 0;
      }
      return;
    }

    if (this.state === "stunned") {
      if (this.stateTimer >= SHADOW_STUN_DURATION) {
        this.state = "dissipate";
        this.stateTimer = 0;
        this.animTimer = 0;
      }
      return;
    }

    if (this.state === "dissipate") {
      if (this.stateTimer >= SHADOW_DISSIPATE_DURATION) {
        this.state = "removed";
      }
      return;
    }

    if (this.state === "removed") return;

    const dx = playerCenter.x - cx;
    const dy = Math.abs(playerCenter.y - (this.y + this.h / 2));

    if (this.state === "walk") {
      const dir = this.facing === "right" ? 1 : -1;
      const speed = 72;
      this.x += dir * speed * dt;
      if (this.x < this.patrolMinX) {
        this.x = this.patrolMinX;
        this.facing = "right";
      } else if (this.x + this.w > this.patrolMaxX) {
        this.x = this.patrolMaxX - this.w;
        this.facing = "left";
      }

      if (Math.abs(dx) <= 210 && dy <= 85 && this.lungeCooldown <= 0) {
        this.facing = dx >= 0 ? "right" : "left";
        this.state = "lunge";
        this.stateTimer = 0;
        this.animTimer = 0;
      }
      return;
    }

    if (this.state === "lunge") {
      const dir = this.facing === "right" ? 1 : -1;
      const speed = 165;
      this.x += dir * speed * dt;
      if (this.x < this.patrolMinX) {
        this.x = this.patrolMinX;
      } else if (this.x + this.w > this.patrolMaxX) {
        this.x = this.patrolMaxX - this.w;
      }
      if (this.stateTimer >= SHADOW_LUNGE_DURATION) {
        this.state = "walk";
        this.stateTimer = 0;
        this.lungeCooldown = SHADOW_LUNGE_COOLDOWN;
      }
    }
  }

  public getRowAndFrame(): { row: number; col: number } {
    if (this.state === "spawning") {
      const prog = Math.min(0.999, this.stateTimer / SPAWN_TELEGRAPH_DURATION);
      return {
        row: ROW_INDEX[this.spawnKind],
        col: Math.floor(prog * 6),
      };
    }
    if (this.state === "lunge") {
      return {
        row: ROW_INDEX.lunge,
        col: Math.floor(this.animTimer * 10) % 6,
      };
    }
    if (this.state === "stunned") {
      const prog = Math.min(0.999, this.stateTimer / SHADOW_STUN_DURATION);
      return {
        row: ROW_INDEX.stunned,
        col: Math.floor(prog * 6),
      };
    }
    if (this.state === "dissipate") {
      const prog = Math.min(0.999, this.stateTimer / SHADOW_DISSIPATE_DURATION);
      // Linha 11 possui apenas 5 quadros válidos (índices 0..4; coluna 5 é vazia)
      return {
        row: ROW_INDEX.dissipate,
        col: Math.floor(prog * 5),
      };
    }
    return {
      row: ROW_INDEX.walk,
      col: Math.floor(this.animTimer * 8) % 6,
    };
  }
}

export function findSolidGroundAt(
  x: number,
  nearY: number,
  platforms: PlatformConfig[]
): PlatformConfig | null {
  let best: PlatformConfig | null = null;
  let bestDist = Infinity;

  for (const plat of platforms) {
    if (plat.slope) continue;
    // Margem de 16 px para nunca spawnar em cima do vão ou na beirada
    if (x < plat.x + 16 || x > plat.x + plat.w - 16) continue;
    const dist = Math.abs(plat.y - nearY);
    if (dist > 120) continue;

    // Garante que a caixa da sombra não nasce presa dentro de outra plataforma/parede
    const shadowBox: Rect = { x: x - 14, y: plat.y - 42, w: 28, h: 40 };
    const blocked = platforms.some(
      (other) =>
        other !== plat &&
        !other.slope &&
        shadowBox.x < other.x + other.w &&
        shadowBox.x + shadowBox.w > other.x &&
        shadowBox.y < other.y + other.h &&
        shadowBox.y + shadowBox.h > other.y
    );
    if (blocked) continue;

    if (dist < bestDist) {
      bestDist = dist;
      best = plat;
    }
  }
  return best;
}

export class ShadowEnemySystem {
  public props: AmbushPropInstance[] = [];
  public shadows: ShadowEntity[] = [];
  public backSpawnCooldown = BACK_SPAWN_MIN_COOLDOWN;

  private readonly level: LevelConfig;
  private readonly rng: () => number;
  private nextShadowSeq = 1;
  private cellCache = new Map<string, HTMLCanvasElement>();

  constructor(level: LevelConfig, rng: () => number = Math.random) {
    this.level = level;
    this.rng = rng;
    this.reset(true);
  }

  public static rollProps(
    configs: AmbushPropConfig[],
    rng: () => number
  ): AmbushPropInstance[] {
    return configs.map((cfg) => {
      const hasShadow = cfg.guaranteed ? true : rng() < PROP_AMBUSH_PROBABILITY;
      return {
        id: cfg.id,
        kind: cfg.kind,
        x: cfg.x,
        y: cfg.y,
        guaranteed: Boolean(cfg.guaranteed),
        flip: Boolean(cfg.flip),
        hasShadow,
        state: hasShadow ? "hidden" : "idle_decorative",
        stateTimer: 0,
        frame: 0,
      };
    });
  }

  public reset(rerollProps = true) {
    this.shadows = [];
    this.nextShadowSeq = 1;
    this.backSpawnCooldown =
      BACK_SPAWN_MIN_COOLDOWN +
      this.rng() * (BACK_SPAWN_MAX_COOLDOWN - BACK_SPAWN_MIN_COOLDOWN);

    if (rerollProps || this.props.length === 0) {
      this.props = ShadowEnemySystem.rollProps(this.level.ambushProps ?? [], this.rng);
    } else {
      // Ao morrer/renascer no checkpoint, reativa apenas props que ainda não saíram
      // (mantendo o resultado do sorteio inicial da fase)
      for (const p of this.props) {
        if (p.hasShadow && p.state !== "empty") {
          p.state = "hidden";
          p.stateTimer = 0;
          p.frame = 0;
        }
      }
    }
  }

  public getActiveCount(): number {
    return this.shadows.filter(
      (s) => s.state !== "dissipate" && s.state !== "removed"
    ).length;
  }

  public applyFlashCone(
    origin: { x: number; y: number },
    facing: "left" | "right",
    hitIdsThisFlash: Set<string>
  ): ShadowEntity[] {
    const stunnedNow: ShadowEntity[] = [];
    for (const shadow of this.shadows) {
      if (hitIdsThisFlash.has(shadow.id)) continue;
      if (CameraFlashSystem.isRectInCone(origin.x, origin.y, facing, shadow)) {
        if (shadow.onFlashed()) {
          hitIdsThisFlash.add(shadow.id);
          stunnedNow.push(shadow);
        }
      }
    }
    return stunnedNow;
  }

  public trySpawnBehindPlayer(
    player: { x: number; y: number; w: number; h: number; facing: "left" | "right" },
    hasCamera: boolean,
    platforms: PlatformConfig[],
    worldWidth: number
  ): ShadowEntity | null {
    const sector2X = this.level.sector2StartX ?? 1380;
    if (!hasCamera || player.x < sector2X || player.x > worldWidth - 260) {
      return null;
    }

    const inSector3 = player.x >= sector2X + (worldWidth - sector2X) * 0.56;
    const maxConcurrent = inSector3 ? 3 : 2;
    if (this.getActiveCount() >= maxConcurrent) return null;
    if (this.backSpawnCooldown > 0) return null;

    const playerCenterX = player.x + player.w / 2;
    const playerBottomY = player.y + player.h;
    const backDir = player.facing === "right" ? -1 : 1;

    const primaryDist =
      BACK_SPAWN_MIN_DIST +
      this.rng() * (BACK_SPAWN_MAX_DIST - BACK_SPAWN_MIN_DIST);
    const candidates = [primaryDist, 120, 140, 160];

    for (const dist of candidates) {
      const spawnX = playerCenterX + backDir * dist;
      if (spawnX < 40 || spawnX > worldWidth - 40) continue;
      const ground = findSolidGroundAt(spawnX, playerBottomY, platforms);
      if (!ground) continue;

      const spawnKind: ShadowSpawnKind =
        this.rng() < 0.5 ? "spawn_puddle" : "spawn_smoke";
      const entity = new ShadowEntity({
        id: `back-shadow-${this.nextShadowSeq++}`,
        centerX: spawnX,
        groundY: ground.y,
        patrolMinX: ground.x + 8,
        patrolMaxX: ground.x + ground.w - 8,
        facing: player.facing, // vira na direção das costas da personagem
        spawnKind,
        initialState: "spawning",
      });
      this.shadows.push(entity);
      this.backSpawnCooldown =
        BACK_SPAWN_MIN_COOLDOWN +
        this.rng() * (BACK_SPAWN_MAX_COOLDOWN - BACK_SPAWN_MIN_COOLDOWN);
      return entity;
    }

    // Sem chão válido atrás (ex.: beira de penhasco): tenta novamente em breve sem spawnar no vazio
    this.backSpawnCooldown = 1.5;
    return null;
  }

  public update(
    dt: number,
    player: { x: number; y: number; w: number; h: number; facing: "left" | "right" },
    hasCamera: boolean,
    platforms: PlatformConfig[],
    worldWidth: number
  ) {
    const playerCenter = {
      x: player.x + player.w / 2,
      y: player.y + player.h / 2,
    };
    const playerBottomY = player.y + player.h;

    // 1. Atualiza props de emboscada
    for (const prop of this.props) {
      if (prop.state === "idle_decorative" || prop.state === "empty") {
        prop.frame = 0;
        continue;
      }

      if (prop.state === "hidden") {
        prop.frame = 0;
        if (
          hasCamera &&
          Math.abs(playerCenter.x - prop.x) <= PROP_DETECT_RANGE_X &&
          Math.abs(playerBottomY - prop.y) <= PROP_DETECT_RANGE_Y
        ) {
          prop.state = "peeking";
          prop.stateTimer = 0;
          prop.frame = 1;
        }
        continue;
      }

      prop.stateTimer += dt;

      if (prop.state === "peeking") {
        // Quadros 2, 3 e 4 (índices 1, 2 e 3): sombra espiando com olhos dourados
        const prog = Math.min(0.999, prop.stateTimer / PROP_PEEK_DURATION);
        prop.frame = 1 + Math.floor(prog * 3);
        if (prop.stateTimer >= PROP_PEEK_DURATION) {
          prop.state = "emerging";
          prop.stateTimer = 0;
          prop.frame = 4;
        }
        continue;
      }

      if (prop.state === "emerging") {
        // Quadros 5 e 6 (índices 4 e 5): sombra saindo de trás do objeto
        const prog = Math.min(0.999, prop.stateTimer / PROP_EMERGE_DURATION);
        prop.frame = 4 + Math.floor(prog * 2);
        if (prop.stateTimer >= PROP_EMERGE_DURATION) {
          prop.state = "empty";
          prop.frame = 0;
          const ground = findSolidGroundAt(prop.x, prop.y, platforms);
          const patrolMinX = ground ? ground.x + 8 : prop.x - 90;
          const patrolMaxX = ground ? ground.x + ground.w - 8 : prop.x + 90;
          const spawnOffset = prop.flip ? -16 : 16;
          this.shadows.push(
            new ShadowEntity({
              id: `prop-shadow-${prop.id}-${this.nextShadowSeq++}`,
              centerX: prop.x + spawnOffset,
              groundY: prop.y,
              patrolMinX,
              patrolMaxX,
              facing: playerCenter.x >= prop.x ? "right" : "left",
              spawnKind: "spawn_smoke",
              initialState: "walk",
            })
          );
        }
      }
    }

    // 2. Cooldown e spawn dinâmico pelas costas
    const sector2X = this.level.sector2StartX ?? 1380;
    if (hasCamera && player.x >= sector2X) {
      this.backSpawnCooldown = Math.max(0, this.backSpawnCooldown - dt);
      this.trySpawnBehindPlayer(player, hasCamera, platforms, worldWidth);
    }

    // 3. Atualiza sombras ativas e remove dissipadas
    for (let i = this.shadows.length - 1; i >= 0; i--) {
      const s = this.shadows[i];
      s.update(dt, playerCenter);
      if (s.state === "removed") {
        this.shadows.splice(i, 1);
      }
    }
  }

  private getBakedCell(row: number, col: number, rs: number): HTMLCanvasElement | null {
    const img = AssetManager.getRawImage(SHADOW_SHEET_SRC);
    if (!img) return null;

    const dw = Math.max(1, Math.round(CELL_W * SHADOW_SCALE * rs));
    const dh = Math.max(1, Math.round(CELL_H * SHADOW_SCALE * rs));
    const key = `${row}|${col}|${dw}x${dh}`;
    const existing = this.cellCache.get(key);
    if (existing) return existing;

    const out = document.createElement("canvas");
    out.width = dw;
    out.height = dh;
    const octx = out.getContext("2d")!;
    octx.imageSmoothingEnabled = false;
    octx.drawImage(img, col * CELL_W, row * CELL_H, CELL_W, CELL_H, 0, 0, dw, dh);
    this.cellCache.set(key, out);
    return out;
  }

  public drawProps(
    ctx: CanvasRenderingContext2D,
    left: number,
    right: number,
    rs: number
  ) {
    const w = CELL_W * SHADOW_SCALE;
    const h = CELL_H * SHADOW_SCALE;
    const baseOffsetY = CELL_BASELINE_Y * SHADOW_SCALE;

    for (const prop of this.props) {
      if (prop.x < left - 60 || prop.x > right + 60) continue;
      const row = ROW_INDEX[prop.kind];
      const cell = this.getBakedCell(row, prop.frame, rs);
      if (!cell) continue;

      ctx.save();
      ctx.translate(Math.round(prop.x * rs) / rs, Math.round((prop.y + 1) * rs) / rs);
      if (prop.flip) ctx.scale(-1, 1);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(cell, -w / 2, -baseOffsetY, w, h);
      ctx.restore();
    }
  }

  public drawShadows(
    ctx: CanvasRenderingContext2D,
    left: number,
    right: number,
    rs: number
  ) {
    const w = CELL_W * SHADOW_SCALE;
    const h = CELL_H * SHADOW_SCALE;
    const baseOffsetY = CELL_BASELINE_Y * SHADOW_SCALE;

    for (const s of this.shadows) {
      const cx = s.x + s.w / 2;
      if (cx < left - 80 || cx > right + 80) continue;
      const { row, col } = s.getRowAndFrame();
      const cell = this.getBakedCell(row, col, rs);
      if (!cell) continue;

      ctx.save();
      ctx.translate(Math.round(cx * rs) / rs, Math.round((s.y + s.h + 1) * rs) / rs);
      if (s.facing === "left") ctx.scale(-1, 1);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(cell, -w / 2, -baseOffsetY, w, h);
      ctx.restore();
    }
  }
}
