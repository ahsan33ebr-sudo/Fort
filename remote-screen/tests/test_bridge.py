#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""End-to-end tests for bridge.py -- run with:  python3 tests/test_bridge.py

No phone is required: the tests use tests/fake_adb.py instead of a real adb.
"""

import json
import os
import socket
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.error
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)

import bridge  # noqa: E402


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class UnitTests(unittest.TestCase):
    def test_png_size(self):
        dev = bridge.MockAdb()
        self.assertEqual(bridge.png_size(dev.screencap()), (720, 1560))

    def test_clean_png_strips_noise(self):
        dev = bridge.MockAdb()
        png = dev.screencap()
        self.assertEqual(bridge.clean_png(b"some adb warning\n" + png), png)
        self.assertEqual(bridge.clean_png(b""), b"")
        self.assertEqual(bridge.clean_png(b"nothing here"), b"")

    def test_keycodes_are_ints(self):
        for name, code in bridge.KEYCODES.items():
            self.assertIsInstance(code, int, name)

    def test_mock_records_input(self):
        dev = bridge.MockAdb()
        dev.tap(100, 200)
        dev.swipe(1, 2, 3, 4, 300)
        dev.keyevent(bridge.KEYCODES["back"])
        self.assertEqual(len(dev._marks), 1)
        self.assertEqual(len(dev._swipes), 1)
        self.assertIn("back", [k for k, _ in dev._keys])


class ServerHarness:
    """Start bridge.py as a subprocess and talk HTTP to it."""

    def __init__(self, extra_args, env_extra=None):
        self.port = free_port()
        env = dict(os.environ)
        env.update(env_extra or {})
        self.proc = subprocess.Popen(
            [sys.executable, os.path.join(ROOT, "bridge.py"),
             "--port", str(self.port), "--no-browser", "--bind", "127.0.0.1"] + extra_args,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            env=env,
        )

    def url(self, path):
        return f"http://127.0.0.1:{self.port}{path}"

    def wait_ready(self, timeout=20.0):
        deadline = time.time() + timeout
        while time.time() < deadline:
            if self.proc.poll() is not None:
                out = self.proc.stdout.read().decode("utf-8", "replace")
                raise AssertionError("server died:\n" + out)
            try:
                with urllib.request.urlopen(self.url("/api/state"), timeout=1) as r:
                    if r.status == 200:
                        return json.loads(r.read())
            except (urllib.error.URLError, ConnectionError, OSError):
                time.sleep(0.15)
        raise AssertionError("server did not become ready")

    def get(self, path):
        with urllib.request.urlopen(self.url(path), timeout=10) as r:
            return r.status, r.read(), dict(r.headers)

    def post(self, path, payload):
        data = json.dumps(payload).encode()
        req = urllib.request.Request(
            self.url(path), data=data, headers={"Content-Type": "application/json"}, method="POST"
        )
        try:
            with urllib.request.urlopen(req, timeout=15) as r:
                return r.status, json.loads(r.read())
        except urllib.error.HTTPError as exc:
            return exc.code, json.loads(exc.read() or b"{}")

    def stop(self):
        self.proc.terminate()
        try:
            self.proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            self.proc.kill()


class FakeAdbTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        self.log = os.path.join(self.tmp, "adb.log")
        open(self.log, "w").close()
        self.h = ServerHarness(
            ["--adb", os.path.join(HERE, "fake_adb.py"), "--interval", "0.2"],
            {"FAKE_ADB_LOG": self.log, "FAKE_ADB_STATE": "device"},
        )

    def tearDown(self):
        self.h.stop()

    def calls(self):
        with open(self.log, encoding="utf-8") as fh:
            return [json.loads(line) for line in fh if line.strip()]

    def test_state_and_frames(self):
        state = self.h.wait_ready()
        for _ in range(40):
            if state.get("ok"):
                break
            time.sleep(0.25)
            state = json.loads(self.h.get("/api/state")[1])
        self.assertEqual(state["status"], "device")
        self.assertEqual(state["model"], "Mi A3")
        self.assertEqual((state["width"], state["height"]), (720, 1560))

        code, body, headers = self.h.get("/api/frame")
        self.assertEqual(code, 200)
        self.assertEqual(headers.get("Content-Type"), "image/png")
        self.assertEqual(bridge.png_size(body), (720, 1560))

    def test_input_commands_reach_adb(self):
        self.h.wait_ready()
        self.assertEqual(self.h.post("/api/do/tap", {"x": 100, "y": 200})[0], 200)
        self.assertEqual(self.h.post("/api/do/swipe", {"x1": 1, "y1": 2, "x2": 30, "y2": 40, "ms": 250})[0], 200)
        self.assertEqual(self.h.post("/api/do/longpress", {"x": 7, "y": 8, "ms": 700})[0], 200)
        self.assertEqual(self.h.post("/api/do/key", {"key": "home"})[0], 200)
        self.assertEqual(self.h.post("/api/do/text", {"text": "hello world"})[0], 200)
        self.assertEqual(self.h.post("/api/do/shell", {"cmd": "pm list packages"})[0], 200)
        time.sleep(0.4)
        shells = [
            " ".join(c[c.index("shell") + 1:])
            for c in self.calls()
            if "shell" in c
        ]
        joined = "\n".join(shells)
        self.assertIn("input tap 100 200", joined)
        self.assertIn("input swipe 1 2 30 40 250", joined)
        self.assertIn("input swipe 7 8 7 8 700", joined)
        self.assertIn("input keyevent 3", joined)
        self.assertIn("input text hello%sworld", joined)
        self.assertIn("pm list packages", joined)

    def test_bad_key_is_rejected(self):
        self.h.wait_ready()
        code, payload = self.h.post("/api/do/key", {"key": "nope"})
        self.assertEqual(code, 409)
        self.assertIn("unknown key", payload["error"])

    def test_index_and_diag(self):
        self.h.wait_ready()
        code, body, _ = self.h.get("/")
        self.assertEqual(code, 200)
        self.assertIn("Remote Screen".encode(), body)
        code, body, _ = self.h.get("/api/diag")
        self.assertEqual(code, 200)
        self.assertIn(b"adb devices", body)


class AuthAndTokenTests(unittest.TestCase):
    def test_token_required(self):
        h = ServerHarness(["--mock", "--token", "s3cret", "--interval", "0.2"])
        try:
            h.wait_ready.__self__  # noqa: B018  (keep linters quiet)
            # waiting for readiness needs the token, so poll manually
            deadline = time.time() + 20
            while time.time() < deadline:
                try:
                    with urllib.request.urlopen(h.url("/api/state?t=s3cret"), timeout=1) as r:
                        if r.status == 200:
                            break
                except Exception:
                    time.sleep(0.15)
            try:
                urllib.request.urlopen(h.url("/api/frame"), timeout=3)
                self.fail("unauthenticated request should fail")
            except urllib.error.HTTPError as exc:
                self.assertEqual(exc.code, 401)
            code, body, _ = h.get("/api/frame?t=s3cret")
            self.assertEqual(code, 200)
            self.assertEqual(bridge.png_size(body), (720, 1560))
        finally:
            h.stop()


class MockModeTests(unittest.TestCase):
    def setUp(self):
        self.h = ServerHarness(["--mock", "--interval", "0.2"])

    def tearDown(self):
        self.h.stop()

    def test_mock_serves_stream_and_accepts_input(self):
        state = self.h.wait_ready()
        self.assertTrue(state["mock"])
        for _ in range(40):
            if state.get("ok"):
                break
            time.sleep(0.25)
            state = json.loads(self.h.get("/api/state")[1])
        self.assertEqual(state["status"], "device")
        self.assertIn("mock", state["model"].lower())
        code, body, _ = self.h.get("/api/frame")
        self.assertEqual(code, 200)
        self.assertEqual(bridge.png_size(body), (720, 1560))
        self.assertEqual(self.h.post("/api/do/tap", {"x": 10, "y": 20})[0], 200)

    def test_batch_unlock(self):
        self.h.wait_ready()
        steps = {"steps": [
            {"action": "key", "key": "wakeup"},
            {"action": "key", "key": "enter"},
        ]}
        self.assertEqual(self.h.post("/api/batch", steps)[0], 200)


class BootstrapTests(unittest.TestCase):
    """bootstrap.py must run to completion against the fake device."""

    def test_bootstrap_configures_device(self):
        tmp = tempfile.mkdtemp()
        log = os.path.join(tmp, "adb.log")
        open(log, "w").close()
        env = dict(os.environ, FAKE_ADB_LOG=log, FAKE_ADB_STATE="device")
        proc = subprocess.run(
            [sys.executable, os.path.join(ROOT, "bootstrap.py"),
             "--adb", os.path.join(HERE, "fake_adb.py")],
            cwd=tmp, env=env, capture_output=True, text=True, timeout=120,
        )
        self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
        self.assertTrue(os.path.isfile(os.path.join(tmp, "device-info.txt")))
        with open(log, encoding="utf-8") as fh:
            joined = "\n".join(" ".join(json.loads(line)) for line in fh if line.strip())
        for expected in (
            "stay_on_while_plugged_in 7",
            "locksettings set-disabled true",
            "screen_off_timeout 2147483647",
            "accelerometer_rotation 0",
        ):
            self.assertIn(expected, joined)


class NoDeviceTests(unittest.TestCase):
    def test_unauthorized_is_reported(self):
        tmp = tempfile.mkdtemp()
        log = os.path.join(tmp, "adb.log")
        open(log, "w").close()
        h = ServerHarness(
            ["--adb", os.path.join(HERE, "fake_adb.py")],
            {"FAKE_ADB_LOG": log, "FAKE_ADB_STATE": "unauthorized"},
        )
        try:
            state = h.wait_ready()
            self.assertEqual(state["status"], "unauthorized")
            self.assertIn("Allow USB debugging", state["hint"])
            self.assertFalse(state["ok"])
        finally:
            h.stop()


if __name__ == "__main__":
    unittest.main(verbosity=2)
