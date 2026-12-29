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

export type LevelPropKind =
  | "weapon_rack_axes"
  | "weapon_rack_flails"
  | "catapult"
  | "brazier"
  | "lantern_post"
  | "rune_pedestal";

export interface LevelPropConfig {
  kind: LevelPropKind;
  x: number;
  /** Top Y of the platform the prop rests on. */
  y: number;
  flip?: boolean;
  scale?: number;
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
  platforms: Rect[];
  collectibles: Collectible[];
  cameraPickup?: CameraPickupConfig;
  enemies?: EnemySpawnConfig[];
  props?: LevelPropConfig[];
  maxShields?: number;
  rewardImage: string;
  memoryText: string;
}
