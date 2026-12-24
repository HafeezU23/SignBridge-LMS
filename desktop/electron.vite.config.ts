/**
 * Three parts:
 * - main:     Node side: device key, tokens (safeStorage), signed API calls, windows  -> out/main
 * - preload:  two small bridges: `auth` for the native sign-in screens, `portal` for the web portal -> out/preload
 * - renderer: the NATIVE sign-in screens (React, shipped inside the app, never on the web) -> out/renderer
 */
import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "electron-vite";

export default defineConfig({
  main: {},
  preload: {
    build: {
      rollupOptions: {
        input: { auth: resolve(__dirname, "src/preload/auth.ts"), portal: resolve(__dirname, "src/preload/portal.ts") },
      },
    },
  },
  renderer: {
    root: resolve(__dirname, "src/renderer"),
    resolve: { alias: { "@": resolve(__dirname, "src/renderer/src") } },
    optimizeDeps: {
      include: ["react", "react-dom", "react-dom/client", "react/jsx-dev-runtime"],
    },
    plugins: [react(), tailwindcss()],
    build: { rollupOptions: { input: resolve(__dirname, "src/renderer/index.html") } },
  },
});
