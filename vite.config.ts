import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { createApp } from "./server/app.js";

export default defineConfig({
  plugins: [
    react(),
    {
      name: "local-studio",
      apply: "serve",
      configureServer(server) {
        const api = createApp();
        server.middlewares.use((req, res, next) =>
          /^\/(api|media)\//.test(req.url || "") ? api(req, res) : next(),
        );
      },
    },
  ],
  server: {
    watch: {
      ignored: /(?:^|[\\/])(?:[^\\/]*\.tmpdir|data|\.cache)(?:[\\/]|$)|\.tmp$/,
    },
    fs: { deny: ["**/data/**", "**/.env*", "**/.git/**", "**/*.{crt,pem}"] },
  },
});
