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

    // Verify cameraPickup sits aligned above its supporting platform (pedestalY = pickup.y + 47)
    const pickupPlat = level5.platforms.find(
      (p) =>
        p.y === level5.cameraPickup!.y + 47 &&
        level5.cameraPickup!.x >= p.x &&
        level5.cameraPickup!.x <= p.x + p.w
    );
    assert.ok(
      pickupPlat,
      `cameraPickup (${level5.cameraPickup.x}, ${level5.cameraPickup.y}) must align 47px above a supporting platform`
    );

    // Verify goal rests on the final platform
    const finalPlat = level5.platforms[level5.platforms.length - 1];
    assert.equal(level5.goal.y + level5.goal.h, finalPlat.y);
    assert.ok(level5.goal.x >= finalPlat.x && level5.goal.x + level5.goal.w <= finalPlat.x + finalPlat.w);

    // Verify deadly_nadder enemies are grounded on supporting platforms (h = 34)
    for (const enemy of level5.enemies) {
      if (enemy.kind === "deadly_nadder") {
        const support = level5.platforms.find(
          (p) => p.y === enemy.y + 34 && enemy.minX >= p.x && enemy.maxX <= p.x + p.w
        );
        assert.ok(
          support,
          `deadly_nadder ${enemy.id} at y=${enemy.y} [${enemy.minX}..${enemy.maxX}] must patrol cleanly on a platform`
        );
      }
    }

    for (let i = 0; i < level5.platforms.length - 1; i++) {
      const a = level5.platforms[i];
      const b = level5.platforms[i + 1];
      const horizontalGap = b.x - (a.x + a.w);
      const verticalClimb = a.y - b.y; // positive means jumping up
      assert.ok(
        horizontalGap <= 80,
        `Gap between platform ${i} and ${i + 1} too wide: ${horizontalGap}px`
      );
      assert.ok(
        verticalClimb <= 70,
        `Climb between platform ${i} and ${i + 1} too high: ${verticalClimb}px`
      );
    }
  });

  it("keeps Fase 1 intact without nordic biome or props", () => {
    const level1 = LEVELS_DATA[0];
    assert.equal(level1.id, 1);
    assert.equal(level1.platforms.length, 9);
    assert.equal(level1.collectibles.length, 5);
    assert.equal(level1.theme.biome, undefined);
    assert.equal(level1.props, undefined);
  });

  it("organizes Fase 5 (3000–3400px) into 3 narrative zones with >=40% prop-free platforms and Layer 5 bottom clearance", () => {
    const level5 = LEVELS_DATA[4];
    assert.ok(
      level5.worldWidth >= 3000 && level5.worldWidth <= 3400,
      `worldWidth ${level5.worldWidth} must be within 3000..3400`
    );
    assert.equal(level5.collectibles.length, 5);
    assert.ok(level5.props && level5.props.length >= 4);
    assert.ok(level5.enemies && level5.enemies.length >= 5);

    const allowedKinds = new Set(["brazier_shield", "weapon_rack", "catapult"]);
    const seenKinds = new Set<string>();
    const propKindsByPlatform = new Map<number, Set<string>>();

    for (let i = 0; i < level5.platforms.length; i++) {
      const p = level5.platforms[i];
      assert.equal(p.h, 18, `Platform ${i} must use thin 18px slab hitbox`);
      // Layer 5 occupies y = 384..400; hanging vines extend up to 10px below the 18px slab
      const lowestVineY = p.y + Math.min(p.h, 18) + 10;
      assert.ok(
        lowestVineY <= 383,
        `Platform ${i} bottom+vines (${lowestVineY}) must stay clear of Layer 5 (y=384)`
      );
      propKindsByPlatform.set(i, new Set());
    }

    for (const prop of level5.props) {
      assert.ok(allowedKinds.has(prop.kind), `Unexpected prop kind: ${prop.kind}`);
      seenKinds.add(prop.kind);
      const supportIdx = level5.platforms.findIndex(
        (p) => p.y === prop.y && prop.x >= p.x && prop.x <= p.x + p.w
      );
      assert.ok(
        supportIdx >= 0,
        `Prop ${prop.id} (${prop.kind}) at (${prop.x}, ${prop.y}) has no supporting platform`
      );
      propKindsByPlatform.get(supportIdx)!.add(prop.kind);
    }
    assert.deepEqual([...seenKinds].sort(), ["brazier_shield", "catapult", "weapon_rack"]);

    // No single platform repeats all 3 prop types
    for (const [idx, kinds] of propKindsByPlatform.entries()) {
      assert.ok(kinds.size < 3, `Platform ${idx} must not repeat all 3 prop types`);
    }

    // Breathing room rule: at least 40% of platforms have zero props
    const propFreeCount = [...propKindsByPlatform.values()].filter((s) => s.size === 0).length;
    assert.ok(
      propFreeCount / level5.platforms.length >= 0.4,
      `Expected >=40% prop-free platforms, got ${propFreeCount}/${level5.platforms.length}`
    );

    // Zona 1 (x < 900): stone only, 1 brazier, zero weapons/catapults/bridges
    const z1Plats = level5.platforms.filter((p) => p.x < 900);
    const z1Props = level5.props.filter((p) => p.x < 900);
    assert.ok(z1Plats.every((p) => p.style === "stone"));
    assert.equal(z1Props.length, 1);
    assert.equal(z1Props[0].kind, "brazier_shield");

    // Zona 2 (900 <= x <= 2250): concentrates bridges, weapon_racks, and catapults
    const z2Plats = level5.platforms.filter((p) => p.x >= 900 && p.x <= 2250);
    const z2Props = level5.props.filter((p) => p.x >= 900 && p.x <= 2250);
    assert.ok(z2Plats.some((p) => p.style === "bridge"), "Zona 2 must contain wooden bridges");
    assert.ok(z2Props.some((p) => p.kind === "weapon_rack"), "Zona 2 must contain weapon_rack");
    assert.ok(z2Props.some((p) => p.kind === "catapult"), "Zona 2 must contain catapult");

    // Zona 3 (x > 2250): stone only, 1-2 isolated braziers, zero military props/bridges, night_fury patrols
    const z3Plats = level5.platforms.filter((p) => p.x > 2250);
    const z3Props = level5.props.filter((p) => p.x > 2250);
    const z3Enemies = level5.enemies.filter((e) => e.x > 2250);
    assert.ok(z3Plats.every((p) => p.style === "stone"));
    assert.ok(z3Props.length >= 1 && z3Props.length <= 2);
    assert.ok(z3Props.every((p) => p.kind === "brazier_shield"));
    assert.ok(z3Enemies.some((e) => e.kind === "night_fury"));

    // All 5 hearts span all 3 zones
    assert.ok(level5.collectibles.some((c) => c.x < 900));
    assert.ok(level5.collectibles.some((c) => c.x >= 900 && c.x <= 2250));
    assert.ok(level5.collectibles.some((c) => c.x > 2250));
  });
});
