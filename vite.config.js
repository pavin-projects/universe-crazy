import { defineConfig } from "vite";
import { handleHttp, handleUpgrade } from "./server/index.js";

// Serves the game API and socket on the Vite dev and preview ports, so no second port is needed.
function attachGameServer(middlewares, httpServer) {
  middlewares.use((req, res, next) => {
    if (req.url.startsWith("/api/")) return handleHttp(req, res);
    next();
  });
  httpServer?.on("upgrade", (req, socket, head) => {
    if (!handleUpgrade(req, socket, head)) return;
  });
}

function gameServerPlugin() {
  return {
    name: "universe-crazy-game-server",
    configureServer(server) {
      attachGameServer(server.middlewares, server.httpServer);
    },
    configurePreviewServer(server) {
      attachGameServer(server.middlewares, server.httpServer);
    }
  };
}

export default defineConfig({
  base: "./",
  plugins: [gameServerPlugin()]
});
