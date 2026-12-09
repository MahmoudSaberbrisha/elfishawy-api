"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const app_1 = require("./app");
const env_1 = require("./config/env");
const sequelize_1 = require("./db/sequelize");
const ensure_schema_1 = require("./db/ensure-schema");
require("./db/models");
async function start() {
    const app = await (0, app_1.buildApp)();
    try {
        await (0, sequelize_1.assertDatabaseConnection)();
        app.log.info("Connected to MySQL database successfully");
        app.log.info(`Uploads directory: ${env_1.env.uploadsDir}`);
        if (env_1.env.DB_SYNC) {
            await (0, ensure_schema_1.ensureSchema)();
            app.log.info("Database schema ensured (DB_SYNC=true)");
        }
    }
    catch (error) {
        const err = error;
        app.log.error({ err: { message: err?.message, sql: err?.sql, stack: err?.stack } }, `Database init failed: ${err?.message ?? "unknown error"}`);
        process.exit(1);
    }
    const shutdown = async (signal) => {
        app.log.info(`Signal ${signal} received — shutting down`);
        await app.close();
        await sequelize_1.sequelize.close();
        process.exit(0);
    };
    process.on("SIGINT", () => void shutdown("SIGINT"));
    process.on("SIGTERM", () => void shutdown("SIGTERM"));
    try {
        await app.listen({ port: env_1.env.PORT, host: env_1.env.HOST });
        app.log.info(`API ready at http://localhost:${env_1.env.PORT}${env_1.env.API_PREFIX}`);
        app.log.info(`Swagger docs at http://localhost:${env_1.env.PORT}/docs`);
    }
    catch (error) {
        app.log.error(error);
        process.exit(1);
    }
}
void start();
//# sourceMappingURL=server.js.map