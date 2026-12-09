# جاليري ELFISHAWY Backend API

الواجهة الخلفية لمتجر **جاليري ELFISHAWY** — مشروع Node.js منفصل تماماً عن الواجهة (frontend) الموجودة في المجلد الأعلى.

- **Framework:** Fastify 5 (بدون Express وبدون Next.js)
- **ORM:** Sequelize 6 + `mysql2`
- **Database:** MySQL / MariaDB (utf8mb4 لدعم العربية)
- **Validation:** Zod
- **Auth:** JWT (access + refresh) مع أدوار وصلاحيات دقيقة (RBAC)
- **Docs:** Swagger UI على `/docs`

---

## 1) التشغيل السريع

```bash
cd backend
npm install
cp .env.example .env      # عدّل القيم (على Windows: copy .env.example .env)
npm run db:reset          # ينشئ الجداول + يزرع بيانات تجريبية كاملة
npm run dev               # https://abo3weasha-api.drwhite-dc.com
```

- الصحة: `GET https://abo3weasha-api.drwhite-dc.com/health`
- التوثيق التفاعلي: `https://abo3weasha-api.drwhite-dc.com/docs`
- كل المسارات تحت البادئة: `/api/v1`

بيانات الدخول التجريبية (من `.env`):

| البريد | كلمة المرور | الدور |
| --- | --- | --- |
| `admin@galaryabo3weasha.store` | `Admin@12345` | مالك المتجر (19 صلاحية) |

باقي أعضاء الفريق (نفس كلمة المرور) لتجربة الصلاحيات:
`ahmed.fathy@galaryabo3weasha.store` (مدير)، `mona.abdelrahman@galaryabo3weasha.store` (محاسب)،
`karim.mostafa@galaryabo3weasha.store` (مخزون)، `sara.ibrahim@galaryabo3weasha.store` (خدمة عملاء)،
`youssef.hassan@galaryabo3weasha.store` (دعوة لم تُفعّل)، `nada.magdy@galaryabo3weasha.store` (موقوف).

---

## 2) قاعدة البيانات

### الإعداد التلقائي (Auto Setup)

عند أول تشغيل للسيرفر مع الإعدادات التالية في `.env`:

```env
DB_SYNC=true          # إنشاء/تحديث الجداول تلقائياً
```

**ملاحظة:** لا يوجد seeding تلقائي — لزرع بيانات تجريبية استخدم `npm run db:seed`.

**السيرفر سيقوم تلقائياً بـ:**

1. ✅ الاتصال بقاعدة البيانات MySQL
2. ✅ إنشاء جميع الجداول المطلوبة (Tables)
3. ✅ ملء البيانات التجريبية الكاملة (360 طلب، 36 صنف، 30 عميل، إلخ...)

**ميزة الحماية من التكرار:**
- السيرفر يتحقق تلقائياً إذا كانت قاعدة البيانات فارغة
- إذا وجد بيانات موجودة بالفعل، **لن يمسحها** ولن يكرر الإدخال
- يمكنك تشغيل السيرفر عدة مرات بدون قلق

**للبدء من جديد (مسح كل البيانات):**

```bash
npm run db:reset    # مسح كامل + إعادة الإنشاء + ملء البيانات
```

### الخيار أ — MySQL عبر Docker

```bash
docker compose up -d
```

يفتح MySQL 8 على المنفذ `3306` بمستخدم `luxora` / كلمة `luxora_pass` وقاعدة `luxora`.

### الخيار ب — XAMPP / MariaDB محلي

1. شغّل MySQL من لوحة XAMPP (أو سطر الأوامر).
2. أنشئ القاعدة والمستخدم:

```sql
CREATE DATABASE luxora CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'luxora'@'localhost' IDENTIFIED BY 'luxora_pass';
GRANT ALL PRIVILEGES ON luxora.* TO 'luxora'@'localhost';
FLUSH PRIVILEGES;
```

3. في `.env` اضبط `DB_PORT` على منفذ MySQL عندك (مثال XAMPP هنا: `3307`).

### أوامر

| الأمر | الوظيفة |
| --- | --- |
| `npm run db:sync` | إنشاء/تحديث الجداول بدون حذف البيانات |
| `npm run db:seed` | تفريغ الجداول وزرع البيانات التجريبية |
| `npm run db:reset` | `sync({force:true})` + زرع كامل (الأمر الموصى به أول مرة) |

