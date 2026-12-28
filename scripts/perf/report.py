"""Print paired measurements as Markdown. Usage: python3 scripts/perf/report.py < samples.jsonl."""

import json
import math
import statistics
import sys


def stats(samples):
    times, cpu, rss = zip(*samples)
    p95 = sorted(times)[math.ceil(len(times) * 0.95) - 1]
    return statistics.median(times), p95, median(cpu), median(rss, 2**20)


def median(values, divisor=1):
    return "-" if None in values else f"{statistics.median(values) / divisor:.1f}"


def report(rows):
    print("| Scale | Case | Pair | Median ms | P95 ms | Speedup | CPU ms | Peak MiB | Out/err bytes | Exit |")
    print("| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |")
    for row in rows:
        reference, *others = row["samples"]
        a = stats(row["samples"][reference])
        for name in others:
            b = stats(row["samples"][name])
            print(f'| {row["scale"]} | {row["case"]} | {reference}/{name} | {a[0]:.2f} → {b[0]:.2f} '
                  f'| {a[1]:.2f} → {b[1]:.2f} | {a[0] / b[0]:.2f}× | {a[2]} → {b[2]} | {a[3]} → {b[3]} '
                  f'| {row["stdout"]}/{row["stderr"]} | {row["exit"]} |')


if __name__ == "__main__":
    report(map(json.loads, sys.stdin))
