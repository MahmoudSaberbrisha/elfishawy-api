import { Sequelize } from "sequelize";
import { env } from "../config/env";

/**
 * اتصال Sequelize واحد للمشروع بالكامل.
 * utf8mb4 ضروري لدعم العربية والإيموجي.
 */
export const sequelize = new Sequelize(env.DB_NAME, env.DB_USER, env.DB_PASSWORD, {
  host: env.DB_HOST,
  port: env.DB_PORT,
  dialect: "mysql",
  logging: env.DB_LOGGING ? (message) => console.log(`[sql] ${message}`) : false,
  define: {
    underscored: true,
    timestamps: true,
    charset: "utf8mb4",
    collate: "utf8mb4_unicode_ci",
  },
  dialectOptions: {
    charset: "utf8mb4",
    decimalNumbers: true,
    timezone: "+00:00",
    /**
     * MariaDB تُرجع أعمدة JSON كنصوص موسومة extendedFormat='json'،
     * وmysql2 يحاول JSON.parse لها تلقائياً — أي قيمة تالفة (مثل '' في
     * الأعمدة المضافة حديثاً) تكسر كل استعلام. نُعيدها كنصوص وندع
     * الـ getters في الموديلات تتعامل معها بأمان (محمية بـ try/catch).
     */
    jsonStrings: true,
  },
  timezone: "+00:00",
  pool: { max: 10, min: 0, acquire: 30000, idle: 10000 },
});

export async function assertDatabaseConnection(): Promise<void> {
  await sequelize.authenticate();
}
