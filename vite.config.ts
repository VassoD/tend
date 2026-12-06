import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const SERVER_PORT = 4747;

export default defineConfig({
  root: "src/client",
  plugins: [react()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  build: { outDir: "../../dist/client", emptyOutDir: true },
  server: { proxy: { "/api": `http://127.0.0.1:${SERVER_PORT}` } },
});
