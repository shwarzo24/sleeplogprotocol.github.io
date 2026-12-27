#!/usr/bin/env python3
"""Write daily GarminDB data (from 2025 by default) to garmin.json (next to this file).

  python3 export_garmin.py            # export what GarminDB already has
  python3 export_garmin.py --update   # fetch the latest from Garmin first
"""
import argparse, datetime as dt, json, pathlib, shutil, site, sqlite3, subprocess, sys

def rows(db_dir, table, sql, args):
    """Run sql against whichever GarminDB file holds the table."""
    for db in sorted(db_dir.glob("*.db")):
        con = sqlite3.connect(f"{db.as_uri()}?mode=ro", uri=True)
        con.row_factory = sqlite3.Row
        try:
            if con.execute("select 1 from sqlite_master where type='table' and name=?", (table,)).fetchone():
                return [dict(r) for r in con.execute(sql, args)]
        finally:
            con.close()
    print(f"warning: table '{table}' not found, skipping", file=sys.stderr)
    return []

def minutes(t):
    if not t:
        return 0
    h, m, s = str(t).split(":")
    return round(int(h) * 60 + int(m) + float(s) / 60)

def update(config):
    """Fetch the latest from Garmin. Returns False if it failed, so old data can still be exported."""
    user_cli = pathlib.Path(site.getuserbase()) / "bin" / "garmindb_cli.py"
    cli = shutil.which("garmindb_cli.py") or (str(user_cli) if user_cli.exists() else None)
    if not cli:
        print("warning: garmindb_cli.py not found, using existing data", file=sys.stderr)
        return False
    cmd = [sys.executable, cli, "--all", "--download", "--import", "--analyze", "--latest"]
    if config:
        cmd += ["--config", str(pathlib.Path(config).expanduser())]
    if subprocess.run(cmd).returncode:
        print("warning: Garmin update failed, using existing data", file=sys.stderr)
        return False
    return True

def main():
    p = argparse.ArgumentParser()
    p.add_argument("--db-dir", default=str(pathlib.Path.home() / "HealthData" / "DBs"))
    p.add_argument("--out", default=str(pathlib.Path(__file__).with_name("garmin.json")))
    p.add_argument("--update", action="store_true")
    p.add_argument("--config", help="folder holding GarminConnectConfig.json, if not ~/.GarminDb")
    p.add_argument("--since", default="2025-01-01", help="first day to export, YYYY-MM-DD")
    a = p.parse_args()
    updated = update(a.config) if a.update else True
    db_dir = pathlib.Path(a.db_dir).expanduser().resolve()
    if not db_dir.is_dir():
        sys.exit(f"No GarminDB folder at {db_dir}. Pass --db-dir.")
    since = dt.date.fromisoformat(a.since).isoformat()
    days = {}
    def day(value):
        return days.setdefault(str(value)[:10], {"activities": []})

    def put(value, **fields):
        fields = {k: v for k, v in fields.items() if v is not None}
        if fields:
            day(value).update(fields)

    for r in rows(db_dir, "daily_summary", "select day, stress_avg, steps, bb_max from daily_summary where day>=?", (since,)):
        stress = r["stress_avg"] if (r["stress_avg"] or -1) >= 0 else None  # Garmin uses negatives for "no reading"
        put(r["day"], stress=stress, steps=r["steps"], bodyBattery=r["bb_max"])
    slept = set()
    for r in rows(db_dir, "sleep", "select day, total_sleep from sleep where day>=?", (since,)):
        m = minutes(r["total_sleep"])
        if m:
            slept.add(str(r["day"])[:10])
            put(r["day"], sleepHours=round(m / 60, 1))
    # If the watch was only worn for exercise, Garmin's "resting" HR is really exercise HR
    # (up to 180). Only trust it on days when the watch also recorded sleep.
    skipped = 0
    for r in rows(db_dir, "resting_hr", "select day, resting_heart_rate v from resting_hr where day>=?", (since,)):
        if r["v"] and str(r["day"])[:10] in slept:
            put(r["day"], rhr=round(r["v"]))
        elif r["v"]:
            skipped += 1
    if skipped:
        print(f"note: ignored resting HR on {skipped} days with no sleep recorded (watch not worn overnight)", file=sys.stderr)
    for r in rows(db_dir, "hrv", "select day, last_night_avg v, baseline_low low from hrv where day>=?", (since,)):
        put(r["day"], hrv=r["v"], hrvLow=r["low"])
    for r in rows(db_dir, "activities", "select start_time, sport, elapsed_time, avg_hr, training_load from activities where start_time>=? order by start_time", (since,)):
        day(r["start_time"])["activities"].append(
            {"sport": r["sport"], "minutes": minutes(r["elapsed_time"]), "avgHr": r["avg_hr"], "load": r["training_load"]})

    if not days:
        sys.exit(f"No data since {since}. Run with --update, or check --db-dir.")
    pathlib.Path(a.out).write_text(json.dumps({"exported": dt.datetime.now().isoformat(timespec="minutes"), "days": days}))
    print(f"Wrote {len(days)} days (latest {max(days)}) to {a.out}")
    if not updated:
        sys.exit(1)

if __name__ == "__main__":
    main()
