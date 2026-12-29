/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

declare const process: {
  env: Record<string, string | undefined>;
};

export default defineConfig(({ mode }) => {
  const isTauriBuild = Boolean(process.env.TAURI_ENV_PLATFORM || process.env.TAURI_PLATFORM);
  const repositoryName = process.env.GITHUB_REPOSITORY?.split("/")[1];
  const isUserPagesRepo = repositoryName?.toLowerCase() === "picksan.github.io";
  const base = isTauriBuild
    ? "./"
    : mode === "production" && repositoryName && !isUserPagesRepo
      ? `/${repositoryName}/`
      : "/";

  return {
    base,
    clearScreen: false,
    plugins: [react()],
    server: {
      host: "127.0.0.1",
      port: 5173,
      strictPort: true,
    },
    test: {
      environment: "node",
    },
  };
});
