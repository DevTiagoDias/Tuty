import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { InputHandler } from "../engine/InputHandler";
import { Physics } from "../engine/Physics";
import { LEVELS_DATA } from "../levels/levels.data";
import {
  CameraFlashSystem,
  FLASH_COOLDOWN,
} from "../fase5/CameraFlashSystem";
import {
  BACK_SPAWN_MAX_DIST,
  BACK_SPAWN_MIN_COOLDOWN,
  BACK_SPAWN_MIN_DIST,
  PROP_EMERGE_DURATION,
  PROP_PEEK_DURATION,
  SHADOW_DISSIPATE_DURATION,
  SHADOW_STUN_DURATION,
  SPAWN_TELEGRAPH_DURATION,
  ShadowEnemySystem,
  ShadowEntity,
} from "../fase5/ShadowEnemySystem";

describe("InputHandler flash action", () => {
  it("sets flashBufferTimer on press, consumes it, and clears on resetAll", () => {
    const input = new InputHandler();
    input.setAction("flash", true);
    assert.equal(input.state.flash, true);
    assert.ok(input.state.flashBufferTimer > 0);

    input.consumeFlashBuffer();
    assert.equal(input.state.flashBufferTimer, 0);

    input.setAction("flash", true);
    input.resetAll();
    assert.equal(input.state.flash, false);
    assert.equal(input.state.flashBufferTimer, 0);
  });
});

describe("CameraFlashSystem", () => {
  const player = { x: 200, y: 260, w: 26, h: 38, facing: "right" as const };

  it("cannot fire before equip()", () => {
    const cam = new CameraFlashSystem();
    const input = new InputHandler();
    input.setAction("flash", true);

    assert.equal(cam.isReady(), false);
    assert.equal(cam.tryTrigger(input), false);
    assert.equal(cam.getFlashFrameIndex(), -1);
    assert.equal(cam.isHitboxActive(), false);
  });

  it("activates hitbox strictly during Q4 and Q5 (indices 3 and 4) and maps camera_hud frames 0..3", () => {
    const cam = new CameraFlashSystem();
    cam.equip();
    assert.equal(cam.getHudFrameIndex(), 2); // pronta (brilho máximo)

    const input = new InputHandler();
    input.setAction("flash", true);
    assert.equal(cam.tryTrigger(input), true);
    assert.equal(cam.isReady(), false);
    assert.equal(cam.getFlashFrameIndex(), 0);
    assert.equal(cam.isHitboxActive(), false);
    assert.equal(cam.getHudFrameIndex(), 3); // transição/descanso durante disparo

    // Frame 1 (erguendo)
    cam.update(0.07);
    assert.equal(cam.getFlashFrameIndex(), 1);
    assert.equal(cam.isHitboxActive(), false);

    // Frame 2 (mirando)
    cam.update(0.06);
    assert.equal(cam.getFlashFrameIndex(), 2);
    assert.equal(cam.isHitboxActive(), false);

    // Frame 3 / Q4 (disparo/starburst) -> hitbox ATIVA
    cam.update(0.07);
    assert.equal(cam.getFlashFrameIndex(), 3);
    assert.equal(cam.isHitboxActive(), true);

    // Frame 4 / Q5 (cone máximo) -> hitbox ATIVA
    cam.update(0.1);
    assert.equal(cam.getFlashFrameIndex(), 4);
    assert.equal(cam.isHitboxActive(), true);

    // Frame 5 / Q6 (recuperação) -> hitbox INATIVA
    cam.update(0.09);
    assert.equal(cam.getFlashFrameIndex(), 5);
    assert.equal(cam.isHitboxActive(), false);

    // Fim da animação (total 0.45s / 1.35s = 33% < 50%) -> quadro 0
    cam.update(0.06);
    assert.equal(cam.getFlashFrameIndex(), -1);
    assert.equal(cam.getHudFrameIndex(), 0);

    // Passa de 50% do cooldown (total 0.75s / 1.35s = 55%) -> quadro 1
    cam.update(0.3);
    assert.equal(cam.getHudFrameIndex(), 1);

    // Completa cooldown -> quadro 2 (brilho máximo)
    cam.update(FLASH_COOLDOWN);
    assert.equal(cam.isReady(), true);
    assert.equal(cam.getHudFrameIndex(), 2);
  });

  it("respects player facing direction for the directional flash cone", () => {
    const cam = new CameraFlashSystem();
    const rightOrigin = cam.getConeOrigin(player);
    assert.equal(
      CameraFlashSystem.isRectInCone(rightOrigin.x, rightOrigin.y, "right", {
        x: rightOrigin.x + 80,
        y: rightOrigin.y - 12,
        w: 28,
        h: 44,
      }),
      true
    );
    assert.equal(
      CameraFlashSystem.isRectInCone(rightOrigin.x, rightOrigin.y, "right", {
        x: rightOrigin.x - 90,
        y: rightOrigin.y - 12,
        w: 28,
        h: 44,
      }),
      false
    );

    const leftOrigin = cam.getConeOrigin({ ...player, facing: "left" });
    assert.equal(
      CameraFlashSystem.isRectInCone(leftOrigin.x, leftOrigin.y, "left", {
        x: leftOrigin.x - 100,
        y: leftOrigin.y - 12,
        w: 28,
        h: 44,
      }),
      true
    );
    assert.equal(
      CameraFlashSystem.isRectInCone(leftOrigin.x, leftOrigin.y, "left", {
        x: leftOrigin.x + 60,
        y: leftOrigin.y - 12,
        w: 28,
        h: 44,
      }),
      false
    );
  });
});

