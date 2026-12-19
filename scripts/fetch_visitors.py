"""Record daily unique visitors (Cloudflare) in public/data/visitors.json.

The file maps each UTC date to that day's unique visitors. Every run fetches
the last 30 finished days and merges them by date, so a missed night fills
itself in on the next run and a day is never cut short.
"""

import json
import os
from datetime import datetime, timedelta, timezone
from pathlib import Path

import requests

GRAPHQL_URL = "https://api.cloudflare.com/client/v4/graphql/"
OUTPUT_PATH = Path("public/data/visitors.json")
DAYS = 30


def fetch_daily(api_token: str, zone_id: str) -> dict[str, int]:
    today = datetime.now(timezone.utc).date()
    start = (today - timedelta(days=DAYS)).isoformat()
    end = (today - timedelta(days=1)).isoformat()  # today is not finished
    query = f"""
    query {{
      viewer {{
        zones(filter: {{ zoneTag: "{zone_id}" }}) {{
          httpRequests1dGroups(limit: {DAYS + 1}, orderBy: [date_ASC],
                               filter: {{ date_geq: "{start}", date_leq: "{end}" }}) {{
            dimensions {{ date }}
            uniq {{ uniques }}
          }}
        }}
      }}
    }}"""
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
    groups = body["data"]["viewer"]["zones"][0]["httpRequests1dGroups"]
    return {g["dimensions"]["date"]: g["uniq"]["uniques"] for g in groups}


def merge(current: dict, fetched: dict[str, int]) -> dict:
    daily = dict(current.get("daily", {}))
    daily.update(fetched)
    return {"daily": dict(sorted(daily.items()))}


def main() -> None:
    api_token = os.getenv("CF_API_TOKEN")
    zone_id = os.getenv("CF_ZONE_ID")
    if not api_token or not zone_id:
        raise RuntimeError("CF_API_TOKEN and CF_ZONE_ID must be set")

    fetched = fetch_daily(api_token, zone_id)
    current = json.loads(OUTPUT_PATH.read_text()) if OUTPUT_PATH.exists() else {}
    data = merge(current, fetched)
    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT_PATH.write_text(json.dumps(data, indent=2) + "\n")

    last = sorted(fetched)[-1] if fetched else None
    print(f"Fetched {len(fetched)} days; {last}: {fetched.get(last)} unique visitors")


if __name__ == "__main__":
    main()
