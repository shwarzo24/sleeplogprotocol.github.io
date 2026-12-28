# Fatigue log

## Daily use on your Mac
    cd <this folder>
    python3 export_garmin.py --update
    python3 -m http.server 8000 --bind 127.0.0.1
Open http://localhost:8000. **Log** is the daily check-in, **History** has past days, the gear has settings, sync and exports,
**Stats** compares this week with last, charts fatigue and energy, shows the 2 days before each crash, compares fatigue 1 to 3 days after each activity, and has Garmin recovery and activity. Exercise names you save are suggested as tags next time.

If GarminDB is not in the default place, add `--db-dir <folder with the .db files>` and
`--config <folder with GarminConnectConfig.json>`.

Resting HR is exported for days when the watch also recorded sleep. Days with 10 or more hours of wear
but no sleep give a rougher daytime estimate, shown separately. Stress and Body Battery need 6 hours.
On less wear, Garmin's daily figures are misleading (for example exercise heart rate as "resting").

## Run the export automatically
`crontab -e`, then add (use your real paths; `which python3` and `which garmindb_cli.py`):

    0 8 * * * PATH=/folder/with/garmindb_cli:$PATH /path/to/python3 /path/to/export_garmin.py --update >> /tmp/garmin_export.log 2>&1

The Mac must be awake at 8am. macOS blocks scheduled jobs from reading Desktop, Documents and
Downloads, so keep GarminDB and its data outside those folders. Garmin sign-in stays in your own GarminDB config.

## Lab results
The **Labs** tab reads `labs.json` from this folder, or a file you import. Flags are the lab's own; the app does not interpret results.

    {"panels": [{"name": "Panel", "note": "optional", "tests": [{"name": "Test", "unit": "mmol/L", "ref": "1.0-2.0",
      "results": {"2026-01-31": {"value": "2.1", "flag": "H", "ref": "only if this result used another range"}}}]}]}

## Sync between phone and Mac
1. In a new Google Sheet, open Extensions > Apps Script, paste in `google-sheets.gs` and save.
2. Deploy > New deployment > Web app. Execute as: me. Access: anyone. (Requests without the key are refused.)
3. Put the web app address in `SYNC_URL` in `log.js`.
4. Run `setup` in the script editor. The Sheet's **Connect** tab then has the link to open once on each device.

To send Garmin data to the Sheet without opening the app, save the key in `~/.fatigue-log-key`
and add `--sync` to the export command.

## Notes
- This repo is public: never commit garmin.json, labs.json or exported CSVs.
- Entries are saved in the browser first, then synced to a private Google Sheet on devices that have the sync key.
- Never commit the sync key.
- The status can suggest one small increase, but only while "Allow increase suggestions" is ticked (it starts on;
  each device remembers your choice) and every check passes. Missing data counts as a fail. It is a log, not medical advice.
- `node --test` checks the status and activity rules on made-up data.
