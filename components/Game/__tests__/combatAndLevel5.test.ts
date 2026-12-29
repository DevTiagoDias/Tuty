import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { InputHandler } from "../engine/InputHandler";
import {
  CameraFlash,
  FLASH_COOLDOWN,
  FLASH_SHOOT_POSE_DURATION,
} from "../entities/CameraFlash";
import { DragonEnemy } from "../entities/DragonEnemy";
import { LEVELS_DATA } from "../levels/levels.data";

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

describe("CameraFlash", () => {
  const player = { x: 100, y: 200, w: 26, h: 38, facing: "right" as const };

  it("cannot fire before equip()", () => {
    const flash = new CameraFlash();
    const input = new InputHandler();
    const enemy = new DragonEnemy({
      id: "t1",
      kind: "terrible_terror",
      x: 160,
      y: 210,
      minX: 120,
      maxX: 300,
    });
    input.setAction("flash", true);

    assert.equal(flash.isReady(), false);
    assert.deepEqual(flash.tryFire(player, input, [enemy]), []);
    assert.equal(enemy.state, "patrol");
    assert.equal(flash.shootPoseTimer, 0);
  });

  it("hits targets in front, point-blank, and diagonally up; misses behind or too far", () => {
    const originX = player.x + player.w + 2;
    const originY = player.y + player.h * 0.36;

    // Front
    assert.equal(
      CameraFlash.isRectInCone(originX, originY, "right", { x: originX + 80, y: originY - 10, w: 30, h: 24 }),
      true
    );
    // Point-blank (slightly overlapping player edge)
    assert.equal(
      CameraFlash.isRectInCone(originX, originY, "right", { x: originX - 8, y: originY - 10, w: 20, h: 24 }),
      true
    );
    // Diagonally up near far range
    assert.equal(
      CameraFlash.isRectInCone(originX, originY, "right", { x: originX + 120, y: originY - 52, w: 30, h: 24 }),
      true
    );
    // Behind player
    assert.equal(
      CameraFlash.isRectInCone(originX, originY, "right", { x: originX - 80, y: originY - 10, w: 30, h: 24 }),
      false
    );
    // Beyond 148px range
    assert.equal(
      CameraFlash.isRectInCone(originX, originY, "right", { x: originX + 160, y: originY - 10, w: 30, h: 24 }),
      false
    );
  });

  it("respects 0.65s cooldown and updates shootPoseTimer after firing", () => {
    const flash = new CameraFlash();
    flash.equip();
    const input = new InputHandler();
    const enemy = new DragonEnemy({
      id: "n1",
      kind: "night_fury",
      x: 180,
      y: 200,
      minX: 120,
      maxX: 350,
    });

    input.setAction("flash", true);
    const firstHits = flash.tryFire(player, input, [enemy]);
    assert.equal(firstHits.length, 1);
    assert.equal(firstHits[0].outcome, "stunned");
    assert.equal(flash.isReady(), false);
    assert.equal(flash.shootPoseTimer, FLASH_SHOOT_POSE_DURATION);

    // Immediate second shot ignored
    input.setAction("flash", true);
    assert.deepEqual(flash.tryFire(player, input, [enemy]), []);

    // Partial update reduces shootPoseTimer without clearing it yet
    flash.update(0.15);
    assert.ok(flash.shootPoseTimer > 0);

    // After cooldown elapsed, shootPoseTimer reaches 0 and second shot photographs dragon
    flash.update(FLASH_COOLDOWN);
    assert.equal(flash.shootPoseTimer, 0);
    assert.equal(flash.isReady(), true);
    const secondHits = flash.tryFire(player, input, [enemy]);
    assert.equal(secondHits.length, 1);
    assert.equal(secondHits[0].outcome, "photographed");
  });
});

