"""The nightly log's memory lines."""
import sys

import numpy as np
import pytest

import memory_log

pytestmark = pytest.mark.skipif(sys.platform != "win32", reason="Windows memory counters")


def test_usage_follows_what_this_run_takes_and_gives_back():
    before = memory_log.usage()[0]
    block = np.ones(2 ** 26)                                  # half a GB
    run, most, total, limit = memory_log.usage()
    assert 0.45 < run - before < 0.6 and run <= most and run < total < limit
    del block
    assert memory_log.usage()[0] < run - 0.4 and memory_log.usage()[1] >= most


def test_a_line_names_the_programs_only_when_asked_or_nearly_full(capsys, monkeypatch):
    memory_log.log("at the start", programs=True)
    line, programs = capsys.readouterr().out.splitlines()
    assert line.startswith("Memory at the start: this run ") and "python" in programs and "all of them" in programs
    monkeypatch.setattr(memory_log, "usage", lambda: (1.0, 2.0, 20.0, 50.0))
    memory_log.log("later")
    assert len(capsys.readouterr().out.splitlines()) == 1
    monkeypatch.setattr(memory_log, "usage", lambda: (1.0, 2.0, 45.0, 50.0))
    memory_log.log("later")
    assert "GB by program" in capsys.readouterr().out


def test_a_failed_reading_does_not_stop_the_run(capsys, monkeypatch):
    monkeypatch.setattr(memory_log, "usage", lambda: 1 / 0)
    memory_log.log("at the start")
    assert "memory not read" in capsys.readouterr().out
