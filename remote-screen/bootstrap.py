#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
bootstrap.py — پیکربندی یک‌بارهٔ گوشی برای استفادهٔ همیشگیِ «بدون صفحه».

این اسکریپت را **یک بار** اجرا می‌کنید، در همان دقایقی که گوشی به یک نمایشگر
(موقت یا تعمیرشده) وصل است و «اشکال‌زدایی USB» روشن شده. بعد از آن گوشی
می‌تواند تا آخر عمر بدون ال‌سی‌دی و بدون تاچ، فقط با کابل کنترل شود.

    python3 bootstrap.py                    # با adb معمولی
    python3 bootstrap.py --adb termux-adb   # روی گوشی دوم
    python3 bootstrap.py --adbkeyboard ADBKeyboard.apk   # تایپ فارسی

کارهایی که می‌کند:
  • صفحه را تا وقتی کابل وصل است روشن نگه می‌دارد
  • قفل صفحه را غیرفعال می‌کند (بدون پاک‌کردن رمز)
  • چرخش خودکار و انیمیشن‌ها را خاموش می‌کند (سرعت بیشتر)
  • صفحه را بیدار می‌کند و کیبورد یونیکد (اختیاری) را نصب/فعال می‌کند
  • مشخصات گوشی را در device-info.txt ذخیره می‌کند
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from bridge import KEYCODES, Adb, AdbError  # noqa: E402

OK = "\033[32m✔\033[0m"
NO = "\033[33m✗\033[0m"
INFO = "\033[36m•\033[0m"


def step(adb: Adb, title: str, cmd: str, required: bool = False) -> bool:
    try:
        out = adb.shell(cmd, timeout=25).strip()
        print(f"  {OK} {title}" + (f"  → {out.splitlines()[0][:60]}" if out else ""))
        return True
    except AdbError as exc:
        print(f"  {NO} {title}  ({exc})")
        if required:
            raise
        return False


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="One-time headless setup for a screenless Android phone")
    ap.add_argument("--adb", default=None, help="adb binary (e.g. termux-adb)")
    ap.add_argument("--serial", default=None)
    ap.add_argument("--adbkeyboard", default=None, help="path to ADBKeyboard.apk for Unicode (Persian) typing")
    ap.add_argument("--no-lock-disable", action="store_true", help="keep the lockscreen as it is")
    args = ap.parse_args(argv)

    adb = Adb(args.adb, args.serial)
    print(f"{INFO} adb = {adb.binary}")

    try:
        dev = adb.pick()
    except AdbError as exc:
        print(f"{NO} {exc}")
        return 2

    if not dev:
        print(f"{NO} هیچ گوشی‌ای پیدا نشد. کابل و «اشکال‌زدایی USB» را بررسی کنید.")
        return 2
    if dev["state"] != "device":
        state = dev["state"]
        print(f"{NO} وضعیت گوشی «{state}» است، نه «device».")
        if state == "unauthorized":
            print("   روی گوشی، پنجرهٔ «Allow USB debugging?» باید یک‌بار تأیید شود")
            print("   (با موس/کیبورد USB، یا با نمایشگر موقت).")
        return 3

    adb.serial = dev["serial"]
    print(f"{INFO} گوشی: {dev['serial']}")

    info = {}
    for key, cmd in (
        ("model", "getprop ro.product.model"),
        ("android", "getprop ro.build.version.release"),
        ("abi", "getprop ro.product.cpu.abi"),
        ("size", "wm size"),
        ("serial", "getprop ro.serialno"),
    ):
        try:
            info[key] = adb.shell(cmd, timeout=15).strip()
        except AdbError:
            info[key] = "?"
    print(f"{INFO} {info.get('model')} · Android {info.get('android')} · {info.get('size')}")
    with open("device-info.txt", "w", encoding="utf-8") as fh:
        fh.write(json.dumps(info, ensure_ascii=False, indent=2))

    print(f"\n{INFO} پیکربندی برای استفادهٔ بدون صفحه:")
    # 1 = AC, 2 = USB, 4 = wireless  -> 7 = any charger
    step(adb, "روشن نگه‌داشتن صفحه تا وقتی شارژ/کابل وصل است", "settings put global stay_on_while_plugged_in 7")
    step(adb, "زمان خاموش‌شدن صفحه = بی‌نهایت", "settings put system screen_off_timeout 2147483647")
    if args.no_lock_disable:
        print(f"  {INFO} غیرفعال‌کردن قفل صفحه: رد شد (--no-lock-disable)")
    else:
        step(adb, "غیرفعال‌کردن قفل صفحه (رمز پاک نمی‌شود)", "locksettings set-disabled true")
    step(adb, "قفل چرخش صفحه", "settings put system accelerometer_rotation 0")
    step(adb, "چرخش روی حالت عمودی", "settings put system user_rotation 0")
    step(adb, "خاموش‌کردن انیمیشن‌ها (سریع‌تر)", "settings put global window_animation_scale 0")
    step(adb, "خاموش‌کردن انیمیشن انتقال", "settings put global transition_animation_scale 0")
    step(adb, "خاموش‌کردن انیمیشن انیمیتور", "settings put global animator_duration_scale 0")
    step(adb, "بیدار کردن صفحه", f"input keyevent {KEYCODES['wakeup']}")
    step(adb, "باز کردن قفل (اگر باز است)", "wm dismiss-keyguard")

    if args.adbkeyboard:
        print(f"\n{INFO} نصب کیبورد یونیکد برای تایپ فارسی:")
        try:
            rc, out, err = adb.run(["install", "-r", args.adbkeyboard], timeout=180)
            print(f"  {OK if rc == 0 else NO} نصب ADBKeyboard  {(out or err).decode('utf-8', 'replace').strip()[:120]}")
            step(adb, "فعال‌کردن کیبورد ADB", "ime enable com.android.adbkeyboard/.AdbIME")
            step(adb, "انتخاب کیبورد ADB", "ime set com.android.adbkeyboard/.AdbIME")
            print(f"  {INFO} حالا می‌توانید بفرستید: adb shell am broadcast -a ADB_INPUT_TEXT --es msg 'سلام'")
        except AdbError as exc:
            print(f"  {NO} نصب نشد: {exc}")

    print(f"\n{INFO} تست نهایی:")
    try:
        adb.keyevent(KEYCODES["wakeup"])
        png = adb.screencap()
        print(f"  {OK if png else NO} screencap  ({len(png)} بایت)")
    except AdbError as exc:
        print(f"  {NO} screencap: {exc}")

    print(
        "\nهمه چیز آماده است.\n"
        "  • از این به بعد کافی است کابل را وصل کنید و اجرا کنید:  python3 bridge.py\n"
        "  • یا برای تجربهٔ روان‌تر روی کامپیوتر:  scrcpy --turn-screen-off --stay-awake\n"
        "  • کلید RSA این دستگاه حالا روی گوشی ذخیره شده؛ تا وقتی گوشی ریست نشود،\n"
        "    دیگر هیچ پنجرهٔ اجازه‌ای نخواهید دید.\n"
        "  • اگر روزی خواستید بی‌سیم شود:  adb tcpip 5555  و بعد  adb connect <IP>:5555"
    )
    time.sleep(0.2)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
