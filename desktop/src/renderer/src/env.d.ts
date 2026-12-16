import type { AuthBridge } from "../../shared/bridge";

declare global {
  interface Window {
    epAuth: AuthBridge;
  }
}

export {};
