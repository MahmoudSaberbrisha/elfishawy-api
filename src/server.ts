import { buildApp } from "./app";
import { env } from "./config/env";
import { assertDatabaseConnection, sequelize } from "./db/sequelize";
import { ensureSchema } from "./db/ensure-schema";
import "./db/models";

async function start(): Promise<void> {
  const app = await buildApp();

  try {
    await assertDatabaseConnection();
    app.log.info("Connected to MySQL database successfully");
    
    app.log.info(`Uploads directory: ${env.uploadsDir}`);

    if (env.DB_SYNC) {
      await ensureSchema();
      app.log.info("Database schema ensured (DB_SYNC=true)");
    }

  } catch (error) {
    const err = error as Error & { sql?: string };
    app.log.error(
      { err: { message: err?.message, sql: err?.sql, stack: err?.stack } },
      `Database init failed: ${err?.message ?? "unknown error"}`,
    );
    process.exit(1);
  }

  const shutdown = async (signal: string) => {
    app.log.info(`Signal ${signal} received — shutting down`);
    await app.close();
    await sequelize.close();
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));

  try {
    await app.listen({ port: env.PORT, host: env.HOST });
    app.log.info(`API ready at http://localhost:${env.PORT}${env.API_PREFIX}`);
    app.log.info(`Swagger docs at http://localhost:${env.PORT}/docs`);
  } catch (error) {
    app.log.error(error);
    process.exit(1);
  }
}

void start();
