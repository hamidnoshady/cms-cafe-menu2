# منوی کافه دانه · Daneh Coffee House

منوی تعاملی فارسی/انگلیسی با طراحی کاغذی و تخته‌شاسی، **متصل به Eshobe CMS (Theme API v1) و سامانهٔ کافه Biza Miz POS**. فونت Estedad و تصاویر پیش‌فرض به‌صورت محلی در پروژه قرار دارند.

## اجرا

Node.js 22.12 یا جدیدتر:

```sh
npm ci
npm run dev       # سرور توسعه روی پورت 3000 (با پراکسی CMS)
```

```sh
npm test          # تست‌های واحد و ادغام CMS، افزودنی‌ها، چک‌اوت و رسید امضاشده
npm run build     # بررسی TypeScript و ساخت dist/
npm start         # اجرای سرور محصولی روی پورت 3000
```

## اتصال کامل به Eshobe CMS و Biza Miz POS

این پوسته تمام قراردادهای مستندات رسمی Eshobe CMS (`THEME_API.md`، `theme-cafe-menu.md`، `cafe-menu.md`، `THEME_SETTINGS_STANDARD.md` و `payment-gateways.md`) را پیاده‌سازی می‌کند:

### ۱. پیکربندی متغیرهای محیطی

فایل `.env.example` را بررسی کرده و متغیرها را در محیط سرور (یا `.env` برای توسعه) تنظیم کنید:

```dotenv
ESHOBE_CMS_URL=https://cms.example.com
ESHOBE_API_KEY=eshobe_live_...
ESHOBE_SITE_ID=<site-uuid>
ESHOBE_SITE_DOMAIN=shop.example.com
ESHOBE_REVALIDATE_SECRET=<revalidate-secret>
ESHOBE_RECEIPT_SECRET=<same-as-CMS-PAYLOAD_SECRET>
```

- `ESHOBE_API_KEY`، `ESHOBE_REVALIDATE_SECRET` و `ESHOBE_RECEIPT_SECRET` صرفاً در سمت سرور استفاده می‌شوند و هرگز به مرورگر ارسال نمی‌شوند.
- `ESHOBE_RECEIPT_SECRET` در `eshobe.theme.json` به عنوان متغیر مستأجر (`tenant`, `secret: true`) تعریف شده تا مدیر سایت آن را در «تنظیمات پوسته» ثبت کند.

### ۲. قابلیت‌های پیاده‌سازی‌شده

- **خواندن منو و POS (`GET /api/site`, `/api/products`, `/api/cafe-menu-categories`)**:
  - کش حافظهٔ ۶۰ ثانیه‌ای (هم‌راستا با تیک همگام‌سازی POS) با پشتیبانی از پاسخ stale هنگام قطعی موقت CMS و پاک‌سازی آنی از طریق `POST /api/revalidate` (امضای HMAC-SHA256 روی بدنهٔ خام).
  - مرتب‌سازی دقیق بر اساس `menuOrder` دسته ← `menuOrder` محصول ← `menuSourceId`.
  - تصمیم موجودی دقیق (`available` / `sold_out` / `unavailable`) مطابق `menuAvailability` و `trackInventory` (موجودی نامشخص fail-closed).
- **افزودنی‌ها (`modifierGroups`)**:
  - فیلتر کردن گروه‌ها و گزینه‌های غیرفعال (`active: false`) و حذف گروه‌های خالی.
  - محدود کردن سقف `999` به تعداد واقعی گزینه‌های فعال (`effectiveMax`).
  - الزام انتخاب گروه‌های ضروری (`minSelections > 0`) پیش از فعال‌سازی دکمهٔ افزودن، و محاسبهٔ پیش‌نمایش قیمت با `priceDelta` علامت‌دار (`(base + deltas) × quantity`).
