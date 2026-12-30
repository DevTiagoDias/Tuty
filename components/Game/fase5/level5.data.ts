// components/Game/fase5/level5.data.ts

import type { LevelConfig } from "../types/game.types";

/**
 * Fase 5 — Jardim Noturno Bioluminescente (~4640 px)
 * Dividida em 3 setores progressivos:
 *   Setor 1 (0..1360): Entrada do Jardim — plataformas limpas, coleta da câmera e 1º prop tutorial (100%).
 *   Setor 2 (1380..3240): Trilha das Sombras — 9-slice, rampas, ilhas, ponte pênsil, 5 tipos de props e spawn pelas costas.
 *   Setor 3 (3260..4640): Santuário Lunar — pressão de sombras, cachoeiras e portal final de caverna em arco.
 */
export const LEVEL_5_LUNAR_GARDEN: LevelConfig = {
  id: 5,
  title: "Fase 5: Jardim Noturno Bioluminescente",
  subtitle: "Um passeio sob a lua cheia entre tulipas, luz e sombras",
  worldWidth: 4640,
  sector2StartX: 1380,
  theme: {
    background: "#161535",
    platform: "#a855f7",
    accent: "#fde047",
    biome: "lunar_garden",
  },
  spawn: { x: 48, y: 278 },
  maxShields: 3,
  cameraPickup: { x: 430, y: 282, radius: 18, collected: false },
  goal: { x: 4460, y: 230, w: 36, h: 50 },
  platforms: [
    // -------- Setor 1: Entrada do Jardim (0..1340) --------
    { x: 0, y: 332, w: 280, h: 90, tileKind: "nine_slice" },
    { x: 345, y: 312, w: 210, h: 36, tileKind: "ledge_long" },
    { x: 620, y: 278, w: 120, h: 54, tileKind: "island_md" },
    { x: 805, y: 318, w: 285, h: 110, tileKind: "nine_slice" },
    { x: 1155, y: 266, w: 185, h: 46, tileKind: "ledge_flower" },

    // -------- Setor 2: Trilha das Sombras (1380..3240) --------
    { x: 1400, y: 300, w: 310, h: 120, tileKind: "nine_slice" },
    // Rampa subindo da cota 300 até 260
    { x: 1710, y: 260, w: 110, h: 40, tileKind: "ramp_up", slope: "up" },
    { x: 1820, y: 260, w: 185, h: 160, tileKind: "nine_slice" },
    // Ponte pênsil completa
    { x: 2060, y: 260, w: 340, h: 28, tileKind: "bridge" },
    // Rampa descendo da cota 260 até 300
    { x: 2450, y: 260, w: 110, h: 40, tileKind: "ramp_down", slope: "down" },
    { x: 2560, y: 300, w: 330, h: 120, tileKind: "nine_slice" },
    { x: 2955, y: 248, w: 195, h: 68, tileKind: "island_lg" },

    // -------- Setor 3: Santuário Lunar (3210..4640) --------
    { x: 3215, y: 292, w: 140, h: 40, tileKind: "ledge_grass" },
    { x: 3415, y: 238, w: 115, h: 48, tileKind: "island_sm" },
    { x: 3590, y: 286, w: 280, h: 130, tileKind: "nine_slice" },
    { x: 3930, y: 234, w: 195, h: 68, tileKind: "island_lg" },
    { x: 4185, y: 280, w: 455, h: 140, tileKind: "nine_slice" },
  ],
  ambushProps: [
    // Setor 1: 1º prop tutorial logo após a câmera — 100% garantido
    { id: "ap-s1-rock-tut", kind: "rock", x: 955, y: 318, guaranteed: true },
    // Setor 2: todos os 5 tipos de props (70% de chance independente)
    { id: "ap-s2-crate", kind: "crate", x: 1560, y: 300 },
    { id: "ap-s2-barrel", kind: "barrel", x: 1915, y: 260, flip: true },
    { id: "ap-s2-bush", kind: "bush", x: 2685, y: 300 },
    { id: "ap-s2-signpost", kind: "signpost", x: 2815, y: 300, flip: true },
    { id: "ap-s2-rock", kind: "rock", x: 3055, y: 248 },
    // Setor 3: emboscadas no santuário antes do portal
    { id: "ap-s3-barrel", kind: "barrel", x: 3735, y: 286 },
    { id: "ap-s3-bush", kind: "bush", x: 4035, y: 234, flip: true },
    { id: "ap-s3-crate", kind: "crate", x: 4320, y: 280 },
  ],
  lunarDecors: [
    { id: "dec-s1-mush", kind: "mushrooms", x: 130, y: 332 },
    { id: "dec-s1-bush", kind: "bush_small", x: 845, y: 318 },
    { id: "dec-s2-wf1", kind: "waterfall_narrow", x: 2230, y: 400, h: 138 },
    { id: "dec-s2-stala", kind: "stalagmites", x: 1850, y: 260 },
    { id: "dec-s2-mush", kind: "mushrooms", x: 2610, y: 300 },
    { id: "dec-s3-wf-mid", kind: "waterfall_narrow", x: 3560, y: 400, h: 138 },
    { id: "dec-s3-wf-main", kind: "waterfall_wide", x: 4155, y: 400, h: 122 },
    { id: "dec-s3-roots", kind: "roots", x: 3630, y: 286 },
    { id: "dec-s3-stala", kind: "stalagmites", x: 4235, y: 280 },
  ],
  collectibles: [
    { id: "5-1", x: 680, y: 242, radius: 14, collected: false },
    { id: "5-2", x: 1245, y: 230, radius: 14, collected: false },
    { id: "5-3", x: 2230, y: 218, radius: 14, collected: false },
    { id: "5-4", x: 2990, y: 212, radius: 14, collected: false },
    { id: "5-5", x: 3820, y: 248, radius: 14, collected: false },
  ],
  rewardImage: "/images/foto3.jpg",
  memoryText:
    "Entre a luz da lua e cada pequeno susto no caminho, eu sempre escolho estar ao teu lado. Te amo mais do que todas as estrelas deste jardim ❤️",
};