describe("DragonEnemy", () => {
  it("terrible_terror flees safely after 1 flash", () => {
    const terror = new DragonEnemy({
      id: "t1",
      kind: "terrible_terror",
      x: 640,
      y: 311,
      minX: 545,
      maxX: 785,
    });
    assert.equal(terror.canHurtPlayer(), true);
    assert.equal(terror.onFlashed(), "photographed");
    assert.equal(terror.state, "fleeing");
    assert.equal(terror.canHurtPlayer(), false);
  });

  it("deadly_nadder uses larger 38x34 hitbox and flees safely after 1 flash", () => {
    const nadder = new DragonEnemy({
      id: "d1",
      kind: "deadly_nadder",
      x: 640,
      y: 301,
      minX: 545,
      maxX: 785,
    });
    assert.equal(nadder.w, 38);
    assert.equal(nadder.h, 34);
    assert.equal(nadder.canHurtPlayer(), true);
    assert.equal(nadder.onFlashed(), "photographed");
    assert.equal(nadder.state, "fleeing");
    assert.equal(nadder.canHurtPlayer(), false);
  });

  it("night_fury is stunned by 1st flash, recovers after 2.6s, and flees on 2nd flash", () => {
    const fury = new DragonEnemy({
      id: "n1",
      kind: "night_fury",
      x: 1460,
      y: 210,
      minX: 1320,
      maxX: 1635,
    });
    assert.equal(fury.onFlashed(), "stunned");
    assert.equal(fury.state, "stunned");
    assert.equal(fury.canHurtPlayer(), false);

    // Still stunned before 2.6s
    fury.update(2.0, { x: 1400, y: 210 });
    assert.equal(fury.state, "stunned");

    // Recovers after 2.6s total
    fury.update(0.7, { x: 1400, y: 210 });
    assert.equal(fury.state, "patrol");
    assert.equal(fury.canHurtPlayer(), true);

    assert.equal(fury.onFlashed(), "photographed");
    assert.equal(fury.state, "fleeing");
    assert.equal(fury.canHurtPlayer(), false);
  });
});

describe("LEVELS_DATA Fase 5 invariants", () => {
  it("has 5 levels with Nordic biome, safe camera pickup before enemies, and reachable platforms", () => {
    assert.equal(LEVELS_DATA.length, 5);
    const level5 = LEVELS_DATA[4];
    assert.equal(level5.id, 5);
    assert.equal(level5.theme.biome, "nordic");
    assert.ok(level5.cameraPickup);
    assert.ok(level5.enemies && level5.enemies.length >= 2);

    const earliestEnemyX = Math.min(...level5.enemies.map((e) => e.minX));
    assert.ok(
      level5.cameraPickup.x < earliestEnemyX,
      `cameraPickup (${level5.cameraPickup.x}) must be before earliest enemy (${earliestEnemyX})`
    );

    const dragonKinds = new Set(level5.enemies.map((e) => e.kind));
    assert.ok(dragonKinds.has("deadly_nadder"), "Fase 5 must include deadly_nadder");
    assert.ok(dragonKinds.has("night_fury"), "Fase 5 must include night_fury");

    const propKinds = new Set((level5.props ?? []).map((p) => p.kind));
    assert.ok(propKinds.has("weapon_rack_axes"), "Fase 5 must include weapon_rack_axes");
    assert.ok(propKinds.has("weapon_rack_flails"), "Fase 5 must include weapon_rack_flails");
    assert.ok(propKinds.has("catapult"), "Fase 5 must include catapult");

    for (let i = 0; i < level5.platforms.length - 1; i++) {
      const a = level5.platforms[i];
      const b = level5.platforms[i + 1];
      const horizontalGap = b.x - (a.x + a.w);
      const verticalClimb = a.y - b.y; // positive means jumping up
      assert.ok(
        horizontalGap <= 140,
        `Gap between platform ${i} and ${i + 1} too wide: ${horizontalGap}px`
      );
      assert.ok(
        verticalClimb <= 85,
        `Climb between platform ${i} and ${i + 1} too high: ${verticalClimb}px`
      );
    }
  });
});
