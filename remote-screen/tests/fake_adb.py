#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""A tiny fake `adb` used by the test-suite (and handy for demos).

It understands just enough of the adb command line for bridge.py to work:

    adb devices -l
    adb -s SERIAL shell ...
    adb -s SERIAL exec-out screencap -p

Environment:
    FAKE_ADB_LOG    file that receives one JSON line per adb invocation
    FAKE_ADB_STATE  "device" (default) | "unauthorized" | "none"
    FAKE_ADB_W      screen width  (default 720)
    FAKE_ADB_H      screen height (default 1560)
"""

import json
import os
import struct
import sys
import zlib

LOG = os.environ.get("FAKE_ADB_LOG", "")
STATE = os.environ.get("FAKE_ADB_STATE", "device")
W = int(os.environ.get("FAKE_ADB_W", "720"))
H = int(os.environ.get("FAKE_ADB_H", "1560"))
SERIAL = "FAKE123"


def note(argv):
    if not LOG:
        return
    with open(LOG, "a", encoding="utf-8") as fh:
        fh.write(json.dumps(argv, ensure_ascii=False) + "\n")


def png(w, h):
    def chunk(tag, data):
        return (
            struct.pack(">I", len(data))
            + tag
            + data
            + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
        )

    row = b"\x00" + bytes((24, 32, 54)) * w
    raw = row * h
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(raw, 6))
        + chunk(b"IEND", b"")
    )


def main(argv):
    note(argv)
    args = list(argv)
    if args and args[0] in ("devices", "start-server", "kill-server"):
        if args[0] == "devices":
            out = "List of devices attached\n"
            if STATE == "device":
                out += f"{SERIAL}\tdevice product:laurel_sprout model:Mi_A3 device:laurel_sprout transport_id:1\n"
            elif STATE == "unauthorized":
                out += f"{SERIAL}\tunauthorized usb:1-1 transport_id:1\n"
            sys.stdout.write(out)
        return 0

    # strip -s SERIAL
    if args[:1] == ["-s"]:
        args = args[2:]

    if not args:
        return 1
    if STATE != "device":
        sys.stderr.write("error: device not available\n")
        return 1

    mode, rest = args[0], args[1:]
    if mode == "exec-out":
        cmd = " ".join(rest)
        if "screencap" in cmd:
            sys.stdout.buffer.write(png(W, H))
            return 0
        return 1
    if mode == "shell":
        cmd = " ".join(rest)
        canned = {
            "getprop ro.product.model": "Mi A3",
            "getprop ro.build.version.release": "11",
            "getprop ro.product.cpu.abi": "arm64-v8a",
            "wm size": f"Physical size: {W}x{H}",
            "wm density": "Physical density: 320",
        }
        for key, value in canned.items():
            if cmd.startswith(key):
                sys.stdout.write(value + "\n")
                return 0
        if cmd.startswith("dumpsys battery"):
            sys.stdout.write("level: 88\nstatus: 2\n")
            return 0
        if cmd.startswith("settings get system screen_off_timeout"):
            sys.stdout.write("60000\n")
            return 0
        return 0
    sys.stderr.write(f"fake adb: unsupported call {args}\n")
    return 1


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
