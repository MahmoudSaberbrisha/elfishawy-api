# 🚀 Auto Database Setup Feature

> **ملاحظة:** ميزة الـ auto-seed اتشالت — السيرفر لم يعد يزرع بيانات تلقائياً. استخدم `npm run db:seed` يدوياً إذا احتجت بيانات تجريبية. الـ `DB_SYNC` لسه شغال زي ما هو.

## Overview

The backend server now includes **automatic database initialization** on startup. No need to run separate seed commands!

## What Changed?

### 1. New Environment Variables

Two new configuration options in `.env`:

```env
DB_SYNC=true          # Auto-create/update database tables on startup
DB_AUTO_SEED=true     # Auto-populate with sample data if database is empty
```

### 2. Smart Auto-Seeding

The server will automatically:

✅ Connect to MySQL database  
✅ Create all required tables (if `DB_SYNC=true`)  
✅ Check if database is empty  
✅ Seed with complete sample data (if empty and `DB_AUTO_SEED=true`)

**Safety Features:**
- ✅ Only seeds if database is completely empty (user count = 0)
- ✅ Won't overwrite existing data
- ✅ Safe to restart server multiple times

## Quick Start

### First Time Setup

1. **Start MySQL** (XAMPP/phpMyAdmin or Docker)

2. **Create the database:**
   ```sql
   CREATE DATABASE luxora CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
   ```

3. **Configure `.env`:**
   ```env
   DB_HOST=127.0.0.1
   DB_PORT=3306
   DB_NAME=luxora
   DB_USER=root
   DB_PASSWORD=
   DB_SYNC=true
   DB_AUTO_SEED=true
   ```

4. **Start the server:**
   ```bash
   npm run dev
   ```

That's it! The server will:
- Create all tables
- Populate with 360 orders, 36 products, 30 customers, etc.
- Be ready to use at `https://abo3weasha-api.drwhite-dc.com`

### Server Logs (English)

After fixing the encoding issue, logs will show in English:

```
Connected to MySQL database successfully
Database tables synced (DB_SYNC=true)
Database is empty, seeding with initial data...
Database seeded successfully with sample data
API ready at https://abo3weasha-api.drwhite-dc.com/api/v1
Swagger docs at https://abo3weasha-api.drwhite-dc.com/docs
```

## Manual Control

### Skip Auto-Seed

If you want to create tables only (no sample data):

```env
DB_SYNC=true
DB_AUTO_SEED=false    # Disable auto-seeding
```

### Force Reset (Clear Everything)

To start fresh:

```bash
npm run db:reset
```

This will:
1. Drop all tables
2. Recreate them
3. Seed with fresh sample data

## Technical Details

### Implementation

**File:** `backend/src/server.ts`

```typescript
// Auto-seed: check if database is empty and seed it
if (env.DB_AUTO_SEED) {
  const { User } = await import("./db/models");
  const userCount = await User.count();
  
  if (userCount === 0) {
    app.log.info("Database is empty, seeding with initial data...");
    const { seedDatabase } = await import("./db/seed");
    await seedDatabase();
    app.log.info("Database seeded successfully with sample data");
  } else {
    app.log.info(`Database already has ${userCount} users, skipping seed`);
  }
}
```

### Sample Data Included

When auto-seeding runs, you get:

- **8 Categories** (fashion, tech, home, sports, etc.)
- **6 Suppliers** with contact information
- **36 Products** with prices, stock, and details
- **30 Customers** with addresses and tiers
- **360 Orders** with realistic statuses
- **360 Invoices** linked to orders
- **96 Reviews** with ratings
- **7 Promotional Offers**
- **160+ Financial Transactions**
- **Stocktake Sessions** for inventory management
- **Team Members** with different roles

### Login Credentials

After seeding, you can login with:

```
Email: admin@galaryabo3weasha.store
Password: Admin@12345
Role: Owner (all permissions)
```

## Troubleshooting

### Database Not Seeding?

Check:
1. `DB_SYNC=true` and `DB_AUTO_SEED=true` in `.env`
2. Database connection is working
3. Database name is correct
4. MySQL user has CREATE/INSERT permissions

### Want to Re-seed?

Option 1: Clear the database manually in phpMyAdmin  
Option 2: Run `npm run db:reset`  
Option 3: Drop and recreate the database:

```sql
DROP DATABASE luxora;
CREATE DATABASE luxora CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

Then restart the server.

## Benefits

✅ **Zero manual setup** - just start the server  
✅ **Development friendly** - instant test data  
✅ **Production safe** - won't overwrite existing data  
✅ **Idempotent** - safe to run multiple times  
✅ **Configurable** - easy to enable/disable

---

**Enjoy the automatic setup!** 🎉
