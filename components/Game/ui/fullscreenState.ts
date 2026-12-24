export interface FullscreenState {
  manualFullscreen: boolean;
  autoDismissedInLandscape: boolean;
}

export interface ImmersiveInput extends FullscreenState {
  isTouchDevice: boolean;
  isLandscape: boolean;
}

export interface ImmersiveResult {
  isImmersive: boolean;
  showRotateHint: boolean;
}

export const INITIAL_FULLSCREEN_STATE: FullscreenState = {
  manualFullscreen: false,
  autoDismissedInLandscape: false,
};

export function computeImmersiveState(input: ImmersiveInput): ImmersiveResult {
  const isImmersive =
    input.manualFullscreen ||
    (input.isTouchDevice && input.isLandscape && !input.autoDismissedInLandscape);
  const showRotateHint =
    input.manualFullscreen && input.isTouchDevice && !input.isLandscape;

  return { isImmersive, showRotateHint };
}

export function enterFullscreen(): FullscreenState {
  return {
    manualFullscreen: true,
    autoDismissedInLandscape: false,
  };
}

export function exitFullscreen(isLandscape: boolean): FullscreenState {
  return {
    manualFullscreen: false,
    autoDismissedInLandscape: isLandscape,
  };
}

export function onOrientationChange(
  isLandscape: boolean,
  prev: FullscreenState
): FullscreenState {
  if (!isLandscape && prev.autoDismissedInLandscape) {
    return {
      ...prev,
      autoDismissedInLandscape: false,
    };
  }
  return prev;
}
