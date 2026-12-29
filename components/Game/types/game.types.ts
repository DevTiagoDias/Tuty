export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Vector2D {
  x: number;
  y: number;
}

export interface Collectible {
  id: string;
  x: number;
  y: number;
  radius: number;
  collected: boolean;
}

export type LevelBiome = "roses" | "nordic";
export type DragonKind = "terrible_terror" | "deadly_nadder" | "night_fury";

export interface CameraPickupConfig {
  x: number;
  y: number;
  radius: number;
  collected: boolean;
}

export interface EnemySpawnConfig {
  id: string;
  kind: DragonKind;
  x: number;
  y: number;
  minX: number;
  maxX: number;
}

export type PlatformStyle = "stone" | "bridge";

export interface PlatformConfig extends Rect {
  style?: PlatformStyle;
}

export type NordicPropKind = "brazier_shield" | "weapon_rack" | "catapult";

export interface LevelPropConfig {
  id: string;
  kind: NordicPropKind;
  /** Centro X do prop apoiado sobre a plataforma. */
  x: number;
  /** Topo Y da plataforma suporte (igual a plat.y). */
  y: number;
  flip?: boolean;
}

export interface LevelConfig {
  id: number;
  title: string;
  subtitle: string;
  worldWidth: number;
  theme: {
    background: string;
    platform: string;
    accent: string;
    biome?: LevelBiome;
  };
  spawn: Vector2D;
  goal: Rect;
  platforms: PlatformConfig[];
  collectibles: Collectible[];
  cameraPickup?: CameraPickupConfig;
  enemies?: EnemySpawnConfig[];
  props?: LevelPropConfig[];
  maxShields?: number;
  rewardImage: string;
  memoryText: string;
}
