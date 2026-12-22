#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
serve_jobs.py — یک «گرهٔ پردازشی» ساده که روی گوشی (Termux) اجرا می‌شود.

ایده: گوشی اندروید یک پردازندهٔ ARM64 با چند هسته است. اگر رویش پایتون اجرا شود،
می‌تواند کارهای سنگین را از راه دور تحویل بگیرد و نتیجه را برگرداند — دقیقاً همان
چیزی که برای «استفاده از CPU گوشی در یک پروژه» لازم است.

پروتکل: TCP، هر خط یک JSON:
    {"job": "primes", "n": 500000}      →  {"ok": true, "result": 41538, "ms": 312}
    {"job": "sha256", "mb": 32}         →  {"ok": true, "result": "<hex>", "ms": 210}
    {"job": "bench"}                    →  {"ok": true, "result": {...}}
    {"job": "ping"}                     →  {"ok": true, "result": "pong"}

اجرا روی گوشی:
    python serve_jobs.py --port 7000 --workers 4
اجرا برای تست روی هر ماشینی (بدون گوشی) هم همین است.

کلاینت نمونه: hosts/send_job.py
"""

from __future__ import annotations

import argparse
import hashlib
import json
import multiprocessing as mp
import os
import platform
import socket
import socketserver
import time

# --------------------------------------------------------------------------- #
#  jobs (they run inside the worker processes)
# --------------------------------------------------------------------------- #


def job_primes(n: int) -> int:
    """تعداد اعداد اول کوچک‌تر از n — بار محاسباتی خالص، خوب برای سنجش CPU."""
    n = int(n)
    if n < 3:
        return 0
    sieve = bytearray([1]) * n
    sieve[0:2] = b"\x00\x00"
    for i in range(2, int(n ** 0.5) + 1):
        if sieve[i]:
            sieve[i * i : n : i] = bytearray(len(range(i * i, n, i)))
    return sum(sieve)


def job_sha256(mb: int) -> str:
    """هش کردن چند مگابایت داده (مصرف حافظه + CPU به‌صورت پشت‌سرهم)."""
    block = bytes(range(256)) * 4096  # 1 MiB
    h = hashlib.sha256()
    for _ in range(int(mb)):
        h.update(block)
    return h.hexdigest()


def job_matmul(n: int) -> float:
    """ضرب ماتریس خالص پایتون (بدون numpy) — بدترین حالت، فقط برای مقایسه."""
    n = max(2, min(120, int(n)))
    a = [[(i + j) % 7 for j in range(n)] for i in range(n)]
    b = [[(i * j) % 5 for j in range(n)] for i in range(n)]
    out = 0.0
    for i in range(n):
        ai = a[i]
        for k in range(n):
            aik = ai[k]
            if aik:
                bk = b[k]
                for j in range(n):
                    out += aik * bk[j]
    return out


def job_sleep(seconds: float) -> str:
    """برای تست اتصال/زمان‌بندی، نه پردازش."""
    time.sleep(min(30.0, max(0.0, float(seconds))))
    return "slept"


JOBS = {
    "primes": ("n", job_primes),
    "sha256": ("mb", job_sha256),
    "matmul": ("n", job_matmul),
    "sleep": ("seconds", job_sleep),
}


def run_job(kind: str, arg):
    fn = JOBS[kind][1]
    return fn(arg)


# --------------------------------------------------------------------------- #
#  server
# --------------------------------------------------------------------------- #


class JobServer(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True
    pool = None  # multiprocessing.Pool, set in main()


class Handler(socketserver.StreamRequestHandler):
    def handle(self) -> None:
        peer = f"{self.client_address[0]}:{self.client_address[1]}"
        print(f"[jobs] connect {peer}", flush=True)
        try:
            for raw in self.rfile:
                line = raw.decode("utf-8", "replace").strip()
                if not line:
                    continue
                started = time.time()
                try:
                    req = json.loads(line)
                except Exception:
                    self._reply({"ok": False, "error": "bad json"})
                    continue
                kind = str(req.get("job", ""))
                if kind == "ping":
                    self._reply({"ok": True, "result": "pong", "ms": 0})
                    continue
                if kind == "bench":
                    self._reply({"ok": True, "result": self._bench()})
                    continue
                if kind == "info":
                    self._reply({"ok": True, "result": self._info()})
                    continue
                if kind not in JOBS:
                    self._reply({"ok": False, "error": f"unknown job '{kind}'",
                                 "known": sorted(list(JOBS) + ["ping", "bench", "info"])})
                    continue
                arg_name = JOBS[kind][0]
                arg = req.get(arg_name, 10)
                try:
                    result = self.server.pool.apply(run_job, (kind, arg))
                    self._reply({"ok": True, "result": result,
                                 "ms": int((time.time() - started) * 1000)})
                except Exception as exc:  # noqa: BLE001
                    self._reply({"ok": False, "error": f"{type(exc).__name__}: {exc}"})
        except (ConnectionResetError, BrokenPipeError):
            pass
        finally:
            print(f"[jobs] bye {peer}", flush=True)

    def _reply(self, payload: dict) -> None:
        try:
            self.wfile.write((json.dumps(payload, ensure_ascii=False) + "\n").encode())
            self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError):
            pass

    @staticmethod
    def _info() -> dict:
        return {
            "machine": platform.machine(),
            "python": platform.python_version(),
            "system": platform.system(),
            "cpus": os.cpu_count(),
            "hostname": socket.gethostname(),
        }

    @staticmethod
    def _bench() -> dict:
        """یک عدد قابل مقایسه: شمارش اعداد اول زیر ۵ میلیون چقدر طول می‌کشد.

        (غربال با اسلایس‌های bytearray انجام می‌شود، یعنی کار در C است و
        نتیجه بیشتر نرخ حافظه/هسته را نشان می‌دهد تا سرعت مفسر پایتون.)
        """
        t0 = time.time()
        count = job_primes(5_000_000)
        dt = time.time() - t0
        return {"primes_below_5m": count, "seconds": round(dt, 3),
                "score": round(5_000_000 / dt / 1e6, 2)}  # میلیون عدد در ثانیه


def serve(port: int, bind: str, workers: int) -> None:
    srv = JobServer((bind, port), Handler)
    srv.pool = mp.Pool(processes=workers)
    print(f"[jobs] listening on {bind}:{port}  workers={workers}  cpus={os.cpu_count()}", flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("[jobs] stopping", flush=True)
    finally:
        srv.pool.terminate()
        srv.server_close()


def main() -> int:
    ap = argparse.ArgumentParser(description="CPU job server for a phone / any machine")
    ap.add_argument("--port", type=int, default=7000)
    ap.add_argument("--bind", default="0.0.0.0")
    ap.add_argument("--workers", type=int, default=max(1, (os.cpu_count() or 4) - 1))
    ap.add_argument("--bench", action="store_true", help="only run the benchmark and exit")
    args = ap.parse_args()

    if args.bench:
        t0 = time.time()
        count = job_primes(5_000_000)
        dt = time.time() - t0
        print(json.dumps({"primes_below_5m": count, "seconds": round(dt, 4),
                          "cpus": os.cpu_count(), "machine": platform.machine()}))
        return 0

    serve(args.port, args.bind, args.workers)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
