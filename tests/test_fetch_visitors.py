"""The daily visitor and app-open counts, against a stand-in for Cloudflare."""

import json
import re
from datetime import datetime, timedelta, timezone

import pytest

from scripts import fetch_visitors


def day(back: int) -> str:
    return (datetime.now(timezone.utc).date() - timedelta(days=back)).isoformat()


class Answer:
    def __init__(self, body):
        self.body = body

    def raise_for_status(self):
        pass

    def json(self):
        return self.body


@pytest.fixture
def cloudflare(monkeypatch, tmp_path):
    """Answers 1000 visitors for yesterday, and 50 opens for any day asked."""
    asked = []
    state = {"asked": asked, "refuse": None, "path": tmp_path / "data" / "visitors.json"}

    def post(url, json, headers, timeout):
        query = json["query"]
        assert query.count("{") == query.count("}")
        if "httpRequests1dGroups" in query:
            zone = {"httpRequests1dGroups": [{"dimensions": {"date": day(1)}, "uniq": {"uniques": 1000}}]}
        else:
            start, end = re.findall(r'datetime_\w+: "([^"]+)"', query)
            assert start.endswith("T00:00:00Z") and end.endswith("T00:00:00Z")
            assert 'clientRequestPath: "/sw.js"' in query
            assert 'clientRequestHTTPHost: "www.fung.es"' in query
            asked.append(start[:10])
            if state["refuse"] == start[:10]:
                return Answer({"data": None, "errors": [{"message": "no access to the path"}]})
            zone = {"httpRequestsAdaptiveGroups": [{"count": 50}] if start[:10] != day(2) else []}
        return Answer({"data": {"viewer": {"zones": [zone]}}, "errors": None})

    monkeypatch.setattr(fetch_visitors.requests, "post", post)
    monkeypatch.setattr(fetch_visitors, "OUTPUT_PATH", state["path"])
    monkeypatch.setenv("CF_API_TOKEN", "secret-token")
    monkeypatch.setenv("CF_ZONE_ID", "zone")
    return state


def saved(cloudflare) -> dict:
    return json.loads(cloudflare["path"].read_text())


def test_first_run_fills_the_last_30_finished_days(cloudflare):
    fetch_visitors.main()
    data = saved(cloudflare)
    assert data["daily"] == {day(1): 1000}
    assert list(data["opens"]) == [day(back) for back in range(30, 0, -1)]
    assert data["opens"][day(1)] == 50
    assert data["opens"][day(2)] == 0  # no requests that day: no group at all


def test_a_day_is_asked_for_once_and_older_days_stay(cloudflare):
    cloudflare["path"].parent.mkdir()
    known = {day(back): 7 for back in (40, *range(30, 1, -1))}
    cloudflare["path"].write_text(json.dumps({"daily": {day(40): 3}, "opens": known}))
    fetch_visitors.main()
    assert cloudflare["asked"] == [day(1)]
    data = saved(cloudflare)
    assert data["daily"] == {day(40): 3, day(1): 1000}
    assert data["opens"] == {**known, day(1): 50}


def test_a_refusal_keeps_the_visitors_and_the_days_already_fetched(cloudflare, capsys):
    cloudflare["refuse"] = day(3)
    fetch_visitors.main()
    data = saved(cloudflare)
    assert data["daily"] == {day(1): 1000}
    assert data["opens"] == {day(2): 0, day(1): 50}
    output = capsys.readouterr().out
    assert "::warning::App opens not fetched" in output
    assert "secret-token" not in output
    # The next run carries on from there.
    cloudflare["refuse"] = None
    fetch_visitors.main()
    assert len(saved(cloudflare)["opens"]) == 30
