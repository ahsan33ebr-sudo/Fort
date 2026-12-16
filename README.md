# 💊 شیاف‌گیران خانه

بازی سه‌بعدی چندنفره فارسی: در یک خانه پر از آدم «هایی» بگرد، شیاف جمع کن، به کون بقیه بزن، شیاف بخور و با گوزت فرار کن! بیشترین ضربه تا پایان زمان برنده است.

- 🎭 سه کاراکتر با قدرت‌های متفاوت (تندرو ⚡، کاوه 🛡، لیلا 🧲)
- 🎥 دوربین اول‌شخص و سوم‌شخص
- 🤖 حالت تک‌نفره با ربات‌ها (سه سطح دشواری)
- 🌐 حالت آنلاین با کد اتاق ۶ حرفی + چت (سرور `ws`)
- 📱 خروجی اندروید (Capacitor) + PWA

## اجرا (توسعه وب)

```bash
npm install
npm run server        # سرور چندنفره روی :8787
npm run dev           # وب‌سرور روی :5173 (پروکسی /ws → 8787)
```

بازی را در مرورگر باز کنید: `http://localhost:5173`

## تست‌ها

```bash
npm test                          # تست‌های منطق بازی (node:test)
node tools/smoke.mjs              # تست دودی مرورگری تک‌نفره (نیازمند chrom(ium))
node tools/online-smoke.mjs       # تست چندنفره دو صفحه‌ای
node tools/check-spawns.mjs       # بررسی نقاط تولد داخل مبلمان
```

> در محیط‌های بدون کتابخانه‌های NSS احتمالاً نیاز است:
> `LD_LIBRARY_PATH=/path/to/libs node tools/smoke.mjs`

## ساخت APK اندروید

### روش ۱ — یک دستور (نیازمند Android Studio / SDK + JDK 17)

```bash
npm install
npm run build
npx cap sync android
cd android && ./gradlew assembleDebug
# خروجی: android/app/build/outputs/apk/debug/app-debug.apk
```

### روش ۲ — GitHub Actions (بدون نصب چیزی)

کافی است این مخزن را روی GitHub push کنید؛ workflow فایل `.github/workflows/build-apk.yml`
با هر push یک APK دیباگ می‌سازد و به‌عنوان Artifact آپلود می‌کند
(نام artifact: `Shiafigaran-debug-apk`).

### اتصال چندنفره از موبایل

سرور را روی یک کامپیوتر داخل شبکه خانگی اجرا کنید (`npm run server`)، سپس در لابی آنلاین موبایل آدرس
`ws://IP-کامپیوتر:8787` را وارد کنید و با کد اتاق به دوستان بپیوندید.

## ساختار پروژه

```
index.html            رابط کاربری (لابی، HUD، پاز، پایان)
src/main.js           اتصال لابی/شبکه/HUD
src/game/engine.js    موتور سه‌بعدی، مکانیک‌ها، دوربین، شبکه
src/game/world.js     ساخت خانه و برخورد
src/game/entities.js  بازیکن، شیاف، آیتم‌ها، ذرات
src/game/bots.js      هوش مصنوعی ربات‌ها
src/game/audio.js     صداهای WebAudio
src/game/net.js       کلاینت WebSocket
src/game/state.js     ثابت‌ها و کاراکترها
server/server.js      سرور اتاق‌ها و رله
android/              پروژه Capacitor اندروید
tools/                تست‌های خودکار و تولید آیکون
```

قانون بازی را در GDD.md بخوانید. موفق باشید — و مواظب گوزها باشید! 💨
