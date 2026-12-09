import { sequelize } from "./sequelize";
import "./models";
import { clearDatabase, seedDatabase } from "./seed";

const command = process.argv[2] ?? "help";

async function main(): Promise<void> {
  if (command === "help") {
    console.log(`
أوامر قاعدة البيانات:
  npm run db:sync    — إنشاء/تحديث الجداول بدون حذف البيانات
  npm run db:seed    — تعبئة بيانات تجريبية كاملة (يحذف البيانات الحالية)
  npm run db:reset   — حذف الجداول وإعادة إنشائها ثم تعبئتها
  npm run db:clear   — تفريغ المتجر مع الإبقاء على الأدوار وحساب المالك فقط
`);
    await sequelize.close();
    return;
  }

  await sequelize.authenticate();

  if (command === "sync") {
    await sequelize.sync({ alter: true });
    console.log("✅ تمت مزامنة الجداول");
  } else if (command === "seed") {
    await sequelize.sync();
    await seedDatabase();
    console.log("✅ تمت تعبئة البيانات التجريبية");
  } else if (command === "reset") {
    await sequelize.sync({ force: true });
    await seedDatabase();
    console.log("✅ تم إعادة بناء قاعدة البيانات وتعبئتها");
  } else if (command === "clear") {
    await sequelize.sync();
    await clearDatabase();
    console.log("✅ تم تفريغ المتجر، ولم يتبقَّ سوى حساب المالك");
  } else {
    console.error(`أمر غير معروف: ${command}`);
    process.exitCode = 1;
  }

  await sequelize.close();
}

main().catch((error) => {
  console.error("❌ فشل تنفيذ الأمر:", error);
  process.exit(1);
});
