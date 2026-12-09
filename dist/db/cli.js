"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const sequelize_1 = require("./sequelize");
require("./models");
const seed_1 = require("./seed");
const command = process.argv[2] ?? "help";
async function main() {
    if (command === "help") {
        console.log(`
أوامر قاعدة البيانات:
  npm run db:sync    — إنشاء/تحديث الجداول بدون حذف البيانات
  npm run db:seed    — تعبئة بيانات تجريبية كاملة (يحذف البيانات الحالية)
  npm run db:reset   — حذف الجداول وإعادة إنشائها ثم تعبئتها
  npm run db:clear   — تفريغ المتجر مع الإبقاء على الأدوار وحساب المالك فقط
`);
        await sequelize_1.sequelize.close();
        return;
    }
    await sequelize_1.sequelize.authenticate();
    if (command === "sync") {
        await sequelize_1.sequelize.sync({ alter: true });
        console.log("✅ تمت مزامنة الجداول");
    }
    else if (command === "seed") {
        await sequelize_1.sequelize.sync();
        await (0, seed_1.seedDatabase)();
        console.log("✅ تمت تعبئة البيانات التجريبية");
    }
    else if (command === "reset") {
        await sequelize_1.sequelize.sync({ force: true });
        await (0, seed_1.seedDatabase)();
        console.log("✅ تم إعادة بناء قاعدة البيانات وتعبئتها");
    }
    else if (command === "clear") {
        await sequelize_1.sequelize.sync();
        await (0, seed_1.clearDatabase)();
        console.log("✅ تم تفريغ المتجر، ولم يتبقَّ سوى حساب المالك");
    }
    else {
        console.error(`أمر غير معروف: ${command}`);
        process.exitCode = 1;
    }
    await sequelize_1.sequelize.close();
}
main().catch((error) => {
    console.error("❌ فشل تنفيذ الأمر:", error);
    process.exit(1);
});
//# sourceMappingURL=cli.js.map