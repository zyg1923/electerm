# -*- coding: utf-8 -*-
"""Export and summarize ops diary entries 2026-11-13 .. today."""
import json
import os
import re
import sqlite3
from collections import OrderedDict
from datetime import date

FROM = "2026-11-13"
TO = date.today().isoformat()  # e.g. 2026-11-20
KEY = "ops-diary-entries"
DBS = [
    r"C:\Users\asus\AppData\Roaming\electerm\users\default_user\electerm.db",
    r"F:\job\peoject\practice\electerm\dist\win-unpacked\electerm\users\default_user\electerm.db",
]
OUT_DIR = r"F:\wrap\temp\Desktop"
OUT_JSON = os.path.join(OUT_DIR, "_diary_raw_1113_today.json")
OUT_SUM = os.path.join(OUT_DIR, "_diary_summary_1113_today.txt")
OUT_MD = os.path.join(OUT_DIR, "_diary_summary_1113_today.md")


def load_entries():
    last_err = None
    for path in DBS:
        if not os.path.exists(path):
            continue
        try:
            con = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
            cur = con.cursor()
            row = cur.execute(
                "SELECT data FROM localKv WHERE _id=?", (KEY,)
            ).fetchone()
            con.close()
            if not row:
                last_err = f"no key in {path}"
                continue
            raw = row[0]
            # localKv value may be JSON string of the array, or wrapped
            if isinstance(raw, bytes):
                raw = raw.decode("utf-8", "replace")
            data = json.loads(raw)
            # sometimes stored as {"value": "..."} or double-encoded
            if isinstance(data, dict) and "value" in data:
                v = data["value"]
                data = json.loads(v) if isinstance(v, str) else v
            if isinstance(data, str):
                data = json.loads(data)
            if not isinstance(data, list):
                last_err = f"not list in {path}: {type(data)}"
                continue
            return data, path
        except Exception as e:
            last_err = f"{path}: {e}"
    raise SystemExit(f"failed to load diary: {last_err}")


def norm_line(s):
    s = (s or "").strip()
    s = re.sub(r"^[\s]*\d+[\.\)、]\s*", "", s)
    s = re.sub(r"\s+", " ", s)
    return s.strip()


def split_items(text):
    if not text:
        return []
    text = str(text).replace("\r\n", "\n").replace("\r", "\n")
    parts = []
    # split by numbered lines or newlines
    for block in re.split(r"\n+", text):
        block = block.strip()
        if not block:
            continue
        # further split "1.a 2.b" on same line if clear numbering
        chunks = re.split(r"(?:(?<=\s)|^)(?=\d+[\.\)、]\s*)", block)
        for c in chunks:
            c = norm_line(c)
            if c:
                parts.append(c)
    return parts


def entry_texts(e):
    fields = []
    for k in (
        "content", "text", "body", "workContent", "summary",
        "remark", "note", "title", "desc", "description",
    ):
        if e.get(k):
            fields.append(str(e.get(k)))
    # common ops diary shape
    for k in ("morning", "afternoon", "evening", "items", "logs"):
        v = e.get(k)
        if isinstance(v, list):
            for it in v:
                if isinstance(it, dict):
                    fields.append(it.get("text") or it.get("content") or json.dumps(it, ensure_ascii=False))
                else:
                    fields.append(str(it))
        elif v:
            fields.append(str(v))
    return fields


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    entries, src = load_entries()
    scoped = []
    for e in entries:
        dk = str(e.get("date") or e.get("dateKey") or "")[:10]
        if FROM <= dk <= TO:
            scoped.append(e)

    scoped.sort(key=lambda x: str(x.get("date") or ""))

    # dump raw for inspection
    with open(OUT_JSON, "w", encoding="utf-8") as f:
        json.dump(
            {"source": src, "from": FROM, "to": TO, "count": len(scoped), "entries": scoped},
            f,
            ensure_ascii=False,
            indent=2,
        )

    # per-day + merge
    by_day = OrderedDict()
    all_items = []
    for e in sorted(scoped, key=lambda x: str(x.get("date") or "")):
        dk = str(e.get("date") or "")[:10]
        texts = entry_texts(e)
        items = []
        for t in texts:
            items.extend(split_items(t))
        # also dump full entry keys if no text found
        if not items:
            # fallback: stringify interesting fields
            skip = {"id", "updatedAt", "createdAt", "transferred", "_persistFailed"}
            blob = {k: v for k, v in e.items() if k not in skip and v not in (None, "", [], {})}
            items = [json.dumps(blob, ensure_ascii=False)]
        by_day.setdefault(dk, [])
        by_day[dk].extend(items)
        all_items.extend(items)

    # merge similar: exact after norm, and soft dedupe
    merged = OrderedDict()
    for it in all_items:
        key = norm_line(it).lower()
        # collapse trivial punctuation diffs
        key = re.sub(r"[，。；;、\s]+", "", key)
        if not key:
            continue
        if key not in merged:
            merged[key] = it
        else:
            # keep longer wording
            if len(it) > len(merged[key]):
                merged[key] = it

    lines = []
    lines.append(f"日报汇总 {FROM} ~ {TO}")
    lines.append(f"来源库: {src}")
    lines.append(f"原始条目数: {len(scoped)}  合并后条数: {len(merged)}")
    lines.append("")
    lines.append("======== 合并汇总 ========")
    for i, it in enumerate(merged.values(), 1):
        lines.append(f"{i}. {it}")
    lines.append("")
    lines.append("======== 按日明细 ========")
    for dk, items in by_day.items():
        lines.append(f"\n[{dk}]")
        # dedupe within day
        seen = set()
        n = 0
        for it in items:
            k = re.sub(r"[，。；;、\s]+", "", norm_line(it).lower())
            if k in seen:
                continue
            seen.add(k)
            n += 1
            lines.append(f"  {n}. {it}")

    text = "\n".join(lines) + "\n"
    with open(OUT_SUM, "w", encoding="utf-8") as f:
        f.write(text)
    with open(OUT_MD, "w", encoding="utf-8") as f:
        f.write(text)
    print(text)
    print("WROTE", OUT_SUM)


if __name__ == "__main__":
    main()
