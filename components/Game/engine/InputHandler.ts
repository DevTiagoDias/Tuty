// components/Game/engine/InputHandler.ts

export type InputAction = "left" | "right" | "jump" | "flash";

export interface InputState {
  left: boolean;
  right: boolean;
  jump: boolean;
  flash: boolean;
  jumpBufferTimer: number; // Tempo restante do buffer de pulo em segundos
  flashBufferTimer: number; // Tempo restante do buffer de flash em segundos
}

export class InputHandler {
  public state: InputState = {
    left: false,
    right: false,
    jump: false,
    flash: false,
    jumpBufferTimer: 0,
    flashBufferTimer: 0,
  };

  private readonly JUMP_BUFFER_DURATION = 0.12; // 120ms de tolerância
  private readonly FLASH_BUFFER_DURATION = 0.14; // 140ms de tolerância

  // Define o estado vindo tanto do Teclado quanto do Touch
  public setAction(action: InputAction, isPressed: boolean) {
    this.state[action] = isPressed;

    if (action === "jump" && isPressed) {
      this.state.jumpBufferTimer = this.JUMP_BUFFER_DURATION;
    }
    if (action === "flash" && isPressed) {
      this.state.flashBufferTimer = this.FLASH_BUFFER_DURATION;
    }
  }

  public updateTimers(dt: number) {
    if (this.state.jumpBufferTimer > 0) {
      this.state.jumpBufferTimer = Math.max(0, this.state.jumpBufferTimer - dt);
    }
    if (this.state.flashBufferTimer > 0) {
      this.state.flashBufferTimer = Math.max(0, this.state.flashBufferTimer - dt);
    }
  }

  public consumeJumpBuffer() {
    this.state.jumpBufferTimer = 0;
  }

  public consumeFlashBuffer() {
    this.state.flashBufferTimer = 0;
  }

  private onKeyDown = (e: KeyboardEvent) => {
    if (e.repeat) return;
    switch (e.code) {
      case "KeyA":
      case "ArrowLeft":
        this.setAction("left", true);
        break;
      case "KeyD":
      case "ArrowRight":
        this.setAction("right", true);
        break;
      case "KeyW":
      case "ArrowUp":
      case "Space":
        e.preventDefault();
        this.setAction("jump", true);
        break;
      case "KeyF":
      case "KeyJ":
      case "KeyK":
      case "KeyE":
        this.setAction("flash", true);
        break;
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    switch (e.code) {
      case "KeyA":
      case "ArrowLeft":
        this.setAction("left", false);
        break;
      case "KeyD":
      case "ArrowRight":
        this.setAction("right", false);
        break;
      case "KeyW":
      case "ArrowUp":
      case "Space":
        this.setAction("jump", false);
        break;
      case "KeyF":
      case "KeyJ":
      case "KeyK":
      case "KeyE":
        this.setAction("flash", false);
        break;
    }
  };

  public resetAll() {
    this.state.left = false;
    this.state.right = false;
    this.state.jump = false;
    this.state.flash = false;
    this.state.jumpBufferTimer = 0;
    this.state.flashBufferTimer = 0;
  }

  private onWindowBlur = () => {
    // Evita que o personagem continue andando sozinho se trocar de aba ou receber notificação no celular
    this.resetAll();
  };

  private onVisibilityChange = () => {
    if (document.hidden) {
      this.resetAll();
    }
  };

  private onPageHide = () => {
    this.resetAll();
  };

  public attach() {
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onWindowBlur);
    window.addEventListener("pagehide", this.onPageHide);
    document.addEventListener("visibilitychange", this.onVisibilityChange);
  }

  public detach() {
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onWindowBlur);
    window.removeEventListener("pagehide", this.onPageHide);
    document.removeEventListener("visibilitychange", this.onVisibilityChange);
  }
}