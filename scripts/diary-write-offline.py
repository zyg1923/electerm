# -*- coding: utf-8 -*-
"""
离线读写 electerm 运维日报（不启动软件）。

存储位置:
  %APPDATA%\\electerm\\users\\default_user\\electerm.db
  表 localKv，_id = ops-diary-entries
  data 列 JSON: {"value": "<日报数组的 JSON 字符串>"}
  日报本身不加密。

用法（先关掉 electerm，避免被覆盖）:
  # 列出某天
  python scripts/diary-write-offline.py list --date 2026-12-18

  # 新增/覆盖某天正文（同日期有记录则更新 content）
  python scripts/diary-write-offline.py upsert --date 2026-12-18 --content "1. xxx\\n2. yyy"

  # 从文本文件写入正文
  python scripts/diary-write-offline.py upsert --date 2026-12-18 --file path\\to\\day.txt

  # 只导出整表到 json
  python scripts/diary-write-offline.py dump --out temp\\diary-all.json
"""
from __future__ import annotations

import argparse
import json
import os
import random
import string
import sqlite3
import sys
from datetime import datetime

DB_DEFAULT = os.path.join(
    os.environ.get('APPDATA', ''),
    'electerm', 'users', 'default_user', 'electerm.db'
)
KEY = 'ops-diary-entries'


def uid(n: int = 7) -> str:
    alphabet = string.ascii_letters + string.digits
    return ''.join(random.choice(alphabet) for _ in range(n))


def load_entries(db_path: str) -> list:
    conn = sqlite3.connect(db_path)
    try:
        row = conn.execute(
            'SELECT data FROM localKv WHERE _id=?', (KEY,)
        ).fetchone()
    finally:
        conn.close()
    if not row:
        return []
    obj = json.loads(row[0])
    raw = obj.get('value', '[]') if isinstance(obj, dict) else row[0]
    entries = json.loads(raw) if isinstance(raw, str) else raw
    return entries if isinstance(entries, list) else []


def save_entries(db_path: str, entries: list) -> None:
    # 与 electerm localKvSet 一致: data = JSON.stringify({ value: string })
    payload = json.dumps({'value': json.dumps(entries, ensure_ascii=False)}, ensure_ascii=False)
    conn = sqlite3.connect(db_path)
    try:
        conn.execute(
            'INSERT OR REPLACE INTO localKv (_id, data) VALUES (?, ?)',
            (KEY, payload)
        )
        conn.commit()
    finally:
        conn.close()


def make_entry(partial: dict) -> dict:
    now = int(datetime.now().timestamp() * 1000)
    leave = bool(partial.get('leave'))
    overtime = bool(partial.get('overtime'))
    comp_leave = bool(partial.get('compLeave'))
    business_trip = bool(partial.get('businessTrip', True))
    return {
        'id': partial.get('id') or uid(),
        'date': partial['date'],
        'title': str(partial.get('title') or ''),
        'content': str(partial.get('content') or ''),
        'overtime': overtime,
        'overtimeHours': float(partial.get('overtimeHours') or 0) if overtime else 0,
        'leave': leave,
        'leaveHours': float(partial.get('leaveHours') or (8 if leave else 0)),
        'leaveType': str(partial.get('leaveType') or ('事假' if leave else '')),
        'compLeave': comp_leave,
        'compLeaveHours': float(partial.get('compLeaveHours') or 0) if comp_leave else 0,
        'businessTrip': business_trip,
        'projectId': str(partial.get('projectId') or ''),
        'projectName': str(partial.get('projectName') or ''),
        'dutyType': str(partial.get('dutyType') or ('3' if business_trip else '4')),
        'workType': str(partial.get('workType') or '1'),
        'remarks': str(partial.get('remarks') or ''),
        'tomorrowPlan': str(partial.get('tomorrowPlan') or ''),
        'manHour': float(partial.get('manHour') if partial.get('manHour') is not None else 8),
        'remoteDailyId': str(partial.get('remoteDailyId') or ''),
        'transferred': bool(partial.get('transferred') or False),
        'transferredAt': int(partial.get('transferredAt') or 0),
        'syncCheckedAt': int(partial.get('syncCheckedAt') or 0),
        'overtimeProcessId': '',
        'leaveProcessId': '',
        'overtimeApplyStatus': '',
        'leaveApplyStatus': '',
        'createdAt': int(partial.get('createdAt') or now),
        'updatedAt': now,
    }


