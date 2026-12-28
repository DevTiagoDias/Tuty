import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { InputHandler } from "../engine/InputHandler.ts";
import {
  INITIAL_FULLSCREEN_STATE,
  computeImmersiveState,
  enterFullscreen,
  exitFullscreen,
  onOrientationChange,
} from "../ui/fullscreenState.ts";

describe("InputHandler", () => {
  it("resetAll clears all movement actions and jump buffer timer", () => {
    const input = new InputHandler();
    input.setAction("left", true);
    input.setAction("right", true);
    input.setAction("jump", true);

    assert.equal(input.state.left, true);
    assert.equal(input.state.right, true);
    assert.equal(input.state.jump, true);
    assert.ok(input.state.jumpBufferTimer > 0);

    input.resetAll();

    assert.deepEqual(input.state, {
      left: false,
      right: false,
      jump: false,
      flash: false,
      jumpBufferTimer: 0,
      flashBufferTimer: 0,
    });
  });
});

describe("fullscreenState", () => {
  it("does not auto-enter immersive mode on non-touch desktop landscape screens", () => {
    const res = computeImmersiveState({
      ...INITIAL_FULLSCREEN_STATE,
      isTouchDevice: false,
      isLandscape: true,
    });
    assert.deepEqual(res, { isImmersive: false, showRotateHint: false });
  });

  it("auto-enters immersive mode when a touch device is in landscape", () => {
    const res = computeImmersiveState({
      ...INITIAL_FULLSCREEN_STATE,
      isTouchDevice: true,
      isLandscape: true,
    });
    assert.deepEqual(res, { isImmersive: true, showRotateHint: false });
  });

  it("stays exited after dismissing in landscape without re-entering loop", () => {
    const dismissed = exitFullscreen(true);
    assert.deepEqual(dismissed, {
      manualFullscreen: false,
      autoDismissedInLandscape: true,
    });

    const stillLandscape = computeImmersiveState({
      ...dismissed,
      isTouchDevice: true,
      isLandscape: true,
    });
    assert.deepEqual(stillLandscape, { isImmersive: false, showRotateHint: false });
  });

  it("resets auto-dismiss on portrait so rotating back to landscape auto-expands again", () => {
    const dismissedInLandscape = exitFullscreen(true);
    const backToPortrait = onOrientationChange(false, dismissedInLandscape);
    assert.deepEqual(backToPortrait, {
      manualFullscreen: false,
      autoDismissedInLandscape: false,
    });

    const rotatedBackToLandscape = onOrientationChange(true, backToPortrait);
    const res = computeImmersiveState({
      ...rotatedBackToLandscape,
      isTouchDevice: true,
      isLandscape: true,
    });
    assert.deepEqual(res, { isImmersive: true, showRotateHint: false });
  });

  it("shows rotate hint only during manual fullscreen on portrait touch devices", () => {
    const manual = enterFullscreen();

    const touchPortrait = computeImmersiveState({
      ...manual,
      isTouchDevice: true,
      isLandscape: false,
    });
    assert.deepEqual(touchPortrait, { isImmersive: true, showRotateHint: true });

    const touchLandscape = computeImmersiveState({
      ...manual,
      isTouchDevice: true,
      isLandscape: true,
    });
    assert.deepEqual(touchLandscape, { isImmersive: true, showRotateHint: false });

    const desktopPortrait = computeImmersiveState({
      ...manual,
      isTouchDevice: false,
      isLandscape: false,
    });
    assert.deepEqual(desktopPortrait, { isImmersive: true, showRotateHint: false });
  });
});
