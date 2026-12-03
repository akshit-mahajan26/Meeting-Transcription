/// <reference types="vitest/config" />
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

// In development, /api is proxied to the backend so the browser stays on one origin (no CORS needed).
// In production nginx does the same (nginx.conf).
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const backend = env.DEV_BACKEND_URL || "http://localhost:8000";
  return {
    plugins: [react()],
    build: { chunkSizeWarningLimit: 700 }, // the shared vendor chunk (React, router, Radix, motion) is ~590 kB, ~190 kB gzipped
    server: { port: 8501, proxy: { "/api": { target: backend, changeOrigin: true } } },
    preview: { port: 8501 },
    test: { environment: "node", include: ["src/**/*.test.ts"] },
  };
});
