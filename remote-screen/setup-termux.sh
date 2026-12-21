#!/data/data/com.termux/files/usr/bin/bash
# ---------------------------------------------------------------------------
# آماده‌سازی گوشی دوم (اندروید) با Termux
#
# این اسکریپت داخل Termux اجرا می‌شود و:
#   ۱) پایتون و ابزارهای لازم را نصب می‌کند
#   ۲) termux-adb را نصب می‌کند (نسخه‌ای از adb که با کابل USB و بدون روت
#      می‌تواند گوشی دیگر را ببیند)
#
# پیش‌نیازها (یک‌بار از F-Droid):
#   - Termux
#   - Termux:API
# بعد در Termux این را بزنید:
#   bash setup-termux.sh
# ---------------------------------------------------------------------------
set -euo pipefail
cd "$(dirname "$0")"

say() { printf "\n\033[1;36m==> %s\033[0m\n" "$*"; }

say "به‌روزرسانی مخازن Termux"
pkg update -y || true

say "نصب پایتون، curl و termux-api"
pkg install -y python curl termux-api termux-tools

say "نصب termux-adb (adb روی USB بدون روت)"
if command -v termux-adb >/dev/null 2>&1; then
  echo "termux-adb از قبل نصب است."
else
  curl -s https://raw.githubusercontent.com/nohajc/termux-adb/master/install.sh | bash
  pkg install -y termux-adb || true
fi

say "بررسی نصب"
command -v python >/dev/null && python -V
command -v termux-adb >/dev/null && echo "termux-adb: OK" || echo "termux-adb: نصب نشد — دستی از مخزن nohajc/termux-adb نصب کنید"

cat <<'EOF'

--------------------------------------------------------------------
حالا کابل USB-C را به گوشی خراب وصل کنید (مبدل OTG لازم است) و بزنید:

    termux-adb devices

بار اول، اندروید یک پنجره‌ی اجازه (Allow USB debugging) روی گوشی خراب
نشان می‌دهد که باید یک‌بار تأیید شود. بعد از دیدن گزینه‌ی «device»:

    python bridge.py --adb termux-adb

سپس در مرورگر گوشی دوم این آدرس را باز کنید:

    http://127.0.0.1:8080

--------------------------------------------------------------------
EOF