البيانات التجريبية: 8 تصنيفات، 6 موردين، 36 صنف، 30 عميل، **360 طلب**، 360 فاتورة،
32 مراجعة، 7 عروض، 160 حركة مالية، جلسة جرد تاريخية، وحركات مخزون افتتاحية.

> ملاحظة: عمود `roles.permissions` من نوع JSON — MariaDB ترجعه كنص، لذلك يوجد getter
> في الموديل يفكّ الترميز تلقائياً. حافظ على هذا النمط لأي عمود JSON جديد.

---

## 3) المصادقة والصلاحيات

```
POST /api/v1/auth/login   → { accessToken, refreshToken, user, permissions }
GET  /api/v1/auth/me      → بيانات المستخدم + صلاحياته
POST /api/v1/auth/refresh → accessToken جديد
POST /api/v1/auth/logout  → (stateless: احذف الرمز من العميل)
```

أرسل الرمز في كل طلب محمي:

```
Authorization: Bearer <accessToken>
```

الأدوار والصلاحيات محددة في `src/lib/permissions.ts`:

| الدور | الصلاحيات |
| --- | --- |
| `owner` (المالك) | 19 — كل شيء، ولا يمكن تعديل صلاحياته |
| `manager` (مدير المتجر) | 18 — كل شيء عدا `users:write` |
| `accountant` (محاسب) | لوحة التحكم، الطلبات (عرض)، الفواتير، المالية، العملاء (عرض) |
| `inventory` (مخزون) | لوحة التحكم، الطلبات (عرض)، المخزون، الجرد |
| `support` (خدمة عملاء) | لوحة التحكم، الطلبات (عرض)، العملاء، الآراء، الفواتير (عرض) |

الصلاحيات تُقرأ من جدول `roles` (قابلة للتعديل عبر API) مع كاش 30 ثانية يُبطَّل تلقائياً
عند تعديل الدور. كل مسار محمي بـ `authenticate` + `requirePermission("...")`.

---

## 4) نقاط النهاية

### المصادقة `/auth`

| Method | Path | الصلاحية |
| --- | --- | --- |
| POST | `/login` | عام (Rate limit: 10/دقيقة) |
| POST | `/refresh` | عام |
| GET | `/me` | مسجّل الدخول |
| POST | `/logout` | مسجّل الدخول |

### الفريق `/users`

| Method | Path | الصلاحية |
| --- | --- | --- |
| GET | `/` | `users:view` |
| GET | `/:id` | `users:view` |
| POST | `/` | `users:write` |
| PATCH | `/:id` | `users:write` |
| DELETE | `/:id` | `users:write` (المالك محمي) |
| GET | `/roles` | `users:view` (مصفوفة الأدوار + كتالوج الصلاحيات) |
| PUT | `/roles/:key/permissions` | `users:write` (دور `owner` مقفول) |

### العملاء `/customers`

| Method | Path | الصلاحية |
| --- | --- | --- |
| GET | `/` | `customers:view` (بحث + فلتر شريحة + إجماليات) |
| GET | `/:id` | `customers:view` (عدد الطلبات، الإنفاق، متوسط الطلب) |
| GET | `/:id/lifetime-value` | `customers:view` (تجميع شهري) |
| POST | `/` | `customers:write` |
| PATCH | `/:id` | `customers:write` |
| DELETE | `/:id` | `customers:write` (ممنوع إن كان لديه طلبات) |

### المخزون `/products`

| Method | Path | الصلاحية |
| --- | --- | --- |
| GET | `/` | `inventory:view` (`q`, `categoryId`, `supplierId`, `stock=all|in_stock|low|out`, `sort`) |
| GET | `/summary` | `inventory:view` (أصناف، وحدات، قيمة بأسعار التكلفة/البيع، الأصناف المنخفضة) |
| GET | `/:id` | `inventory:view` (هامش الربح + آخر 20 حركة) |
| POST | `/` | `inventory:write` |
| PATCH | `/:id` | `inventory:write` |
| POST | `/:id/stock` | `inventory:write` (ضبط الكمية + تسجيل الحركة) |
| DELETE | `/:id` | `inventory:write` (أرشفة `isActive=false`) |
| GET/POST | `/categories`, `/suppliers` | `inventory:view` / `inventory:write` |

### الطلبات `/orders`

