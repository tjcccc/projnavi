"""Generate the complete comparison tables, compatibility matrix and compact guide plot."""

import json
import math
import statistics as stats
import sys
from pathlib import Path

KEYS = ["original", "optimized", "rust", "blood"]
NAMES = ["Original TS", "Optimized TS", "Rust", "Blood"]
RAW, OUT = map(Path, sys.argv[1:])


def load(name):
    return [json.loads(line) for line in (RAW / (name + ".jsonl")).read_text().splitlines()]


def table(columns, rows):
    def line(items):
        return "| " + " | ".join(map(str, items)) + " |"

    return "\n".join([line(columns), line(["---"] * len(columns)), *map(line, rows)])


def label(row):
    return "marifold" if row["scale"] == "real" else f"{row['scale']:,}"


def metrics(values):
    wall, cpu, rss = zip(*values)
    return [
        stats.median(wall),
        sorted(wall)[math.ceil(len(wall) * 0.95) - 1],
        stats.median(cpu),
        stats.median(rss) / 2**20,
    ]


def timing(rows):
    parts = [
        "# Process measurements",
        "The [report](README.md) describes fixture states and sampling. Each cell follows the column heading. RSS is the median of process peaks. Ratios use median elapsed time, with values above one favoring the denominator. With three or ten samples, P95 is the largest observation.",
    ]
    data = [[metrics(row["samples"][key]) for key in KEYS] for row in rows]
    for i, title in enumerate(
        [
            "Median elapsed time (ms)",
            "P95 elapsed time (ms)",
            "Median CPU time (ms)",
            "Peak RSS (MiB)",
            "Median speedups",
        ]
    ):
        records = []
        for row, numbers in zip(rows, data):
            values = (
                [v[i] for v in numbers]
                if i < 4
                else [numbers[a][0] / numbers[b][0] for a, b in ((0, 1), (1, 2), (1, 3), (3, 2))]
            )
            records.append(
                [label(row), row["case"], len(row["samples"]["rust"]), *(f"{x:.2f}" for x in values)]
            )
        columns = (
            NAMES
            if i < 4
            else ["Original / optimized", "Optimized / Rust", "Optimized / Blood", "Blood / Rust"]
        )
        parts += ["## " + title, table(["Scale", "Scenario", "n", *columns], records)]
    (OUT / "measurements.md").write_text("\n\n".join(parts) + "\n")


def chart(rows):
    colors = ["#657791", "#1450a3", "#993e21", "#007367"]
    svg = [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 630" role="img" aria-labelledby="title">',
        '<title id="title">Median guide latency in milliseconds with independent scales per group</title>',
        '<rect width="800" height="630" fill="#f8fafc"/>',
        '<g font-family="system-ui,sans-serif" fill="#16263f">',
        '<text x="25" y="37" font-size="23" font-weight="700">Time to a guide response</text>',
        '<text x="25" y="63" font-size="15">Median milliseconds · bars scaled separately within each repository</text>',
    ]
    for i, name in enumerate(NAMES):
        x = 25 + i * 184
        svg += [
            f'<rect x="{x}" y="82" width="14" height="14" fill="{colors[i]}"/>',
            f'<text x="{x + 22}" y="95" font-size="15">{name}</text>',
        ]
    for j, row in enumerate(r for r in rows if r["case"] == "guide"):
        y = 120 + 100 * j
        times = [metrics(row["samples"][key])[0] for key in KEYS]
        svg += [
            f'<path d="M25 {y - 8}H775" stroke="#dce3ec"/>',
            f'<text x="25" y="{y + 35}" font-size="17" font-weight="600">{label(row)}</text>',
            f'<text x="25" y="{y + 55}" font-size="13">{row["indexed"]:,} indexed</text>',
        ]
        for i, x in enumerate(times):
            width = 500 * x / max(times)
            pos = y + 21 * i
            svg += [
                f'<rect x="165" y="{pos}" width="{width:.2f}" height="14" fill="{colors[i]}"/>',
                f'<text x="{174 + width:.2f}" y="{pos + 12}" font-size="14">{x:,.2f}</text>',
            ]
    (OUT / "guide.svg").write_text("\n".join([*svg, "</g></svg>"]) + "\n")


def compatibility(probes):
    def status(o):
        if not o.get("stable", True):
            return "unstable"
        return "match" if o["equal"] else "diff"

    counts = [sum(status(row[k]) == "match" for row in probes) for k in KEYS[1:]]
    parts = [
        "# Independent checks",
        "The original TypeScript checkpoint is the comparison target. A match means equal process output, status and normalized file contents. A difference can be as small as an error message. See the [findings](README.md) for impact and the [probe records](../../../scripts/perf/results/phase3/probes.jsonl) for details.",
        table(
            ["Probe", *NAMES[1:]],
            [[row["case"], *(status(row[k]) for k in KEYS[1:])] for row in probes]
            + [["Matches", *counts]],
        ),
    ]
    (OUT / "compatibility.md").write_text("\n\n".join(parts) + "\n")


rows = load("samples")
assert len(rows) == 45 and len({(r["scale"], r["case"]) for r in rows}) == 45
assert all(len(xs) == len(row["order"]) - 1 for row in rows for xs in row["samples"].values())
timing(rows)
chart(rows)
compatibility(load("probes"))
