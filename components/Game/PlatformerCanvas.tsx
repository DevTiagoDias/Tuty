"use client";

import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useSearchParams } from "next/navigation";
import { LEVELS_DATA } from "./levels/levels.data";
import { InputHandler } from "./engine/InputHandler";
import { Player } from "./entities/Player";
import { DragonEnemy } from "./entities/DragonEnemy";
import { CameraFlash } from "./entities/CameraFlash";
import { Renderer, GAME_VIEW } from "./engine/Renderer";
import { CombatRenderState, PolaroidParticle } from "./engine/NordicRenderer";
import { Physics } from "./engine/Physics";
import { Camera2D } from "./engine/Camera2D";
import { LevelConfig, Rect } from "./types/game.types";
import TouchControls from "./ui/TouchControls";
import {
  INITIAL_FULLSCREEN_STATE,
  FullscreenState,
  computeImmersiveState,
  enterFullscreen,
  exitFullscreen,
  onOrientationChange,
} from "./ui/fullscreenState";

// O jogo roda em 800x400 "lógicos"; o canvas tem 2x pixels para ficar nítido (use 1 se o celular for fraco)
const RENDER_SCALE = 2;

interface ViewportSnapshot {
  isTouchDevice: boolean;
  isLandscape: boolean;
}

const SERVER_SNAPSHOT: ViewportSnapshot = {
  isTouchDevice: false,
  isLandscape: false,
};

let cachedSnapshot: ViewportSnapshot = SERVER_SNAPSHOT;

function readViewportSnapshot(): ViewportSnapshot {
  if (typeof window === "undefined") return SERVER_SNAPSHOT;
  const isTouchDevice =
    window.matchMedia("(pointer: coarse)").matches || navigator.maxTouchPoints > 0;
  const isLandscape = window.innerWidth > window.innerHeight;
  if (
    cachedSnapshot.isTouchDevice !== isTouchDevice ||
    cachedSnapshot.isLandscape !== isLandscape
  ) {
    cachedSnapshot = { isTouchDevice, isLandscape };
  }
  return cachedSnapshot;
}

function subscribeViewport(onStoreChange: () => void) {
  if (typeof window === "undefined") return () => {};
  const mqCoarse = window.matchMedia("(pointer: coarse)");
  window.addEventListener("resize", onStoreChange);
  window.addEventListener("orientationchange", onStoreChange);
  mqCoarse.addEventListener("change", onStoreChange);
  return () => {
    window.removeEventListener("resize", onStoreChange);
    window.removeEventListener("orientationchange", onStoreChange);
    mqCoarse.removeEventListener("change", onStoreChange);
  };
}

function insetRect(r: Rect, pad: number): Rect {
  return {
    x: r.x + pad,
    y: r.y + pad,
    w: Math.max(1, r.w - pad * 2),
    h: Math.max(1, r.h - pad * 2),
  };
}

