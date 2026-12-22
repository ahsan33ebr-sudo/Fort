#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
send_job.py — کلاینتِ گرهٔ پردازشی (روی کامپیوتر یا هر دستگاه دیگری).

نمونه‌ها:
    python send_job.py --host 127.0.0.1 info
    python send_job.py --host 127.0.0.1 bench
    python send_job.py --host 127.0.0.1 primes --n 2000000
    python send_job.py --host 127.0.0.1 sha256 --mb 64
    python send_job.py --host 127.0.0.1 stress --count 8     # ۸ کار هم‌زمان

این فایل هم به‌عنوان کتابخانه قابل استفاده است:

    from send_job import submit
    print(submit("127.0.0.1", 7000, {"job": "primes", "n": 100000}))
"""

from __future__ import annotations

import argparse
import json
import socket
import sys
import threading
import time


def submit(host: str, port: int, payload: dict, timeout: float = 600.0) -> dict:
    with socket.create_connection((host, port), timeout=10) as sock:
        sock.settimeout(timeout)
        sock.sendall((json.dumps(payload) + "\n").encode())
        buf = b""
        while not buf.endswith(b"\n"):
            chunk = sock.recv(65536)
            if not chunk:
                break
            buf += chunk
    return json.loads(buf.decode() or "{}")


def main() -> int:
    ap = argparse.ArgumentParser(description="Send a job to serve_jobs.py")
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=7000)
    ap.add_argument("--count", type=int, default=8, help="for 'stress'")
    ap.add_argument("--n", type=int, default=500_000)
    ap.add_argument("--mb", type=int, default=32)
    ap.add_argument("command", choices=["info", "bench", "ping", "primes", "sha256", "matmul", "stress"])
    args = ap.parse_args()

    if args.command == "stress":
        results: list[dict] = []
        lock = threading.Lock()

        def one(i: int) -> None:
            r = submit(args.host, args.port, {"job": "primes", "n": args.n})
            with lock:
                results.append(r)

        t0 = time.time()
        threads = [threading.Thread(target=one, args=(i,)) for i in range(args.count)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        dt = time.time() - t0
        ok = sum(1 for r in results if r.get("ok"))
        print(f"{ok}/{len(results)} ok in {dt:.2f}s  ({dt / max(1, ok):.2f}s per job)")
        print(f"throughput: {ok / dt:.2f} jobs/s")
        return 0 if ok == len(results) else 1

    payload = {"job": args.command}
    if args.command == "primes":
        payload["n"] = args.n
    if args.command == "sha256":
        payload["mb"] = args.mb
    if args.command == "matmul":
        payload["n"] = min(args.n, 120)

    t0 = time.time()
    result = submit(args.host, args.port, payload)
    dt = time.time() - t0
    print(json.dumps(result, ensure_ascii=False, indent=2))
    print(f"# round-trip {dt * 1000:.0f} ms", file=sys.stderr)
    return 0 if result.get("ok") else 1


if __name__ == "__main__":
    raise SystemExit(main())
