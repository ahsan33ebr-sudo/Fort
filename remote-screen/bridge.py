#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Remote Screen Bridge
====================

Control an Android phone with a broken screen from another device (phone, tablet
or PC) over a USB cable.

The broken phone needs **nothing** installed on it. All it needs is USB debugging
(ADB) switched on. The bridge runs on the *helper* device -- a PC, or a second
Android phone running Termux -- and talks to the broken phone with `adb`. It then
serves a small web app that shows the live screen and turns taps / swipes / key
presses into ADB input events.

Pure Python 3 standard library: no pip install, no build step.

    python3 bridge.py                     # normal use
    python3 bridge.py --mock              # demo mode, no phone needed
    python3 bridge.py --adb termux-adb    # Termux on a second Android phone
    python3 bridge.py --port 8080 --token secret

Then open http://<ip-of-helper>:8080 on the helper device (or on any device on the
same network).
"""

from __future__ import annotations

import argparse
import io
import json
import os
import queue
import re
import shlex
import shutil
import struct
import subprocess
import sys
import threading
import time
import zlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

VERSION = "1.0.0"
HERE = os.path.dirname(os.path.abspath(__file__))
WEB_DIR = os.path.join(HERE, "web")

# --------------------------------------------------------------------------- #
#  small helpers
# --------------------------------------------------------------------------- #


def now() -> float:
    return time.time()


def log(*parts: object) -> None:
    print("[bridge] " + " ".join(str(p) for p in parts), flush=True)


def png_size(buf: bytes) -> tuple[int, int] | None:
    """Read width/height out of a PNG IHDR chunk."""
    if not buf or len(buf) < 33 or buf[:8] != b"\x89PNG\r\n\x1a\n":
        return None
    try:
        w, h = struct.unpack(">II", buf[16:24])
    except struct.error:
        return None
    if not (0 < w < 20000 and 0 < h < 20000):
        return None
    return w, h


def clean_png(buf: bytes) -> bytes:
    """Trim adb chatter / CRLF damage around a PNG produced by `screencap -p`."""
    if not buf:
        return b""
    start = buf.find(b"\x89PNG\r\n\x1a\n")
    if start < 0:
        return b""
    if start:
        buf = buf[start:]
    if png_size(buf) is not None:
        return buf
    # very old devices turn every 0x0A into 0x0D 0x0A on the wire
    fixed = buf.replace(b"\r\n", b"\n")
    return fixed if png_size(fixed) is not None else b""


KEYCODES = {
    "back": 4,
    "home": 3,
    "recents": 187,
    "menu": 82,
    "power": 26,
    "wakeup": 224,
    "sleep": 223,
    "enter": 66,
    "del": 67,
    "tab": 61,
    "space": 62,
    "escape": 111,
    "volup": 24,
    "voldown": 25,
    "mute": 164,
    "camera": 27,
    "search": 84,
    "notification": 83,
    "up": 19,
    "down": 20,
    "left": 21,
    "right": 22,
    "play": 126,
    "next": 87,
    "prev": 88,
}

SHELL_UNSAFE = re.compile(r"[\n\r\x00]")


# --------------------------------------------------------------------------- #
#  ADB driver
# --------------------------------------------------------------------------- #


class AdbError(RuntimeError):
    pass


class Adb:
    """Thin wrapper around the adb command line tool."""

    def __init__(self, binary: str | None = None, serial: str | None = None):
        self.binary = binary or self._find_binary()
        self.serial = serial
        self._no_window = 0
        if os.name == "nt":  # keep console windows from flashing on Windows
            self._no_window = getattr(subprocess, "CREATE_NO_WINDOW", 0)

    @staticmethod
    def _find_binary() -> str:
        env = os.environ.get("ADB")
        if env and (shutil.which(env) or os.path.isfile(env)):
            return env
        # `termux-adb` first: on Android/Termux it is the only one that can talk
        # to a USB device without root.
        for name in ("termux-adb", "adb"):
            found = shutil.which(name)
            if found:
                return found
        guesses = [
            os.path.join(HERE, "adb"),
            os.path.join(HERE, "platform-tools", "adb"),
            "/usr/lib/android-sdk/platform-tools/adb",
            "/opt/homebrew/bin/adb",
            "/usr/local/bin/adb",
            r"C:\platform-tools\adb.exe",
            r"C:\adb\adb.exe",
        ]
        for guess in guesses:
            if os.path.isfile(guess):
                return guess
        return "adb"

    # -- plumbing ----------------------------------------------------------- #

    def _argv(self, args: list[str], serial: bool = True) -> list[str]:
        argv = [self.binary]
        if serial and self.serial:
            argv += ["-s", self.serial]
        return argv + args

    def run(
        self,
        args: list[str],
        timeout: float = 15.0,
        serial: bool = True,
        check: bool = False,
    ) -> tuple[int, bytes, bytes]:
        try:
            proc = subprocess.run(
                self._argv(args, serial=serial),
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                stdin=subprocess.DEVNULL,
                timeout=timeout,
                creationflags=self._no_window,
            )
        except FileNotFoundError as exc:
            raise AdbError(
                f"could not run '{self.binary}'. Install adb (Android platform-tools) "
                f"or pass --adb /path/to/adb"
            ) from exc
        except subprocess.TimeoutExpired as exc:
            raise AdbError(f"adb timed out after {timeout:.0f}s") from exc
        rc, out, err = proc.returncode, proc.stdout or b"", proc.stderr or b""
        if check and rc != 0:
            raise AdbError(err.decode("utf-8", "replace").strip() or f"adb exited {rc}")
        return rc, out, err

    def text(self, args: list[str], timeout: float = 15.0, serial: bool = True) -> str:
        rc, out, err = self.run(args, timeout=timeout, serial=serial)
        return (out or err).decode("utf-8", "replace")

    # -- device talk -------------------------------------------------------- #

    def devices(self) -> list[dict[str, str]]:
        rc, out, err = self.run(["devices", "-l"], timeout=20, serial=False)
        if rc != 0 and not out:
            raise AdbError(err.decode("utf-8", "replace").strip() or "adb devices failed")
        found: list[dict[str, str]] = []
        for line in out.decode("utf-8", "replace").splitlines():
            line = line.strip()
            if not line or line.lower().startswith("list of devices"):
                continue
            if line.startswith("*"):
                continue
            parts = line.split()
            if len(parts) < 2:
                continue
            extra = {}
            for chunk in parts[2:]:
                if ":" in chunk:
                    k, v = chunk.split(":", 1)
                    extra[k] = v
            found.append({"serial": parts[0], "state": parts[1], **extra})
        return found

    def pick(self) -> dict[str, str] | None:
        """Choose the device we should drive."""
        devs = self.devices()
        if self.serial:
            for d in devs:
                if d["serial"] == self.serial:
                    return d
            return {"serial": self.serial, "state": "missing"}
        for d in devs:
            if d["state"] == "device":
                return d
        return devs[0] if devs else None

    def shell(self, cmd: str, timeout: float = 15.0) -> str:
        if SHELL_UNSAFE.search(cmd):
            raise AdbError("newlines are not allowed in shell commands")
        return self.text(["shell", cmd], timeout=timeout)

    def exec_out(self, cmd: str, timeout: float = 20.0) -> bytes:
        rc, out, err = self.run(["exec-out", cmd], timeout=timeout)
        if not out and err:
            raise AdbError(err.decode("utf-8", "replace").strip())
        return out

    def screencap(self) -> bytes:
        return clean_png(self.exec_out("screencap -p", timeout=25))

    def keyevent(self, code: int) -> None:
        self.shell(f"input keyevent {int(code)}", timeout=20)

    def tap(self, x: int, y: int) -> None:
        self.shell(f"input tap {int(x)} {int(y)}", timeout=20)

    def swipe(self, x1: int, y1: int, x2: int, y2: int, ms: int = 200) -> None:
        self.shell(f"input swipe {int(x1)} {int(y1)} {int(x2)} {int(y2)} {int(ms)}", timeout=30)

    def send_text(self, value: str) -> None:
        if not value:
            return
        payload = value.replace(" ", "%s")
        self.shell("input text " + shlex.quote(payload), timeout=25)

    def screen_size(self) -> tuple[int, int] | None:
        try:
            out = self.shell("wm size", timeout=12)
        except AdbError:
            return None
        m = re.search(r"Override size:\s*(\d+)x(\d+)", out) or re.search(
            r"Physical size:\s*(\d+)x(\d+)", out
        )
        if not m:
            return None
        return int(m.group(1)), int(m.group(2))


# --------------------------------------------------------------------------- #
#  Mock device -- lets the whole app run (and be tested) without a phone
# --------------------------------------------------------------------------- #


class MockAdb:
    """Same surface as `Adb`, but draws a fake phone screen in pure Python."""

    binary = "mock"
    W, H = 720, 1560

    def __init__(self) -> None:
        self.serial = "MOCK-MIA3"
        self._lock = threading.Lock()
        self._bg = self._build_background()
        self._marks: list[tuple[int, int, float, int]] = []  # x, y, t0, kind
        self._swipes: list[tuple[int, int, int, int, float]] = []
        self._keys: list[tuple[str, float]] = []
        self._events = 0

    # -- drawing ------------------------------------------------------------ #

    def _px(self, img: bytearray, x: int, y: int, rgb: tuple[int, int, int]) -> None:
        if 0 <= x < self.W and 0 <= y < self.H:
            i = (y * self.W + x) * 3
            img[i], img[i + 1], img[i + 2] = rgb

    def _rect(self, img: bytearray, x0: int, y0: int, x1: int, y1: int, rgb):
        x0, y0 = max(0, x0), max(0, y0)
        x1, y1 = min(self.W, x1), min(self.H, y1)
        if x1 <= x0 or y1 <= y0:
            return
        row = bytes(rgb) * (x1 - x0)
        for y in range(y0, y1):
            i = (y * self.W + x0) * 3
            img[i : i + len(row)] = row

    def _build_background(self) -> bytearray:
        W, H = self.W, self.H
        img = bytearray(W * H * 3)
        # vertical gradient wallpaper
        for y in range(H):
            f = y / H
            r = int(16 + 40 * f)
            g = int(22 + 30 * (1 - f))
            b = int(38 + 60 * (1 - f))
            row = bytes((r, g, b)) * W
            img[y * W * 3 : (y + 1) * W * 3] = row
        # status bar
        self._rect(img, 0, 0, W, 64, (10, 12, 20))
        # an "app grid" so the eye can verify that taps land where you click
        for gy in range(4):
            for gx in range(3):
                x0 = 60 + gx * 210
                y0 = 320 + gy * 250
                self._rect(img, x0, y0, x0 + 150, y0 + 150, (52, 74, 118))
                self._rect(img, x0 + 18, y0 + 18, x0 + 132, y0 + 132, (86, 132, 196))
        # a "dock" strip
        self._rect(img, 40, 1330, W - 40, 1470, (28, 40, 64))
        for i in range(4):
            self._rect(img, 80 + i * 150, 1360, 80 + i * 150 + 100, 1460, (70, 110, 170))
        return img

    def _mark(self, x: int, y: int, kind: int = 0) -> None:
        with self._lock:
            self._marks.append((int(x), int(y), now(), kind))
            self._marks = self._marks[-12:]

    def _render(self) -> bytearray:
        img = bytearray(self._bg)
        t = now()
        with self._lock:
            marks = [m for m in self._marks if t - m[2] < 1.6]
            swipes = [s for s in self._swipes if t - s[4] < 1.6]
            keys = [k for k in self._keys if t - k[1] < 1.6]
            self._marks, self._swipes, self._keys = marks, swipes, keys
        for x1, y1, x2, y2, _ in swipes:
            steps = max(abs(x2 - x1), abs(y2 - y1), 1)
            for i in range(0, steps + 1, max(1, steps // 40)):
                self._px(img, x1 + (x2 - x1) * i // steps, y1 + (y2 - y1) * i // steps, (255, 190, 60))
                self._rect(
                    img,
                    x1 + (x2 - x1) * i // steps - 5,
                    y1 + (y2 - y1) * i // steps - 5,
                    x1 + (x2 - x1) * i // steps + 5,
                    y1 + (y2 - y1) * i // steps + 5,
                    (255, 190, 60),
                )
        for x, y, _, kind in marks:
            colour = (255, 84, 84) if kind == 0 else (120, 220, 140)
            self._rect(img, x - 26, y - 6, x + 26, y + 6, colour)
            self._rect(img, x - 6, y - 26, x + 6, y + 26, colour)
            for r in (34, 44):
                self._rect(img, x - r, y - 2, x + r, y + 2, colour)
                self._rect(img, x - 2, y - r, x + 2, y + r, colour)
        for i, (name, _) in enumerate(keys):
            y = 100 + i * 70
            self._rect(img, 40, y, 460, y + 52, (30, 36, 52))
            for j, ch in enumerate(name[:16]):
                self._rect(img, 56 + j * 24, y + 14, 56 + j * 24 + 14, y + 38, (90, 210, 240))
        return img

    def _encode_png(self, img: bytearray) -> bytes:
        raw = bytearray()
        stride = self.W * 3
        for y in range(self.H):
            raw.append(0)
            raw += img[y * stride : (y + 1) * stride]

        def chunk(tag: bytes, data: bytes) -> bytes:
            return (
                struct.pack(">I", len(data))
                + tag
                + data
                + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
            )

        ihdr = struct.pack(">IIBBBBB", self.W, self.H, 8, 2, 0, 0, 0)
        return (
            b"\x89PNG\r\n\x1a\n"
            + chunk(b"IHDR", ihdr)
            + chunk(b"IDAT", zlib.compress(bytes(raw), 6))
            + chunk(b"IEND", b"")
        )

    # -- Adb-ish interface -------------------------------------------------- #

    def screencap(self) -> bytes:
        time.sleep(0.02)
        return self._encode_png(self._render())

    def shell(self, cmd: str, timeout: float = 15.0) -> str:
        m = re.match(r"input tap (\d+) (\d+)", cmd)
        if m:
            self._mark(int(m.group(1)), int(m.group(2)), 0)
            self._events += 1
            return ""
        m = re.match(r"input swipe (\d+) (\d+) (\d+) (\d+) (\d+)", cmd)
        if m:
            x1, y1, x2, y2, ms = (int(g) for g in m.groups())
            with self._lock:
                self._swipes.append((x1, y1, x2, y2, now()))
                self._events += 1
            if x1 == x2 and y1 == y2:
                self._mark(x1, y1, 1)
            return ""
        m = re.match(r"input keyevent (\d+)", cmd)
        if m:
            code = int(m.group(1))
            name = next((k for k, v in KEYCODES.items() if v == code), str(code))
            with self._lock:
                self._keys.append((name, now()))
                self._events += 1
            return ""
        if cmd.startswith("input text "):
            with self._lock:
                self._keys.append((cmd[11:].strip("'\""), now()))
                self._events += 1
            return ""
        if cmd.startswith("wm size"):
            return f"Physical size: {self.W}x{self.H}\n"
        if cmd.startswith("wm density"):
            return "Physical density: 320\n"
        if "getprop ro.product.model" in cmd:
            return "Mi A3 (mock)\n"
        if "getprop ro.build.version.release" in cmd:
            return "11\n"
        if cmd.startswith("dumpsys battery"):
            return "level: 87\nstatus: 2\n"
        if cmd.startswith("svc power"):
            return ""
        return ""

    def keyevent(self, code: int) -> None:
        self.shell(f"input keyevent {code}")

    def tap(self, x: int, y: int) -> None:
        self.shell(f"input tap {x} {y}")

    def swipe(self, x1, y1, x2, y2, ms: int = 200) -> None:
        self.shell(f"input swipe {x1} {y1} {x2} {y2} {ms}")

    def send_text(self, value: str) -> None:
        self.shell("input text " + shlex.quote(value))

    def screen_size(self):
        return self.W, self.H

    def devices(self):
        return [{"serial": self.serial, "state": "device", "model": "MiA3"}]

    def pick(self):
        return {"serial": self.serial, "state": "device"}


# --------------------------------------------------------------------------- #
#  Frame grabber
# --------------------------------------------------------------------------- #


class Grabber(threading.Thread):
    def __init__(self, device, interval: float = 0.35):
        super().__init__(daemon=True, name="grabber")
        self.device = device
        self.interval = max(0.05, interval)
        self.stop_evt = threading.Event()
        self.lock = threading.Lock()
        self._frame = b""
        self._stamp = 0.0
        self._size = (0, 0)
        self._error = ""
        self._frames = 0
        self._t0 = now()
        self._fps = 0.0

    def snapshot(self):
        with self.lock:
            return self._frame, self._stamp, self._size, self._error, self._fps

    def _set_error(self, msg: str) -> None:
        with self.lock:
            self._error = msg

    def run(self) -> None:
        while not self.stop_evt.is_set():
            started = now()
            try:
                png = self.device.screencap()
                if png:
                    size = png_size(png) or (0, 0)
                    with self.lock:
                        self._frame = png
                        self._stamp = now()
                        self._size = size
                        self._error = ""
                        self._frames += 1
                        span = now() - self._t0
                        if span > 1.5:
                            self._fps = self._frames / span
                            self._frames = 0
                            self._t0 = now()
                else:
                    self._set_error("empty screencap output")
                    self.stop_evt.wait(1.0)
            except Exception as exc:  # keep the loop alive, report the reason
                self._set_error(str(exc)[:300])
                self.stop_evt.wait(1.2)
            spent = now() - started
            self.stop_evt.wait(max(0.01, self.interval - spent))


# --------------------------------------------------------------------------- #
#  Controller: state + actions shared by the HTTP layer
# --------------------------------------------------------------------------- #


class Controller:
    def __init__(self, device, grabber: Grabber, mock: bool = False):
        self.device = device
        self.grabber = grabber
        self.mock = mock
        self.started = now()
        self.state_lock = threading.Lock()
        self._cache = {"t": 0.0, "value": {}}

    # -- state -------------------------------------------------------------- #

    def state(self, force: bool = False) -> dict:
        with self.state_lock:
            if not force and now() - self._cache["t"] < 1.5:
                return self._cache["value"]
            info: dict = {"ok": False, "mock": self.mock, "adb": getattr(self.device, "binary", "adb")}
            try:
                dev = self.device.pick()
            except AdbError as exc:
                dev = None
                info["error"] = str(exc)
            if dev is None:
                info["status"] = "no-device"
                info["hint"] = "کابل USB را وصل کنید و روی گوشی خراب «اشکال‌زدایی USB» را روشن کنید."
            else:
                info["serial"] = dev["serial"]
                info["status"] = dev["state"]
                if dev["state"] == "device":
                    try:
                        model = self.device.shell("getprop ro.product.model", timeout=10).strip()
                        release = self.device.shell("getprop ro.build.version.release", timeout=10).strip()
                        size = self.device.screen_size() or (0, 0)
                        _, stamp, fsize, ferr, fps = self.grabber.snapshot()
                        info.update(
                            {
                                "ok": True,
                                "model": model or "Android",
                                "android": release,
                                "width": fsize[0] or size[0],
                                "height": fsize[1] or size[1],
                                "fps": round(fps, 1),
                                "frame_age": round(now() - stamp, 2) if stamp else None,
                                "grab_error": ferr,
                            }
                        )
                    except AdbError as exc:
                        info["status"] = "error"
                        info["error"] = str(exc)
                elif dev["state"] == "unauthorized":
                    info["hint"] = (
                        "گوشی به این دستگاه اعتماد ندارد: روی صفحه گوشی خراب پنجره "
                        "«Allow USB debugging?» باید یک‌بار تأیید شود."
                    )
                elif dev["state"] == "offline":
                    info["hint"] = "اتصال adb قطع است. کابل را جدا/وصل کنید یا adb kill-server بزنید."
            info["uptime"] = int(now() - self.started)
            info["version"] = VERSION
            self._cache = {"t": now(), "value": info}
            return info

    # -- actions ------------------------------------------------------------ #

    def action(self, name: str, payload: dict) -> dict:
        dev = self.device
        w, h = self.grabber.snapshot()[2] or (0, 0)
        if name == "tap":
            dev.tap(int(payload["x"]), int(payload["y"]))
        elif name == "swipe":
            dev.swipe(
                int(payload["x1"]),
                int(payload["y1"]),
                int(payload["x2"]),
                int(payload["y2"]),
                int(payload.get("ms", 220)),
            )
        elif name == "longpress":
            x, y = int(payload["x"]), int(payload["y"])
            dev.swipe(x, y, x, y, int(payload.get("ms", 700)))
        elif name == "key":
            key = str(payload.get("key", ""))
            code = KEYCODES.get(key)
            if code is None:
                code = int(payload.get("code", 0) or 0)
            if not code:
                raise AdbError(f"unknown key: {key}")
            dev.keyevent(code)
        elif name == "text":
            dev.send_text(str(payload.get("text", "")))
        elif name == "wake":
            dev.keyevent(KEYCODES["wakeup"])
        elif name in ("back", "home", "recents", "power", "volup", "voldown", "menu"):
            dev.keyevent(KEYCODES[name])
        elif name == "stayon":
            dev.shell("svc power stayon usb", timeout=15)
        elif name == "unlock":
            pin = str(payload.get("pin", "")).strip()
            if not (w and h):
                w, h = dev.screen_size() or (720, 1560)
            dev.keyevent(KEYCODES["wakeup"])
            time.sleep(0.4)
            dev.swipe(w // 2, int(h * 0.82), w // 2, int(h * 0.32), 260)  # dismiss lockscreen
            time.sleep(0.5)
            if pin:
                dev.send_text(pin)
                time.sleep(0.15)
                dev.keyevent(66)
        elif name == "shell":
            cmd = str(payload.get("cmd", "")).strip()
            if not cmd:
                raise AdbError("empty command")
            return {"output": dev.shell(cmd, timeout=30)}
        elif name == "rotate":
            # cycle portrait / landscape
            out = dev.shell("settings get system user_rotation", timeout=10).strip()
            nxt = {"0": "1", "1": "2", "2": "3", "3": "0"}.get(out, "1")
            dev.shell("settings put system accelerometer_rotation 0", timeout=10)
            dev.shell(f"settings put system user_rotation {nxt}", timeout=10)
        elif name == "autoRotate":
            dev.shell("settings put system accelerometer_rotation 1", timeout=10)
        else:
            raise AdbError(f"unknown action: {name}")
        return {"ok": True}

    def diagnostics(self) -> str:
        dev = self.device
        out = [f"bridge {VERSION}  ·  adb={getattr(dev, 'binary', '?')}  ·  mock={self.mock}"]
        try:
            out.append("--- adb devices -l ---")
            for d in dev.devices():
                out.append("  " + json.dumps(d, ensure_ascii=False))
        except Exception as exc:
            out.append(f"  error: {exc}")
        for cmd in (
            "getprop ro.product.model",
            "getprop ro.build.version.release",
            "getprop ro.product.cpu.abi",
            "wm size",
            "dumpsys battery",
            "settings get system screen_off_timeout",
        ):
            try:
                out.append(f"--- {cmd} ---")
                out.append(dev.shell(cmd, timeout=12).strip())
            except Exception as exc:
                out.append(f"  error: {exc}")
        _, stamp, size, err, fps = self.grabber.snapshot()
        out.append("--- stream ---")
        out.append(f"  size={size} fps={fps:.1f} age={now() - stamp:.2f}s err={err or '-'}")
        return "\n".join(out)


# --------------------------------------------------------------------------- #
#  HTTP layer
# --------------------------------------------------------------------------- #


class Handler(BaseHTTPRequestHandler):
    server_version = f"RemoteScreen/{VERSION}"
    protocol_version = "HTTP/1.1"
    controller: Controller
    token: str = ""

    # -- helpers ------------------------------------------------------------ #

    def log_message(self, fmt, *args):  # quieter than the default
        if os.environ.get("BRIDGE_VERBOSE"):
            sys.stderr.write("%s - %s\n" % (self.address_string(), fmt % args))

    def _authed(self, query: dict) -> bool:
        if not self.token:
            return True
        if query.get("t", [""])[0] == self.token:
            return True
        return self.headers.get("X-Token", "") == self.token

    def _send(self, code: int, body: bytes, ctype: str, extra: dict | None = None) -> None:
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        # the app is served inside an iframe on some hosts -> do not block it
        self.send_header("Access-Control-Allow-Origin", "*")
        for key, value in (extra or {}).items():
            self.send_header(key, value)
        self.end_headers()
        if self.command != "HEAD":
            try:
                self.wfile.write(body)
            except (BrokenPipeError, ConnectionResetError):
                pass

    def _json(self, code: int, data: dict) -> None:
        self._send(code, json.dumps(data, ensure_ascii=False).encode("utf-8"), "application/json")

    def _body(self) -> dict:
        try:
            length = int(self.headers.get("Content-Length", "0") or 0)
        except ValueError:
            length = 0
        raw = self.rfile.read(length) if length else b""
        if not raw:
            return {}
        try:
            return json.loads(raw.decode("utf-8"))
        except Exception:
            return {k: v[0] for k, v in parse_qs(raw.decode("utf-8", "replace")).items()}

    # -- routes ------------------------------------------------------------- #

    def do_OPTIONS(self):  # noqa: N802
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Token")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_HEAD(self):  # noqa: N802
        self.do_GET()

    def do_GET(self):  # noqa: N802
        parsed = urlparse(self.path)
        path, query = parsed.path, parse_qs(parsed.query)
        if not self._authed(query):
            self._json(401, {"ok": False, "error": "unauthorized"})
            return

        if path in ("/", "/index.html"):
            self._serve_file("index.html", "text/html; charset=utf-8")
        elif path == "/manifest.webmanifest":
            self._serve_file("manifest.webmanifest", "application/manifest+json")
        elif path in ("/icon.svg", "/favicon.ico"):
            self._serve_file("icon.svg", "image/svg+xml")
        elif path == "/api/state":
            self._json(200, self.controller.state())
        elif path == "/api/diag":
            self._send(200, self.controller.diagnostics().encode("utf-8"), "text/plain; charset=utf-8")
        elif path == "/api/frame":
            png, stamp, size, err, fps = self.controller.grabber.snapshot()
            if not png:
                self._json(502 if err else 503, {"ok": False, "error": err or "no frame yet"})
                return
            self._send(
                200,
                png,
                "image/png",
                {
                    "X-Frame-Age": f"{now() - stamp:.3f}",
                    "X-Frame-Size": f"{size[0]}x{size[1]}",
                    "X-Fps": f"{fps:.1f}",
                },
            )
        elif path == "/api/screenshot":
            png, _, _, _, _ = self.controller.grabber.snapshot()
            if not png:
                self._json(502, {"ok": False, "error": "no frame yet"})
                return
            name = time.strftime("screen-%Y%m%d-%H%M%S.png")
            self._send(
                200,
                png,
                "image/png",
                {"Content-Disposition": f'attachment; filename="{name}"'},
            )
        elif path == "/api/kill":
            self._json(200, {"ok": True})
            threading.Timer(0.3, lambda: os._exit(0)).start()
        else:
            self._json(404, {"ok": False, "error": "not found"})

    def do_POST(self):  # noqa: N802
        parsed = urlparse(self.path)
        path, query = parsed.path, parse_qs(parsed.query)
        if not self._authed(query):
            self._json(401, {"ok": False, "error": "unauthorized"})
            return
        payload = self._body()
        try:
            if path.startswith("/api/do/"):
                name = path[len("/api/do/") :]
                self._json(200, self.controller.action(name, payload))
            elif path == "/api/batch":
                # a list of actions executed in order (used for PIN unlock etc.)
                for step in payload.get("steps", []):
                    self.controller.action(step.get("action", ""), step)
                    time.sleep(float(step.get("delay", 0.12)))
                self._json(200, {"ok": True})
            else:
                self._json(404, {"ok": False, "error": "not found"})
        except AdbError as exc:
            self._json(409, {"ok": False, "error": str(exc)})
        except Exception as exc:  # noqa: BLE001
            self._json(500, {"ok": False, "error": f"{type(exc).__name__}: {exc}"})

    def _serve_file(self, name: str, ctype: str) -> None:
        target = os.path.join(WEB_DIR, name)
        if not os.path.isfile(target):
            self._json(404, {"ok": False, "error": f"missing {name}"})
            return
        with open(target, "rb") as fh:
            self._send(200, fh.read(), ctype)


# --------------------------------------------------------------------------- #
#  main
# --------------------------------------------------------------------------- #


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(
        description="Control a broken-screen Android phone over USB (ADB) from a browser."
    )
    ap.add_argument("--port", type=int, default=8080, help="HTTP port (default 8080)")
    ap.add_argument("--bind", default="0.0.0.0", help="address to bind (default 0.0.0.0)")
    ap.add_argument("--adb", default=None, help="path to the adb binary (e.g. termux-adb)")
    ap.add_argument("--serial", default=None, help="device serial (when several are attached)")
    ap.add_argument("--interval", type=float, default=0.35, help="seconds between screen grabs")
    ap.add_argument("--token", default=os.environ.get("BRIDGE_TOKEN", ""), help="required URL token")
    ap.add_argument("--mock", action="store_true", help="run without a phone (demo / test)")
    ap.add_argument("--no-browser", action="store_true", help="do not open a browser window")
    ap.add_argument(
        "--probe",
        action="store_true",
        help="print the connection status as one JSON line and exit (handy for scripts)",
    )
    args = ap.parse_args(argv)

    if args.mock:
        device = MockAdb()
        log("mock mode: no phone required")
    else:
        device = Adb(args.adb, args.serial)

    grabber = Grabber(device, interval=args.interval)
    grabber.start()
    controller = Controller(device, grabber, mock=args.mock)

    if args.probe:
        try:
            print(json.dumps(controller.state(force=True), ensure_ascii=False))
        finally:
            grabber.stop_evt.set()
        return 0

    Handler.controller = controller
    Handler.token = args.token

    try:
        httpd = ThreadingHTTPServer((args.bind, args.port), Handler)
    except OSError as exc:
        log(f"cannot listen on {args.bind}:{args.port} -> {exc}")
        return 1
    httpd.daemon_threads = True

    url = f"http://127.0.0.1:{args.port}/" + (f"?t={args.token}" if args.token else "")
    log(f"Remote Screen {VERSION} ready on {args.bind}:{args.port}")
    log(f"  open: {url}")
    if not args.mock:
        try:
            dev = device.pick()
            log("  device:", json.dumps(dev, ensure_ascii=False) if dev else "none found")
        except AdbError as exc:
            log("  adb error:", exc)

    if not args.no_browser and sys.stdout.isatty():
        def open_later():
            time.sleep(0.8)
            try:
                import webbrowser

                webbrowser.open(url)
            except Exception:
                pass

        threading.Thread(target=open_later, daemon=True).start()

    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        log("bye")
    finally:
        grabber.stop_evt.set()
        httpd.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
