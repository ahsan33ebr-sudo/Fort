#!/data/data/com.termux/files/usr/bin/bash
# ---------------------------------------------------------------------------
# گوشی را به «گرهٔ پردازشی» تبدیل می‌کند (روی گوشی، داخل Termux اجرا شود)
#
#   bash setup-compute-node.sh              # نصب + اجرا روی پورت ۷۰۰۰
#   bash setup-compute-node.sh --port 7100
#   bash setup-compute-node.sh --with-ubuntu   # + اوبونتو (برای gcc/rust/numpy)
#
# پیش‌نیاز: Termux از F-Droid
# ---------------------------------------------------------------------------
set -euo pipefail
cd "$(dirname "$0")"
PORT=7000
WITH_UBUNTU=0
while [ $# -gt 0 ]; do
  case "$1" in
    --port) PORT="$2"; shift 2 ;;
    --with-ubuntu) WITH_UBUNTU=1; shift ;;
    *) echo "unknown option $1"; exit 1 ;;
  esac
done

say() { printf "\n\033[1;36m==> %s\033[0m\n" "$*"; }

say "نصب پیش‌نیازها"
pkg update -y || true
pkg install -y python termux-api openssh

if [ "$WITH_UBUNTU" = "1" ]; then
  say "نصب proot-distro + اوبونتو (چند دقیقه طول می‌کشد، ~۵۰۰ مگابایت)"
  pkg install -y proot-distro
  proot-distro install ubuntu || true
  echo "برای ورود به اوبونتو:  proot-distro login ubuntu"
  echo "داخلش: apt update && apt install -y python3 build-essential"
fi

say "جلوگیری از خواب‌رفتن گوشی در حین پردازش"
termux-wake-lock || true

say "شمارهٔ هسته‌ها و بنچمارک سریع"
python -c "import os;print('cpus =', os.cpu_count())"
python serve_jobs.py --bench

W=5
if command -v nproc >/dev/null 2>&1; then
  W=$(( $(nproc) > 1 ? $(nproc) - 1 : 1 ))
fi

cat <<EOF

------------------------------------------------------------------
گرهٔ پردازشی روی پورت $PORT بالا می‌آید (workers=$W).

● اگر ADB روی گوشی فعال است، از کامپیوتر یا برد:
      adb forward tcp:$PORT tcp:$PORT
      python hosts/send_job.py --port $PORT bench
      python hosts/send_job.py --port $PORT primes --n 2000000

● اگر گوشی و برد در یک شبکهٔ Wi-Fi هستند:
      IP=\$(ip route get 1.1.1.1 2>/dev/null | awk '{print \$7; exit}')
      python hosts/send_job.py --host \$IP --port $PORT bench

● خودِ گوشی (تست سریع):
      python hosts/send_job.py --port $PORT info

برای توقف: Ctrl+C   |   برای ادامه در پس‌زمینه:  nohup python serve_jobs.py --port $PORT &
------------------------------------------------------------------
EOF

exec python serve_jobs.py --port "$PORT" --workers "$W"
