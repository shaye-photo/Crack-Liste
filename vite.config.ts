import { execSync } from "node:child_process";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

function buildInfo(): { sha: string; date: string } {
  try {
    const sha = execSync("git rev-parse --short HEAD").toString().trim();
    const date = execSync("git log -1 --format=%cI").toString().trim();
    return { sha, date };
  } catch {
    return { sha: "local", date: new Date().toISOString() };
  }
}

export default defineConfig({
  plugins: [react()],
  define: {
    __BUILD_INFO__: JSON.stringify(buildInfo()),
  },
});