describe("ShadowEnemySystem — RNG de 70%, props e máquina de estados", () => {
  it("rolls 70% deterministically and guarantees tutorial prop even when RNG returns 0.99", () => {
    const tutOnly = ShadowEnemySystem.rollProps(
      [{ id: "tut", kind: "rock", x: 100, y: 300, guaranteed: true }],
      () => 0.99
    );
    assert.equal(tutOnly[0].hasShadow, true);
    assert.equal(tutOnly[0].state, "hidden");

    const seq = [0.69, 0.7];
    let i = 0;
    const rolled = ShadowEnemySystem.rollProps(
      [
        { id: "p-hit", kind: "crate", x: 200, y: 300 },
        { id: "p-miss", kind: "barrel", x: 300, y: 300 },
      ],
      () => seq[i++]
    );

    assert.equal(rolled[0].hasShadow, true);
    assert.equal(rolled[0].state, "hidden");
    assert.equal(rolled[1].hasShadow, false);
    assert.equal(rolled[1].state, "idle_decorative");
    assert.equal(rolled[1].frame, 0);
  });

  it("transitions prop hidden -> peeking (Q2..Q4) -> emerging (Q5..Q6) -> empty (Q1) + live shadow", () => {
    const level = structuredClone(LEVELS_DATA[4]);
    level.ambushProps = [{ id: "tut", kind: "rock", x: 955, y: 318, guaranteed: true }];
    const sys = new ShadowEnemySystem(level, () => 0.99);
    const prop = sys.props[0];

    // Sem câmera, o prop não dispara
    sys.update(0.2, { x: 880, y: 280, w: 26, h: 38, facing: "right" }, false, level.platforms, level.worldWidth);
    assert.equal(prop.state, "hidden");
    assert.equal(prop.frame, 0);

    // Com câmera e dentro do raio -> começa a espiar
    sys.update(0.05, { x: 880, y: 280, w: 26, h: 38, facing: "right" }, true, level.platforms, level.worldWidth);
    assert.equal(prop.state, "peeking");
    assert.ok(prop.frame >= 1 && prop.frame <= 3);

    // Conclui peeking -> emerging (Q5..Q6)
    sys.update(PROP_PEEK_DURATION, { x: 880, y: 280, w: 26, h: 38, facing: "right" }, true, level.platforms, level.worldWidth);
    assert.equal(prop.state, "emerging");
    assert.ok(prop.frame === 4 || prop.frame === 5);

    // Conclui emerging -> prop volta a Q1 (vazio) e sombra ativa nasce no mapa
    sys.update(PROP_EMERGE_DURATION, { x: 880, y: 280, w: 26, h: 38, facing: "right" }, true, level.platforms, level.worldWidth);
    assert.equal(prop.state, "empty");
    assert.equal(prop.frame, 0);
    assert.equal(sys.shadows.length, 1);
    assert.equal(sys.shadows[0].state, "walk");
  });

  it("handles shadow combat lifecycle: spawning -> walk -> lunge -> stunned (6f) -> dissipate (5f) -> removed", () => {
    const s = new ShadowEntity({
      id: "s1",
      centerX: 1600,
      groundY: 300,
      patrolMinX: 1410,
      patrolMaxX: 1700,
      facing: "right",
      spawnKind: "spawn_puddle",
      initialState: "spawning",
    });

    assert.equal(s.canHurtPlayer(), false);
    s.update(SPAWN_TELEGRAPH_DURATION, { x: 1650, y: 280 });
    assert.equal(s.state, "walk");
    assert.equal(s.canHurtPlayer(), true);

    // Próxima do jogador -> entra em investida (lunge)
    s.lungeCooldown = 0;
    s.update(0.05, { x: 1680, y: 280 });
    assert.equal(s.state, "lunge");
    assert.equal(s.canHurtPlayer(), true);

    // Atingida pelo flash -> stunned (Linha 10, sem causar dano)
    assert.equal(s.onFlashed(), true);
    assert.equal(s.state, "stunned");
    assert.equal(s.canHurtPlayer(), false);
    assert.equal(s.getRowAndFrame().row, 9);

    // Após atordoamento -> dissipate (Linha 11, 5 quadros válidos 0..4)
    s.update(SHADOW_STUN_DURATION, { x: 1680, y: 280 });
    assert.equal(s.state, "dissipate");
    assert.equal(s.canHurtPlayer(), false);
    const frameLate = s.getRowAndFrame();
    assert.equal(frameLate.row, 10);
    assert.ok(frameLate.col >= 0 && frameLate.col <= 4);

    s.update(SHADOW_DISSIPATE_DURATION, { x: 1680, y: 280 });
    assert.equal(s.state, "removed");
  });

  it("validates back-ambush spawn rules: blocked before camera/Sector 1, respects cooldown, safe distance, and solid ground", () => {
    const level = structuredClone(LEVELS_DATA[4]);
    level.ambushProps = [];
    const sys = new ShadowEnemySystem(level, () => 0.25);

    // Bloqueado antes da câmera
    sys.backSpawnCooldown = 0;
    assert.equal(
      sys.trySpawnBehindPlayer(
        { x: 1600, y: 262, w: 26, h: 38, facing: "right" },
        false,
        level.platforms,
        level.worldWidth
      ),
      null
    );

    // Bloqueado no Setor 1
    assert.equal(
      sys.trySpawnBehindPlayer(
        { x: 900, y: 280, w: 26, h: 38, facing: "right" },
        true,
        level.platforms,
        level.worldWidth
      ),
      null
    );

    // Vazio atrás da protagonista (beirada esquerda da plataforma isolada 1400..1710) -> rejeitado
    sys.backSpawnCooldown = 0;
    const isolatedPlat = [{ x: 1400, y: 300, w: 310, h: 120 }];
    assert.equal(
      sys.trySpawnBehindPlayer(
        { x: 1420, y: 262, w: 26, h: 38, facing: "right" },
        true,
        isolatedPlat,
        level.worldWidth
      ),
      null
    );
    assert.ok(sys.backSpawnCooldown > 0);

    // Posição com chão sólido atrás (x=1620 na plataforma P5: 1400..1710, virada para direita)
    sys.backSpawnCooldown = 0;
    const player = { x: 1620, y: 262, w: 26, h: 38, facing: "right" as const };
    const spawned = sys.trySpawnBehindPlayer(player, true, level.platforms, level.worldWidth);
    assert.ok(spawned);
    assert.equal(spawned.state, "spawning");
    assert.equal(spawned.canHurtPlayer(), false);
    assert.ok(spawned.spawnKind === "spawn_puddle" || spawned.spawnKind === "spawn_smoke");

    const playerCx = player.x + player.w / 2;
    const shadowCx = spawned.x + spawned.w / 2;
    const backDist = playerCx - shadowCx;
    assert.ok(
      backDist >= BACK_SPAWN_MIN_DIST - 1 && backDist <= BACK_SPAWN_MAX_DIST + 1,
      `Expected shadow ${BACK_SPAWN_MIN_DIST}..${BACK_SPAWN_MAX_DIST}px behind player, got ${backDist}`
    );
    assert.ok(sys.backSpawnCooldown >= BACK_SPAWN_MIN_COOLDOWN);
  });
});

