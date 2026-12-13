import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const host = (
  globalThis as { process?: { env?: Record<string, string | undefined> } }
).process?.env?.TAURI_DEV_HOST;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": decodeURIComponent(new URL("./src", import.meta.url).pathname),
    },
  },
  optimizeDeps: {
    entries: ["src/main.tsx"],
    include: [
      "react", "react-dom/client", "react/jsx-runtime", "react/jsx-dev-runtime",
      "@ui-sdk/react/menu", "@ui-sdk/react/toolbar", "@ui-sdk/react/dialog", "@ui-sdk/react/alert-dialog",
      "@tauri-apps/api/core", "@tauri-apps/api/event", "@tauri-apps/api/window"],
  },
  clearScreen: false,
  server: {
    warmup: { clientFiles: ["./src/main.tsx", "./src/App.tsx", "./src/components/*.tsx", "./src/components/static-ui/*.tsx"] },
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
});