def cmd_list(args: argparse.Namespace) -> int:
    entries = load_entries(args.db)
    rows = [e for e in entries if not args.date or e.get('date') == args.date]
    rows.sort(key=lambda e: (e.get('date') or '', e.get('updatedAt') or 0))
    print(f'count={len(rows)} db={args.db}')
    for e in rows:
        content = (e.get('content') or '').strip()
        preview = content.replace('\n', ' / ')[:120]
        print(f"- {e.get('date')} id={e.get('id')} project={e.get('projectName') or '-'} transferred={e.get('transferred')}")
        print(f'  {preview}')
    return 0


def cmd_dump(args: argparse.Namespace) -> int:
    entries = load_entries(args.db)
    out = args.out or 'diary-all.json'
    os.makedirs(os.path.dirname(os.path.abspath(out)) or '.', exist_ok=True)
    with open(out, 'w', encoding='utf-8') as f:
        json.dump(entries, f, ensure_ascii=False, indent=2)
    print(f'wrote {len(entries)} entries -> {out}')
    return 0


def cmd_upsert(args: argparse.Namespace) -> int:
    if args.file:
        with open(args.file, encoding='utf-8') as f:
            content = f.read().rstrip('\n')
    else:
        content = (args.content or '').replace('\\n', '\n')
    if not args.date:
        print('需要 --date YYYY-MM-DD', file=sys.stderr)
        return 2
    if content is None or content == '':
        print('需要 --content 或 --file', file=sys.stderr)
        return 2

    entries = load_entries(args.db)
    same = [e for e in entries if e.get('date') == args.date]
    now = int(datetime.now().timestamp() * 1000)

    if same and not args.new:
        # 更新同日最新一条
        target = max(same, key=lambda e: e.get('updatedAt') or 0)
        target['content'] = content
        if args.title is not None:
            target['title'] = args.title
        if args.project_id:
            target['projectId'] = args.project_id
        if args.project_name:
            target['projectName'] = args.project_name
        if args.man_hour is not None:
            target['manHour'] = float(args.man_hour)
        if args.business_trip is not None:
            target['businessTrip'] = args.business_trip == '1'
        target['updatedAt'] = now
        action = 'updated'
        entry_id = target['id']
    else:
        entry = make_entry({
            'date': args.date,
            'content': content,
            'title': args.title or '',
            'projectId': args.project_id or '',
            'projectName': args.project_name or '',
            'manHour': args.man_hour if args.man_hour is not None else 8,
            'businessTrip': args.business_trip != '0',
        })
        entries.insert(0, entry)
        action = 'inserted'
        entry_id = entry['id']

    save_entries(args.db, entries)
    print(f'{action} id={entry_id} date={args.date}')
    return 0


def main() -> int:
    # 控制台尽量显示中文
    try:
        sys.stdout.reconfigure(encoding='utf-8')
        sys.stderr.reconfigure(encoding='utf-8')
    except Exception:
        pass

    p = argparse.ArgumentParser(description='离线读写 electerm 日报')
    p.add_argument('--db', default=DB_DEFAULT, help='electerm.db 路径')
    sub = p.add_subparsers(dest='cmd', required=True)

    p_list = sub.add_parser('list', help='列出日报')
    p_list.add_argument('--date', help='YYYY-MM-DD')
    p_list.set_defaults(func=cmd_list)

    p_dump = sub.add_parser('dump', help='导出全部日报 JSON')
    p_dump.add_argument('--out', default='temp/diary-all.json')
    p_dump.set_defaults(func=cmd_dump)

    p_up = sub.add_parser('upsert', help='新增或更新某天 content')
    p_up.add_argument('--date', required=True)
    p_up.add_argument('--content', help=r'正文，可用 \n 换行')
    p_up.add_argument('--file', help='从文件读正文')
    p_up.add_argument('--title')
    p_up.add_argument('--project-id')
    p_up.add_argument('--project-name')
    p_up.add_argument('--man-hour', type=float)
    p_up.add_argument('--business-trip', choices=['0', '1'], help='1=出差 0=否，默认1')
    p_up.add_argument('--new', action='store_true', help='强制新增一条，不覆盖同日已有')
    p_up.set_defaults(func=cmd_upsert)

    args = p.parse_args()
    if not os.path.isfile(args.db):
        print(f'数据库不存在: {args.db}', file=sys.stderr)
        return 1
    return args.func(args)


if __name__ == '__main__':
    raise SystemExit(main())
