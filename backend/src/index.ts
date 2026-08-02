import express from "express";
import http from "http";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import { config } from "./config";
import { syncEnvAllowlist, assertDbReady } from "./db";
import { authRouter } from "./routes/auth";
import { usersRouter } from "./routes/users";
import { gamesRouter } from "./routes/games";
import { adminRouter } from "./routes/admin";
import { createSocketServer } from "./sockets";
import { BACKEND_VERSION } from "./version";

async function main() {
  const app = express();

  app.use(
    helmet({
      contentSecurityPolicy: false, // frontend sets its own CSP via its static host
    })
  );
  app.use(
    cors({
      origin: config.publicUrl,
      credentials: true,
    })
  );
  app.use(express.json({ limit: "2mb" }));
  app.use(cookieParser());

  app.get("/api/health", (_req, res) => res.json({ ok: true, version: BACKEND_VERSION }));

  app.use("/api/auth", authRouter);
  app.use("/api/users", usersRouter);
  app.use("/api/games", gamesRouter);
  app.use("/api/admin", adminRouter);

  // Fallback error handler
  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      _next: express.NextFunction
    ) => {
      console.error(err);
      res.status(500).json({ error: "Internal server error" });
    }
  );

  const httpServer = http.createServer(app);
  createSocketServer(httpServer);

  try {
    await assertDbReady();
    await syncEnvAllowlist();
  } catch (err) {
    console.error(
      "Database not ready yet (schema may still be initializing). Retrying is handled by the DB healthcheck / container restart policy.",
      err
    );
  }

  httpServer.listen(config.port, () => {
    console.log(`Sudoku Arena backend listening on port ${config.port}`);
  });
}

main().catch((err) => {
  console.error("Fatal startup error", err);
  process.exit(1);
});
