#!/usr/bin/env python3
"""Stub collector for the nr-weekly Herdr mod: prints sample data.

Replace it with a real collector that keeps the contract:
  herdr-weekly [--from YYYY-MM-DD --to YYYY-MM-DD] [--tz ZONE] [--refresh]
    (inclusive, in ZONE, herdr's IANA zone, else local time; default: last Monday-Sunday;
     --refresh only from the mod's ↻; an unknown ZONE: exit 2, "unknown time zone" on stderr)
  exit 0 and the week's JSON on stdout, shaped like sample() below; drop "stub".
The mod ignores fields it does not draw; the analysis fields (summary, report, plan,
what_was_done, where_stopped, next_step) and per_day are optional. The full format:
https://github.com/NuclleaR/herdr-mods/blob/main/docs/weekly-data.md
"""
import argparse
import json
from datetime import date, datetime, timedelta


def previous_week():
    monday = date.today() - timedelta(days=date.today().weekday() + 7)
    return monday, monday + timedelta(days=6)


def sample(start, end):
    day = lambda n: (start + timedelta(days=n)).isoformat()
    at = lambda n, hour: f"{day(n)}T{hour:02d}:00:00"
    sessions = [
        {"id": "sample-1", "title": "Export of user reports", "cwd": "/tmp", "days": [day(0), day(2)],
         "last_at": at(2, 18), "agent_ms": 6300000,
         "stopped": {"source": "recap", "text": "Merged. Nothing left."}},
        {"id": "sample-2", "title": "Dashboard prototype", "cwd": "/tmp", "days": [day(3), day(4)],
         "last_at": at(4, 11), "agent_ms": 5800000,
         "stopped": {"source": "recap", "text": "Dropdown fix pushed. Next step: add a reviewer."}},
        {"id": "sample-3", "title": "Tooling questions", "cwd": "/tmp", "days": [day(1)],
         "last_at": at(1, 15), "agent_ms": 2420000},
    ]
    per_day = {}
    for s in sessions:
        for d in s["days"]:
            per_day.setdefault(d, {"sessions": 0, "agent_ms": 0})
            per_day[d]["sessions"] += 1
            per_day[d]["agent_ms"] += s["agent_ms"] // len(s["days"])
    names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
    return {
        "version": 1,
        "stub": True,
        "generated_at": datetime.now().astimezone().isoformat(timespec="seconds"),
        "window": {"from": start.isoformat(), "to": end.isoformat()},
        "summary": "Sample data from the stub script. Replace ~/.local/bin/herdr-weekly with a real collector.",
        "totals": {"sessions": len(sessions), "agent_ms": sum(s["agent_ms"] for s in sessions),
                   "mrs_opened": 2, "mrs_merged": 1, "gitlab_error": None},
        "days": [{"date": day(i), "weekday": names[i], **per_day.get(day(i), {"sessions": 0, "agent_ms": 0})}
                 for i in range(7)],
        "tasks": [
            {"key": "PV-1001", "title": "Export of user reports", "status": "merged",
             "session_ids": ["sample-1"], "mr_refs": ["acme/app!101"],
             "what_was_done": "Report export built and merged.", "next_step": None,
             "resume_session_id": "sample-1"},
            {"key": "dashboard-ui", "title": "Dashboard prototype", "status": "mr_open",
             "session_ids": ["sample-2"], "mr_refs": ["acme/app!104"],
             "what_was_done": "Prototype on mock data.", "next_step": "Add a reviewer."},
            {"key": "other", "title": "Questions, tooling, config", "status": "no_mr",
             "session_ids": ["sample-3"], "mr_refs": []},
        ],
        "sessions": sessions,
        "mrs": [
            {"ref": "acme/app!101", "title": "Export of user reports", "state": "merged",
             "url": "https://git.example.com/acme/app/-/merge_requests/101"},
            {"ref": "acme/app!104", "title": "Dashboard prototype", "state": "opened",
             "url": "https://git.example.com/acme/app/-/merge_requests/104"},
        ],
    }


def main():
    parser = argparse.ArgumentParser(description="Weekly data for the nr-weekly Herdr mod")
    parser.add_argument("--from", dest="start", type=date.fromisoformat)
    parser.add_argument("--to", dest="end", type=date.fromisoformat)
    parser.add_argument("--tz", help="herdr's IANA time zone; the stub ignores it")
    parser.add_argument("--refresh", action="store_true", help="also (re)make the analysis; the stub has none")
    args = parser.parse_args()
    start, end = previous_week()
    print(json.dumps(sample(args.start or start, args.end or end), ensure_ascii=False))


if __name__ == "__main__":
    main()
