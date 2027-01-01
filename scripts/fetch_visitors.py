"""Record daily unique visitors and app opens (Cloudflare) in
public/data/visitors.json.

`daily` maps each UTC date to that day's unique visitors: IP addresses, bots
included. Every run fetches the last 30 finished days and merges them by date,
so a missed night fills itself in on the next run and a day is never cut short.

`opens` maps each date to how often the app was opened: the requests for the
service worker, sw.js, which a browser asks for once each time it loads the app
and a simple bot never does. Not people: three opens a day count three times.
Cloudflare samples these, and a second look gives a slightly different number,
so a day is asked for once and kept.
"""

import json
import os
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import requests

GRAPHQL_URL = "https://api.cloudflare.com/client/v4/graphql/"
OUTPUT_PATH = Path("public/data/visitors.json")
APP_HOST = "www.fung.es"
DAYS = 30


def query_zone(api_token: str, zone_id: str, fields: str) -> dict:
    query = f'query {{ viewer {{ zones(filter: {{ zoneTag: "{zone_id}" }}) {{ {fields} }} }} }}'
    response = requests.post(
        GRAPHQL_URL,
        json={"query": query},
        headers={"Authorization": f"Bearer {api_token}"},
        timeout=60,
    )
    response.raise_for_status()
    body = response.json()
    if body.get("errors"):
        raise RuntimeError(f"Cloudflare API errors: {body['errors']}")
    return body["data"]["viewer"]["zones"][0]


def fetch_daily(api_token: str, zone_id: str) -> dict[str, int]:
    today = datetime.now(timezone.utc).date()
    start = (today - timedelta(days=DAYS)).isoformat()
    end = (today - timedelta(days=1)).isoformat()  # today is not finished
    zone = query_zone(
        api_token,
        zone_id,
        f"""
        httpRequests1dGroups(limit: {DAYS + 1}, orderBy: [date_ASC],
                             filter: {{ date_geq: "{start}", date_leq: "{end}" }}) {{
          dimensions {{ date }}
          uniq {{ uniques }}
        }}""",
    )
    groups = zone["httpRequests1dGroups"]
    return {g["dimensions"]["date"]: g["uniq"]["uniques"] for g in groups}


def fetch_opens(api_token: str, zone_id: str, day: date) -> int:
    # One day per query: Cloudflare limits how long a span these may cover.
    zone = query_zone(
        api_token,
        zone_id,
        f"""
        httpRequestsAdaptiveGroups(limit: 1, filter: {{
          datetime_geq: "{day}T00:00:00Z", datetime_lt: "{day + timedelta(days=1)}T00:00:00Z",
          clientRequestHTTPHost: "{APP_HOST}", clientRequestPath: "/sw.js",
          requestSource: "eyeball" }}) {{ count }}""",
    )
    groups = zone["httpRequestsAdaptiveGroups"]
    return groups[0]["count"] if groups else 0


def add_missing_opens(api_token: str, zone_id: str, known: dict[str, int]) -> dict[str, int]:
    """The known days plus the finished ones of the last 30 not in them yet."""
    opens = dict(known)
    today = datetime.now(timezone.utc).date()
    try:
        # Newest first: a refusal of older days must not cost the recent ones.
        for back in range(1, DAYS + 1):
            day = today - timedelta(days=back)
            if day.isoformat() not in opens:
                opens[day.isoformat()] = fetch_opens(api_token, zone_id, day)
    except Exception as error:  # an extra: it must not stop the visitors or the job
        print(f"::warning::App opens not fetched, the next run tries again: {error}")
    return opens


def merge(current: dict, fetched: dict[str, int], opens: dict[str, int]) -> dict:
    daily = dict(current.get("daily", {}))
    daily.update(fetched)
    return {"daily": dict(sorted(daily.items())), "opens": dict(sorted(opens.items()))}


def main() -> None:
    api_token = os.getenv("CF_API_TOKEN")
    zone_id = os.getenv("CF_ZONE_ID")
    if not api_token or not zone_id:
        raise RuntimeError("CF_API_TOKEN and CF_ZONE_ID must be set")

    fetched = fetch_daily(api_token, zone_id)
    current = json.loads(OUTPUT_PATH.read_text()) if OUTPUT_PATH.exists() else {}
    opens = add_missing_opens(api_token, zone_id, current.get("opens", {}))
    data = merge(current, fetched, opens)
    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT_PATH.write_text(json.dumps(data, indent=2) + "\n")

    last = sorted(fetched)[-1] if fetched else None
    print(f"Fetched {len(fetched)} days; {last}: {fetched.get(last)} unique visitors")
    print(f"App opens on {last}: {opens.get(last, 'unknown')}")


if __name__ == "__main__":
    main()
