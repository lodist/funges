from scripts import fetch_visitors


def test_a_new_fetch_overwrites_days_it_covers_and_keeps_older_ones():
    current = {"daily": {"2026-11-01": 300, "2026-12-01": 5}, "count": 22886}
    fetched = {"2026-12-01": 1154, "2026-12-02": 1129}

    assert fetch_visitors.merge(current, fetched) == {
        "daily": {"2026-11-01": 300, "2026-12-01": 1154, "2026-12-02": 1129}
    }


def test_fetch_reads_one_count_per_date(monkeypatch):
    class Response:
        def raise_for_status(self):
            pass

        def json(self):
            groups = [
                {"dimensions": {"date": "2026-12-17"}, "uniq": {"uniques": 1592}},
                {"dimensions": {"date": "2026-12-18"}, "uniq": {"uniques": 937}},
            ]
            return {"data": {"viewer": {"zones": [{"httpRequests1dGroups": groups}]}}}

    monkeypatch.setattr(fetch_visitors.requests, "post", lambda *a, **k: Response())

    assert fetch_visitors.fetch_daily("token", "zone") == {
        "2026-12-17": 1592,
        "2026-12-18": 937,
    }
