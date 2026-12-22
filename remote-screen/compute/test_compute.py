#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""تست‌های گرهٔ پردازشی —  python3 test_compute.py"""

import hashlib
import json
import os
import socket
import subprocess
import sys
import time
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "hosts"))

import serve_jobs  # noqa: E402
from send_job import submit  # noqa: E402


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class JobTests(unittest.TestCase):
    def test_primes(self):
        self.assertEqual(serve_jobs.job_primes(2), 0)
        self.assertEqual(serve_jobs.job_primes(10), 4)  # 2,3,5,7
        self.assertEqual(serve_jobs.job_primes(300_000), 25997)

    def test_sha256_matches_hashlib(self):
        expected = hashlib.sha256(bytes(range(256)) * 4096 * 3).hexdigest()
        self.assertEqual(serve_jobs.job_sha256(3), expected)

    def test_matmul_is_deterministic(self):
        self.assertEqual(serve_jobs.job_matmul(8), serve_jobs.job_matmul(8))

    def test_registry(self):
        for name, (arg_name, fn) in serve_jobs.JOBS.items():
            self.assertTrue(callable(fn), name)
            self.assertIsInstance(arg_name, str)


class ServerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.port = free_port()
        cls.proc = subprocess.Popen(
            [sys.executable, os.path.join(HERE, "serve_jobs.py"),
             "--port", str(cls.port), "--bind", "127.0.0.1", "--workers", "2"],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        deadline = time.time() + 20
        while time.time() < deadline:
            try:
                with socket.create_connection(("127.0.0.1", cls.port), timeout=0.5):
                    return
            except OSError:
                time.sleep(0.1)
        raise AssertionError("job server did not start")

    @classmethod
    def tearDownClass(cls):
        cls.proc.terminate()
        try:
            cls.proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            cls.proc.kill()

    def test_ping_and_info(self):
        self.assertEqual(submit("127.0.0.1", self.port, {"job": "ping"})["result"], "pong")
        info = submit("127.0.0.1", self.port, {"job": "info"})["result"]
        self.assertEqual(info["machine"], serve_jobs.platform.machine())
        self.assertGreaterEqual(info["cpus"], 1)

    def test_real_job(self):
        res = submit("127.0.0.1", self.port, {"job": "primes", "n": 300_000})
        self.assertTrue(res["ok"])
        self.assertEqual(res["result"], 25997)
        self.assertIn("ms", res)

    def test_unknown_job_is_rejected(self):
        res = submit("127.0.0.1", self.port, {"job": "rm-rf"})
        self.assertFalse(res["ok"])
        self.assertIn("unknown job", res["error"])

    def test_many_jobs_in_parallel(self):
        results = [
            submit("127.0.0.1", self.port, {"job": "primes", "n": 200_000})
            for _ in range(5)
        ]
        self.assertTrue(all(r["ok"] for r in results))
        self.assertEqual({r["result"] for r in results}, {17984})

    def test_bench(self):
        res = submit("127.0.0.1", self.port, {"job": "bench"})["result"]
        self.assertEqual(res["primes_below_5m"], 348513)
        self.assertGreater(res["score"], 0)


if __name__ == "__main__":
    unittest.main(verbosity=2)