- **ثبت سفارش و پرداخت (`POST /api/checkout`, `GET /api/payments/methods`)**:
  - ارسال درخواست‌های بازدیدکننده با `node:http`/`node:https` برای حفظ هدر `Host` جهت تشخیص مستأجر، بدون `ESHOBE_API_KEY` و بدون فوروارد کوکی‌ها.
  - بدون فیلد `company` در فرم؛ پاسخ `200` بدون `confirmationUrl`/`redirectUrl` خطا تلقی می‌شود.
  - پشتیبانی کامل از `checkoutRequestId` یکتا برای هر سبد (`cartFingerprint`) جهت جلوگیری از ثبت تکراری در تلاش مجدد.
  - پشتیبانی از QR میز در `/menu?tableToken=...` (و `?t=...` قدیمی)؛ توکن هرگز نمایش داده نمی‌شود و فقط در حالت `dine_in` ارسال می‌گردد.
  - پشتیبانی از پرداخت در صندوق (`counter`) و درگاه‌های آنلاین فعال (`online` شامل ZarinPal، Digipay، Snapp!Pay، Torob Pay) با به‌روزرسانی خودکار لیست درگاه‌ها بر اساس مبلغ سبد و خطای `409`.
- **رسید رسمی امضاشده (`/checkout/:orderId?r=<sig>`, `GET /api/receipt/:orderId`)**:
  - اعتبارسنجی امضای ۲۲ کاراکتری `base64url` (`eshobe-order-receipt:v1:${siteId}:${orderId}`) **پیش از** خواندن سفارش با کلید سایت.
  - هدرهای امنیتی `Cache-Control: no-store`، `Referrer-Policy: no-referrer` و `X-Robots-Tag: noindex`.
  - نمایش مستقل **هر دو محور** وضعیت آماده‌سازی کافه (`order.cafe.fulfillment` به همراه دلیل رد سفارش `fulfillmentReason` در حالت `rejected`) و وضعیت پرداخت (`order.status`)، برچسب میز (`tableLabel`) و به‌روزرسانی خودکار وضعیت.
- **تنظیمات پوسته، هویت بصری و اسلات‌های محتوا (`eshobe.theme.json`)**:
  - تایپوگرافی واکنش‌گرا (`responsiveFontSize` با واحد `px` برای دسکتاپ/تبلت/موبایل و زبان‌های `fa`/`en`).
  - هویت بصری (`branding.displayName`، `primaryLogo`/`homeLogo` با `<img src>`)، دو‌زبانه‌سازی خودکار (`fa` RTL / `en` LTR) و مصرف اسلات‌های `home`، `about` و `heroImage`.

### ۳. حالت آفلاین / دمو

اگر `ESHOBE_CMS_URL` تنظیم نشده باشد یا در دسترس نباشد، منوی پیش‌فرض کافه دانه (`src/menu.ts`) با سبد و رسید محلی نمایش داده می‌شود. پاسخ موفق CMS با فهرست خالی، منوی خالی نمایش می‌دهد.

### ۴. GitHub Actions، ساخت تصویر GHCR و ثبت آرتیفکت در CMS

فایل `.github/workflows/ci-release.yml` مطابق مستندات `theme-artifacts.md` پیاده‌سازی شده است:

- **در هر Pull Request و Push**: اعتبارسنجی `eshobe.theme.json` (`npm run validate:manifest`)، بررسی تایپ‌ها (`npm run typecheck`)، اجرای تست‌ها (`npm test`)، ساخت پروژه (`npm run build`) و تست دود کانتینر داکر روی `127.0.0.1:3000/api/health`.
- **در Push روی `main` یا تگ‌های `v*` (و اجرای دستی)**: ساخت و انتشار تصویر `linux/amd64` در GHCR با تگ کامیت، provenance و SBOM، و ثبت خودکار digest در Eshobe CMS.

برای فعال‌سازی استراتژی `registry_image` در CMS:

1. در `eshobe.theme.json` بخش `deployment` را با آدرس دقیق مخزن GHCR خود تنظیم کنید:
   ```json
   "deployment": {
     "strategy": "registry_image",
     "registryProvider": "ghcr",
     "registryImageRepository": "ghcr.io/<owner>/<repo>",
     "registryVisibility": "public"
   }
   ```
2. در تنظیمات **GitHub Actions Secrets** مخزن، این سه کلید را اضافه کنید:
   - `ESHOBE_CMS_URL`: نشانی control-plane پنل CMS (نه دامنهٔ مشتری)
   - `ESHOBE_THEME_ARTIFACT_SECRET`: برابر با متغیر محیطی هم‌نام در سرور CMS
   - `ESHOBE_THEME_PACKAGE_ID`: شناسهٔ UUID ردیف پوسته در `theme-packages`