| Method | Path | الصلاحية |
| --- | --- | --- |
| GET | `/` | `orders:view` (`group`, `status`, `paymentMethod`, `q`, `sort`, `page`, `pageSize`) |
| GET | `/stats` | `orders:view` (تجميع بنفس قواعد الواجهة) |
| GET | `/:id` | `orders:view` (الطلب + العميل + الأصناف + الفاتورة) |
| POST | `/` | `orders:write` (يحسب الإجمالي ويخصم المخزون داخل transaction) |
| PATCH | `/:id/status` | `orders:write` (يحدّث الدفع، ويعيد المخزون عند الإلغاء/الاسترداد) |
| GET | `/export/csv` | `orders:view` (CSV بترميز UTF-8 BOM) |

مجموعات الحالة (`group`) مطابقة تماماً للواجهة في `src/lib/order-status.ts`:

| المجموعة | الحالات |
| --- | --- |
| `pending` | `pending` |
| `processing` | `processing`, `packed` |
| `shipping` | `shipped`, `out_for_delivery` |
| `completed` | `delivered` |
| `cancelled` | `cancelled`, `refunded` |

### الفواتير `/invoices`

| Method | Path | الصلاحية |
| --- | --- | --- |
| GET | `/` | `invoices:view` |
| GET | `/summary` | `invoices:view` (محصّل، متأخر، معلّق، نسبة التحصيل) |
| GET | `/:id` | `invoices:view` (بيانات جاهزة للطباعة: بائع + بنود + إجماليات) |
| POST | `/` | `invoices:write` (ضريبة 14% افتراضياً، فاتورة واحدة لكل طلب) |
| PATCH | `/:id/status` | `invoices:write` (الدفع الكامل يحدّث حالة الطلب) |

### المالية `/finance`

| Method | Path | الصلاحية |
| --- | --- | --- |
| GET | `/summary?days=30` | `finance:view` (دخل/مصروف/صافي + سلسلة شهرية + توزيع المصروفات + تدفق نقدي) |
| GET | `/transactions` | `finance:view` (`type`, `q`, `from`, `to`) |
| POST | `/transactions` | `finance:write` |
| DELETE | `/transactions/:id` | `finance:write` |

### الآراء `/reviews`

| Method | Path | الصلاحية |
| --- | --- | --- |
| GET | `/` | `reviews:view` (`status`, `rating`, `q`) |
| GET | `/summary` | `reviews:view` (معلّق/منشور/مرفوض + المتوسط) |
| PATCH | `/:id/status` | `reviews:write` (نشر/رفض) |
| PATCH | `/:id/reply` | `reviews:write` (رد المتجر) |
| DELETE | `/:id` | `reviews:write` |
| GET | `/products/:productId/rating` | `reviews:view` (توزيع النجوم) |

### العروض `/offers`

| Method | Path | الصلاحية |
| --- | --- | --- |
| GET | `/` | `offers:view` |
| GET | `/summary` | `offers:view` (نشط/مجدول/موقوف/منتهي + الاستخدام والإيراد) |
| GET | `/validate?code=&subtotal=` | `offers:view` (يتحقق من الصلاحية والحد الأدنى ويحسب الخصم) |
| POST | `/` | `offers:write` |
| PATCH | `/:id` | `offers:write` |
| PATCH | `/:id/toggle` | `offers:write` (تفعيل/إيقاف) |
| DELETE | `/:id` | `offers:write` |

### الجرد `/stocktakes`

| Method | Path | الصلاحية |
| --- | --- | --- |
| GET | `/` | `stocktake:view` |
| GET | `/summary` | `stocktake:view` (الجلسة المفتوحة + الفروقات) |
| GET | `/:id` | `stocktake:view` (البنود مع الأصناف) |
| POST | `/` | `stocktake:write` (جلسة واحدة مفتوحة في نفس الوقت) |
| PATCH | `/:id/items/:itemId` | `stocktake:write` (تسجيل الكمية المعدودة) |
| POST | `/:id/complete` | `stocktake:write` (اعتماد + تحديث المخزون + حركات) |

### لوحة التحكم `/dashboard`

| Method | Path | الصلاحية |
| --- | --- | --- |
| GET | `/overview` | `dashboard:view` (KPIs + مجموعات الطلبات + سلسلة الإيراد + أفضل الأصناف + أحدث الطلبات + مخزون منخفض + توزيع التصنيفات) |

---

## 5) شكل الاستجابات

نجاح:

```json
{ "success": true, "data": { }, "meta": { "page": 1, "pageSize": 10, "total": 360, "totalPages": 36 } }
```

