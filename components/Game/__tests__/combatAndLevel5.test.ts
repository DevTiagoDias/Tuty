import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { InputHandler } from "../engine/InputHandler";
import { CameraFlash, FLASH_COOLDOWN } from "../entities/CameraFlash";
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
  });

  it("hits targets in front, point-blank, and diagonally up; misses behind or too far", () => {
    const originX = player.x + player.w + 2;
    const originY = player.y + player.h * 0.42;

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

  it("respects 0.65s cooldown after firing", () => {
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

    // Immediate second shot ignored
    input.setAction("flash", true);
    assert.deepEqual(flash.tryFire(player, input, [enemy]), []);

    // After cooldown elapsed, second shot photographs the dragon
    flash.update(FLASH_COOLDOWN + 0.01);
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

  it("keeps Fase 1 intact without nordic biome or props", () => {
    const level1 = LEVELS_DATA[0];
    assert.equal(level1.id, 1);
    assert.equal(level1.platforms.length, 9);
    assert.equal(level1.collectibles.length, 5);
    assert.equal(level1.theme.biome, undefined);
    assert.equal(level1.props, undefined);
  });

  it("preserves Fase 5 hitboxes, puts bridges only on 18px slabs, and grounds all 3 Viking prop types", () => {
    const level5 = LEVELS_DATA[4];
    const expectedHitboxes = [
      { x: 0, y: 355, w: 260, h: 45 },
      { x: 310, y: 295, w: 160, h: 105 },
      { x: 530, y: 335, w: 270, h: 65 },
      { x: 860, y: 270, w: 170, h: 18 },
      { x: 1090, y: 215, w: 220, h: 18 },
      { x: 1370, y: 295, w: 250, h: 105 },
      { x: 1680, y: 235, w: 190, h: 18 },
      { x: 1930, y: 175, w: 180, h: 18 },
      { x: 2170, y: 265, w: 240, h: 18 },
      { x: 2460, y: 200, w: 130, h: 18 },
      { x: 2630, y: 155, w: 170, h: 245 },
    ];
    assert.equal(level5.platforms.length, expectedHitboxes.length);
    for (let i = 0; i < expectedHitboxes.length; i++) {
      const p = level5.platforms[i];
      assert.deepEqual(
        { x: p.x, y: p.y, w: p.w, h: p.h },
        expectedHitboxes[i],
        `Platform ${i} hitbox changed`
      );
      if (p.style === "bridge") {
        assert.equal(p.h, 18, `Bridge platform ${i} must be 18px thin slab`);
      }
    }

    assert.ok(level5.props && level5.props.length >= 3);
    const allowedKinds = new Set(["brazier_shield", "weapon_rack", "catapult"]);
    const seenKinds = new Set<string>();
    for (const prop of level5.props) {
      assert.ok(allowedKinds.has(prop.kind), `Unexpected prop kind: ${prop.kind}`);
      seenKinds.add(prop.kind);
      const support = level5.platforms.find(
        (p) => p.y === prop.y && prop.x >= p.x && prop.x <= p.x + p.w
      );
      assert.ok(
        support,
        `Prop ${prop.id} (${prop.kind}) at (${prop.x}, ${prop.y}) has no supporting platform`
      );
    }
    assert.deepEqual([...seenKinds].sort(), ["brazier_shield", "catapult", "weapon_rack"]);
  });
});
