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

export type LevelBiome = "roses" | "lunar_garden";

export interface CameraPickupConfig {
  x: number;
  y: number;
  radius: number;
  collected: boolean;
}

export type LunarPlatformTileKind =
  | "nine_slice"
  | "block_a"
  | "block_b"
  | "block_c"
  | "ledge_short"
  | "ledge_med"
  | "ledge_long"
  | "ledge_flower"
  | "ledge_grass"
  | "island_sm"
  | "island_md"
  | "island_lg"
  | "overhang"
  | "ramp_up"
  | "ramp_down"
  | "bridge";

export type PlatformSlope = "up" | "down";

export interface PlatformConfig extends Rect {
  tileKind?: LunarPlatformTileKind;
  slope?: PlatformSlope;
}

export type ShadowPropKind = "rock" | "crate" | "barrel" | "bush" | "signpost";

export interface AmbushPropConfig {
  id: string;
  kind: ShadowPropKind;
  /** Centro X do prop apoiado sobre a plataforma. */
  x: number;
  /** Topo Y da plataforma suporte (igual a plat.y). */
  y: number;
  /** true = 100% garantido (ex.: primeiro prop tutorial logo após a câmera). */
  guaranteed?: boolean;
  flip?: boolean;
}

export type LunarDecorKind =
  | "waterfall_wide"
  | "waterfall_narrow"
  | "mushrooms"
  | "bush_small"
  | "stalagmites"
  | "roots"
  | "stepping_stones";

export interface LunarDecorConfig {
  id: string;
  kind: LunarDecorKind;
  /** Centro X da decoração. */
  x: number;
  /** Base Y (apoio inferior) da decoração. */
  y: number;
  /** Altura opcional para cachoeiras verticais repetíveis. */
  h?: number;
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
  ambushProps?: AmbushPropConfig[];
  lunarDecors?: LunarDecorConfig[];
  sector2StartX?: number;
  maxShields?: number;
  rewardImage: string;
  memoryText: string;
}