خطأ:

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "بيانات غير صحيحة",
    "details": [{ "field": "amount", "message": "المبلغ يجب أن يكون أكبر من صفر" }]
  }
}
```

أكواد الأخطاء: `BAD_REQUEST` (400)، `UNAUTHORIZED` (401)، `FORBIDDEN` (403)،
`NOT_FOUND` (404)، `CONFLICT` (409)، `VALIDATION_ERROR` (400/422)،
`TOO_MANY_REQUESTS` (429)، `INTERNAL_ERROR` (500).

---

## 6) أمثلة cURL

```bash
# تسجيل الدخول
curl -X POST https://abo3weasha-api.drwhite-dc.com/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@galaryabo3weasha.store","password":"Admin@12345"}'

# الطلبات قيد التجهيز
curl "https://abo3weasha-api.drwhite-dc.com/api/v1/orders?group=processing&pageSize=20" \
  -H "Authorization: Bearer $TOKEN"

# تحديث حالة طلب
curl -X PATCH https://abo3weasha-api.drwhite-dc.com/api/v1/orders/12/status \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"status":"shipped"}'

# ضبط مخزون صنف
curl -X POST https://abo3weasha-api.drwhite-dc.com/api/v1/products/2/stock \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"quantity":25,"reason":"restock","note":"توريد"}'

# التحقق من كود خصم
curl "https://abo3weasha-api.drwhite-dc.com/api/v1/offers/validate?code=LUX25&subtotal=5000" \
  -H "Authorization: Bearer $TOKEN"
```

---

## 7) ربط الواجهة الأمامية

الواجهة الحالية (React/Vite على `http://localhost:5173`) تعمل ببيانات تجريبية محلية.
للربط بالـ API:

1. أضف أصل الواجهة في `.env` → `CORS_ORIGINS=http://localhost:5173` (مضبوط بالفعل).
2. خزّن `accessToken` بعد تسجيل الدخول وأرسله في ترويسة `Authorization`.
3. عند استجابة `401` نفّذ `POST /auth/refresh` بالـ `refreshToken` ثم أعد المحاولة،
   وإن فشل التحديث وجّه المستخدم لصفحة الدخول.

```ts
const API = "https://abo3weasha-api.drwhite-dc.com/api/v1";

async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = localStorage.getItem("luxora:accessToken");
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init.headers,
    },
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json?.error?.message ?? "تعذّر تنفيذ الطلب");
  return json.data as T;
}
```

> نصيحة: لا ترسل `Content-Type: application/json` في طلبات `DELETE` بدون جسم
> (الخادم يتسامح معها الآن، لكن الأفضل عدم إرسالها).

---

## 8) هيكل المشروع

```
backend/
├─ src/
│  ├─ app.ts                 # تهيئة Fastify + CORS/Helmet/JWT/RateLimit/Swagger + معالج الأخطاء
│  ├─ server.ts              # التشغيل + التحقق من الاتصال + إغلاق آمن
│  ├─ config/env.ts          # تحقق من متغيرات البيئة بـ Zod
│  ├─ plugins/auth.ts        # jwtVerify + requirePermission + كاش الصلاحيات
│  ├─ lib/                   # order-status, permissions, http helpers, errors
│  ├─ db/
│  │  ├─ sequelize.ts        # اتصال Sequelize (utf8mb4)
│  │  ├─ models/             # 15 موديل + العلاقات
│  │  ├─ seed.ts             # بيانات تجريبية ثابتة
│  │  └─ cli.ts              # db:sync / db:seed / db:reset
│  ├─ modules/               # auth, users, customers, products, orders,
│  │                         # invoices, finance, reviews, offers, stocktake, dashboard
│  └─ routes/index.ts        # تسجيل الوحدات تحت /api/v1
├─ docker-compose.yml        # MySQL 8
├─ .env.example
└─ tsconfig.json
```

---

## 9) الإنتاج

```bash
npm run build      # يترجم TypeScript إلى dist/
NODE_ENV=production node dist/server.js
```

- غيّر `JWT_SECRET` و`REFRESH_TOKEN_SECRET` إلى قيم عشوائية طويلة.
- استخدم مستخدماً بقاعدة بيانات بأقل صلاحيات ممكنة.
- شغّل خلف reverse proxy (Nginx) مع HTTPS، واضبط `trustProxy` (مضبوط مسبقاً).