export default function PlatformerCanvas() {
  const searchParams = useSearchParams();
  const gameShellRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [input] = useState<InputHandler>(() => new InputHandler());
  const isPausedRef = useRef<boolean>(false);
  const nativeFullscreenActiveRef = useRef<boolean>(false);
  const nativeFullscreenEnteredAtRef = useRef<number>(0);

  const [levelIndex, setLevelIndex] = useState(() => {
    const raw = searchParams.get("fase");
    const parsed = raw ? Number.parseInt(raw, 10) : NaN;
    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= LEVELS_DATA.length) {
      return parsed - 1;
    }
    return 0;
  });
  const [isLevelComplete, setIsLevelComplete] = useState(false);
  const [isGameFinished, setIsGameFinished] = useState(false);
  const [hasCameraUI, setHasCameraUI] = useState(false);
  const [fsState, setFsState] = useState<FullscreenState>(INITIAL_FULLSCREEN_STATE);

  const { isTouchDevice, isLandscape } = useSyncExternalStore(
    subscribeViewport,
    readViewportSnapshot,
    () => SERVER_SNAPSHOT
  );

  const { isImmersive, showRotateHint } = computeImmersiveState({
    isTouchDevice,
    isLandscape,
    manualFullscreen: fsState.manualFullscreen,
    autoDismissedInLandscape: fsState.autoDismissedInLandscape,
  });

  const currentLevel = LEVELS_DATA[levelIndex];

  // Limpa inputs presos ao trocar de orientação ou entrar/sair da tela cheia
  useEffect(() => {
    input.resetAll();
  }, [input, isImmersive, isLandscape]);

  // Sincroniza orientação (reabilita auto-expansão ao voltar ao retrato) e saída nativa de tela cheia
  useEffect(() => {
    const handleOrientationSync = () => {
      const landscapeNow = window.innerWidth > window.innerHeight;
      setFsState((prev) => onOrientationChange(landscapeNow, prev));
    };

    const handleFullscreenChange = () => {
      const activeEl = document.fullscreenElement;
      const isShellActive = activeEl !== null && activeEl === gameShellRef.current;
      if (isShellActive) {
        nativeFullscreenActiveRef.current = true;
        if (nativeFullscreenEnteredAtRef.current === 0) {
          nativeFullscreenEnteredAtRef.current = performance.now();
        }
      } else if (nativeFullscreenActiveRef.current) {
        const elapsed = performance.now() - nativeFullscreenEnteredAtRef.current;
        nativeFullscreenActiveRef.current = false;
        nativeFullscreenEnteredAtRef.current = 0;
        // Se o navegador/webview cancelou a Fullscreen API imediatamente, mantém tela cheia via CSS
        if (elapsed >= 400) {
          const landscapeNow = window.innerWidth > window.innerHeight;
          setFsState(exitFullscreen(landscapeNow));
        }
      }
    };

    window.addEventListener("resize", handleOrientationSync);
    window.addEventListener("orientationchange", handleOrientationSync);
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    return () => {
      window.removeEventListener("resize", handleOrientationSync);
      window.removeEventListener("orientationchange", handleOrientationSync);
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
    };
  }, []);

  const handleEnterFullscreen = useCallback(async () => {
    nativeFullscreenActiveRef.current = false;
    nativeFullscreenEnteredAtRef.current = 0;
    setFsState(enterFullscreen());
    input.resetAll();

    const shell = gameShellRef.current;
    if (shell && typeof shell.requestFullscreen === "function") {
      try {
        await shell.requestFullscreen();
        if (document.fullscreenElement === shell) {
          nativeFullscreenActiveRef.current = true;
          nativeFullscreenEnteredAtRef.current = performance.now();
          const orientation = screen.orientation as unknown as {
            lock?: (mode: string) => Promise<void>;
          };
          orientation?.lock?.("landscape")?.catch(() => {});
        }
      } catch {
        // Fallback silencioso para tela cheia via CSS (ex.: iOS Safari ou webviews)
      }
    }
  }, [input]);

  const handleExitFullscreen = useCallback(async () => {
    const landscapeNow =
      typeof window !== "undefined" && window.innerWidth > window.innerHeight;
    nativeFullscreenActiveRef.current = false;
    nativeFullscreenEnteredAtRef.current = 0;
    setFsState(exitFullscreen(landscapeNow));
    input.resetAll();

    if (typeof document !== "undefined" && document.fullscreenElement) {
      try {
        await document.exitFullscreen();
      } catch {
        // Ignora erro caso o navegador já tenha saído da tela cheia
      }
    }
    if (typeof screen !== "undefined") {
      const orientation = screen.orientation as unknown as {
        unlock?: () => void;
      };
      try {
        orientation?.unlock?.();
      } catch {
        // Ignora navegadores sem suporte a unlock()
      }
    }
  }, [input]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    input.attach();
    isPausedRef.current = false;

    const level: LevelConfig = structuredClone(LEVELS_DATA[levelIndex]);
    const player = new Player(level.spawn);
    const camera = new Camera2D(GAME_VIEW.width, GAME_VIEW.height);

    const enemies = (level.enemies ?? []).map((e) => new DragonEnemy(e));
    const cameraFlash = new CameraFlash();
    const maxShields = enemies.length > 0 ? (level.maxShields ?? 3) : 0;
    let shields = maxShields;
    let activeSpawn = { ...level.spawn };
    let cameraToastTimer = 0;
    const polaroids: PolaroidParticle[] = [];

    const hasCombat =
      enemies.length > 0 || Boolean(level.cameraPickup);

    let lastTime = performance.now();
    let animationId: number;

    const respawnAtCheckpoint = () => {
      player.reset(activeSpawn);
      shields = maxShields;
      enemies.forEach((e) => e.resetIfActive());
      if (activeSpawn.x < 120) {
        camera.reset();
      } else {
        camera.x = Math.max(
          0,
          Math.min(
            activeSpawn.x + player.w / 2 - camera.viewportWidth * 0.35,
            Math.max(0, level.worldWidth - camera.viewportWidth)
          )
        );
      }
    };

    const gameLoop = (currentTime: number) => {
      const dt = Math.min((currentTime - lastTime) / 1000, 0.05);
      lastTime = currentTime;

      if (!isPausedRef.current) {
        player.update(dt, input, level.platforms, level.worldWidth);
        camera.follow(player, level.worldWidth, dt);

        if (player.y > GAME_VIEW.height + 90) {
          respawnAtCheckpoint();
        }

        // Coleta da câmera + checkpoint automático antes dos inimigos
        if (level.cameraPickup && !level.cameraPickup.collected) {
          const distCam = Math.hypot(
            player.x + player.w / 2 - level.cameraPickup.x,
            player.y + player.h / 2 - level.cameraPickup.y
          );
          if (distCam < level.cameraPickup.radius + 18) {
            level.cameraPickup.collected = true;
            cameraFlash.equip();
            activeSpawn = {
              x: Math.max(0, level.cameraPickup.x - player.w / 2),
              y: level.cameraPickup.y - player.h + 10,
            };
            cameraToastTimer = 3.4;
            setHasCameraUI(true);
          }
        }

        // Atualiza flash e dispara caso o jogador aperte F/J/K/E ou botão touch
        cameraFlash.update(dt);
        if (cameraToastTimer > 0) {
          cameraToastTimer = Math.max(0, cameraToastTimer - dt);
        }

        const hits = cameraFlash.tryFire(player, input, enemies);
        for (const hit of hits) {
          if (hit.outcome === "photographed") {
            polaroids.push({
              x: hit.x,
              y: hit.y,
              vy: -38,
              life: 1.15,
              maxLife: 1.15,
              kind: hit.kind,
            });
          }
        }

        for (let i = polaroids.length - 1; i >= 0; i--) {
          const p = polaroids[i];
          p.life -= dt;
          if (p.life <= 0) {
            polaroids.splice(i, 1);
            continue;
          }
          p.y += p.vy * dt;
          p.vy *= Math.max(0, 1 - 1.2 * dt);
        }

        // Atualiza dragões e verifica colisão com escudos do jogador
        const playerCenter = {
          x: player.x + player.w / 2,
          y: player.y + player.h / 2,
        };
        const playerHitbox = insetRect(player, 3);

        for (const enemy of enemies) {
          enemy.update(dt, playerCenter);
          if (
            enemy.canHurtPlayer() &&
            player.invulnTimer <= 0 &&
            Physics.checkAABB(playerHitbox, insetRect(enemy, 3))
          ) {
            shields -= 1;
            if (shields <= 0) {
              respawnAtCheckpoint();
              break;
            }
            player.applyHit(enemy.x + enemy.w / 2);
          }
        }

        for (const item of level.collectibles) {
          if (!item.collected) {
            const dist = Math.hypot(
              player.x + player.w / 2 - item.x,
              player.y + player.h / 2 - item.y
            );
            if (dist < item.radius + 16) {
              item.collected = true;
            }
          }
        }

        const allCollected = level.collectibles.every((c) => c.collected);
        if (allCollected && Physics.checkAABB(player, level.goal)) {
          isPausedRef.current = true;
          setIsLevelComplete(true);
        }

        const combatState: CombatRenderState | undefined = hasCombat
          ? {
              enemies,
              cameraFlash,
              shields,
              maxShields,
              cameraToastTimer,
              polaroids,
              hasCameraPickup: Boolean(level.cameraPickup),
            }
          : undefined;

        Renderer.draw(ctx, canvas, level, player, allCollected, camera, combatState);
      }

      animationId = requestAnimationFrame(gameLoop);
    };

    animationId = requestAnimationFrame(gameLoop);

    return () => {
      cancelAnimationFrame(animationId);
      input.detach();
    };
  }, [levelIndex, input]);

  const handleNextLevel = () => {
    setIsLevelComplete(false);
    setHasCameraUI(false);
    if (levelIndex < LEVELS_DATA.length - 1) {
      setLevelIndex((prev) => prev + 1);
    } else {
      setIsGameFinished(true);
    }
  };

  const handleRestartGame = () => {
    setIsGameFinished(false);
    setIsLevelComplete(false);
    setHasCameraUI(false);
    setLevelIndex(0);
  };

  return (
    <div className="w-full max-w-[800px] mx-auto flex flex-col items-center touch-none select-none">
      <div className="w-full flex items-center justify-between gap-2 mb-3 px-1 font-mono">
        <div className="min-w-0">
          <h2 className="text-lg md:text-xl font-bold text-white truncate">
            {currentLevel.title}
          </h2>
          <p className="text-xs md:text-sm text-neutral-400">
            {currentLevel.subtitle}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleEnterFullscreen}
            aria-label="Tela Cheia"
            className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full bg-neutral-900 hover:bg-neutral-800 active:scale-95 border border-white/15 hover:border-rose-400/50 text-white transition"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              className="w-3.5 h-3.5 text-rose-400"
              aria-hidden="true"
            >
              <path d="M8 3H5a2 2 0 0 0-2 2v3" />
              <path d="M16 3h3a2 2 0 0 1 2 2v3" />
              <path d="M8 21H5a2 2 0 0 1-2-2v-3" />
              <path d="M16 21h3a2 2 0 0 0 2-2v-3" />
            </svg>
            <span>Tela Cheia</span>
          </button>
          <span className="text-xs font-semibold px-3 py-1.5 rounded-full bg-neutral-900 border border-neutral-800 text-rose-400">
            Fase {levelIndex + 1} / {LEVELS_DATA.length}
          </span>
        </div>
      </div>

      {/* Shell do jogo: normal ou tela cheia imersiva (CSS + Fullscreen API quando disponível) */}
      <div
        ref={gameShellRef}
        data-immersive={isImmersive ? "true" : "false"}
        className={
          isImmersive
            ? "fixed inset-0 z-50 bg-black flex flex-col items-center justify-center overflow-hidden touch-none select-none"
            : "relative w-full aspect-[2/1] rounded-xl overflow-hidden border border-neutral-800 shadow-2xl bg-slate-950"
        }
        style={isImmersive ? { width: "100vw", height: "100dvh" } : undefined}
      >
        {/* Botão discreto de sair no topo-centro (livre do HUD de corações e da barra de progresso) */}
        {isImmersive && (
          <button
            type="button"
            onClick={handleExitFullscreen}
            aria-label="Sair da tela cheia"
            className="absolute left-1/2 -translate-x-1/2 z-30 inline-flex items-center gap-1.5 bg-black/35 hover:bg-black/55 active:scale-95 border border-white/20 text-white/85 text-[11px] font-mono px-3 py-1 rounded-full backdrop-blur-sm transition"
            style={{ top: "max(8px, env(safe-area-inset-top))" }}
          >
            <span>
              Fase {levelIndex + 1}/{LEVELS_DATA.length} · Sair ✕
            </span>
          </button>
        )}

        {/* Dica não-bloqueante para girar o celular caso tenha entrado em tela cheia em pé */}
        {showRotateHint && (
          <div
            className="mb-3 px-4 py-1.5 rounded-full bg-white/10 border border-white/20 text-white/90 text-xs font-mono text-center backdrop-blur-sm pointer-events-none"
            role="status"
          >
            Gire o celular para jogar com a tela deitada ↻
          </div>
        )}

        <div
          className={
            isImmersive
              ? "aspect-[2/1] w-full max-h-full max-w-[calc(100dvh*2)] relative"
              : "relative w-full h-full"
          }
        >
          <canvas
            ref={canvasRef}
            width={GAME_VIEW.width * RENDER_SCALE}
            height={GAME_VIEW.height * RENDER_SCALE}
            className="w-full h-full block touch-none"
          />

          {isLevelComplete && !isGameFinished && (
            <div className="absolute inset-0 bg-black/85 backdrop-blur-sm flex flex-col sm:flex-row items-center justify-center gap-3 sm:gap-5 p-3 sm:p-5 text-center sm:text-left z-40 overflow-y-auto">
              <img
                src={currentLevel.rewardImage}
                alt={currentLevel.title}
                className="w-20 h-20 sm:w-28 sm:h-28 md:w-32 md:h-32 shrink-0 object-cover rounded-xl border-2 border-rose-500/60 shadow-lg"
              />
              <div className="flex flex-col items-center sm:items-start max-w-sm">
                <h3 className="text-base sm:text-lg md:text-xl font-bold text-rose-400 mb-1">
                  Memória Desbloqueada! ❤️
                </h3>
                <p className="text-xs sm:text-sm text-neutral-200 mb-3">
                  {currentLevel.memoryText}
                </p>
                <button
                  type="button"
                  onClick={handleNextLevel}
                  className="px-5 py-2 bg-rose-600 hover:bg-rose-500 active:scale-95 text-white text-xs sm:text-sm font-semibold rounded-full transition"
                >
                  {levelIndex < LEVELS_DATA.length - 1
                    ? "Próxima Fase →"
                    : "Finalizar Jornada ✨"}
                </button>
              </div>
            </div>
          )}

          {isGameFinished && (
            <div className="absolute inset-0 bg-black/90 backdrop-blur-md flex flex-col items-center justify-center p-4 sm:p-6 text-center z-40 overflow-y-auto">
              <h3 className="text-lg sm:text-xl md:text-2xl font-bold text-rose-400 mb-2">
                Nossa História Continua... ❤️
              </h3>
              <p className="text-xs sm:text-sm text-neutral-300 max-w-md mb-4">
                Você completou todas as {LEVELS_DATA.length} fases da nossa aventura!
              </p>
              <button
                type="button"
                onClick={handleRestartGame}
                className="px-6 py-2 bg-neutral-800 hover:bg-neutral-700 active:scale-95 text-white text-xs sm:text-sm font-semibold rounded-full border border-white/10 transition"
              >
                Jogar Novamente
              </button>
            </div>
          )}
        </div>

        {/* Controles transparentes sobrepostos no modo tela cheia */}
        {isImmersive && isTouchDevice && (
          <TouchControls
            input={input}
            variant="overlay"
            showFlash={hasCameraUI}
          />
        )}
      </div>

      {/* Controles abaixo do canvas no modo retrato normal */}
      {!isImmersive && isTouchDevice && (
        <TouchControls
          input={input}
          variant="inline"
          showFlash={hasCameraUI}
        />
      )}
    </div>
  );
}