describe("Physics ramp slopes and LEVELS_DATA invariants", () => {
  it("resolves upward and downward slope surfaces cleanly without blocking horizontal motion", () => {
    const upRamp = { x: 100, y: 260, w: 100, h: 40, slope: "up" as const };
    assert.equal(Physics.getSlopeSurfaceY(upRamp, 100), 300);
    assert.equal(Physics.getSlopeSurfaceY(upRamp, 150), 280);
    assert.equal(Physics.getSlopeSurfaceY(upRamp, 200), 260);

    const playerRect = { x: 137, y: 242, w: 26, h: 38 };
    assert.equal(Physics.resolveHorizontalCollisions(playerRect, 200, [upRamp]), 200);
    const vRes = Physics.resolveVerticalCollisions(playerRect, 10, [upRamp]);
    assert.equal(vRes.isGrounded, true);
    assert.equal(playerRect.y + playerRect.h, 280);
  });

  it("keeps Fases 1-4 intact and validates Fase 5 Lunar Garden (4400-4800px, 5 prop kinds, reachable)", () => {
    assert.equal(LEVELS_DATA.length, 5);
    assert.equal(LEVELS_DATA[0].id, 1);
    assert.equal(LEVELS_DATA[0].platforms.length, 9);
    assert.equal(LEVELS_DATA[0].collectibles.length, 5);
    assert.equal(LEVELS_DATA[0].theme.biome, undefined);

    const f5 = LEVELS_DATA[4];
    assert.equal(f5.id, 5);
    assert.equal(f5.theme.biome, "lunar_garden");
    assert.ok(f5.worldWidth >= 4400 && f5.worldWidth <= 4800, `worldWidth=${f5.worldWidth}`);
    assert.equal(f5.collectibles.length, 5);
    assert.ok(f5.cameraPickup);
    assert.ok(f5.ambushProps && f5.ambushProps.length >= 6);

    const propKinds = new Set(f5.ambushProps.map((p) => p.kind));
    for (const required of ["rock", "crate", "barrel", "bush", "signpost"] as const) {
      assert.ok(propKinds.has(required), `Missing ambush prop kind: ${required}`);
    }

    const tutorial = f5.ambushProps.find((p) => p.guaranteed);
    assert.ok(tutorial, "First tutorial prop must be guaranteed");
    assert.ok(tutorial.x > f5.cameraPickup.x + 250);

    // Portal final apoiado na última plataforma
    const lastPlat = f5.platforms[f5.platforms.length - 1];
    assert.equal(f5.goal.y + f5.goal.h, lastPlat.y);
    assert.ok(f5.goal.x >= lastPlat.x && f5.goal.x + f5.goal.w <= lastPlat.x + lastPlat.w);

    // Todos os vãos e subidas alcançáveis
    for (let i = 0; i < f5.platforms.length - 1; i++) {
      const a = f5.platforms[i];
      const b = f5.platforms[i + 1];
      const gap = b.x - (a.x + a.w);
      const climb = a.y - b.y;
      assert.ok(gap <= 80, `Gap too wide between P${i} and P${i + 1}: ${gap}px`);
      assert.ok(climb <= 70, `Climb too high between P${i} and P${i + 1}: ${climb}px`);
    }
  });
});
