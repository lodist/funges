"""Each region's days: its master holds the newest ones, and every finished week before them has a file of its own,
`<R>_weather_data/<its Monday>.parquet` beside `<R>_weather_data.parquet`, that no later run changes.

The nightly used to download, rewrite and upload every day since April 2026 in every region: 3.8 GB on 29 Dec 2026,
growing by 38 MB a night, for the 42 days it reads.
"""
from __future__ import annotations

import os
import re
from pathlib import Path

import pandas as pd
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq

import r2

# The master keeps the week holding the day this many days ago, and all after it. ERA5's measured rain comes up to
# 13 days late (era5_rain: OLDEST_DAY, LOOKBACK, a UTC day), and the 03:15 upload reads 14 days back.
KEEP_DAYS = 16
WEEK = pd.Timedelta(days=7)
# The finished weeks are kept on this machine too, beside the masters the upload job keeps.
COPIES = Path(__file__).resolve().parents[2] / "backups" / "masters"


def _remote(path):
    return str(path).startswith(("http://", "https://"))


def _folder(master):
    return str(master).removesuffix(".parquet")


def monday(day):
    day = pd.Timestamp(day).normalize()
    return day - pd.Timedelta(days=day.weekday())


def first_kept(today):
    """The first day the master keeps on `today`, a Monday."""
    return monday(pd.Timestamp(today) - pd.Timedelta(days=KEEP_DAYS))


def _days(table):
    return pc.cast(table["Date"], pa.timestamp("ns"))


def _span(parquet, group):
    """First and last day of a row group."""
    stats = parquet.metadata.row_group(group).column(parquet.schema_arrow.get_field_index("Date")).statistics
    if stats is None or not stats.has_min_max:
        ends = pc.min_max(_days(parquet.read_row_group(group, columns=["Date"]))).as_py()
        return pd.Timestamp(ends["min"]), pd.Timestamp(ends["max"])
    return pd.Timestamp(stats.min), pd.Timestamp(stats.max)


def first_day(parquet):
    return min((_span(parquet, group)[0] for group in range(parquet.num_row_groups)), default=pd.Timestamp.max)


def weeks(master):
    """{Monday: its file} of the finished weeks, oldest first."""
    if _remote(master):
        pages = r2.client().get_paginator("list_objects_v2").paginate(
            Bucket=os.environ["R2_BUCKET_NAME"], Prefix=r2.key(_folder(master)) + "/")
        names = [Path(item["Key"]).name for page in pages for item in page.get("Contents", [])]
    else:
        names = [path.name for path in Path(_folder(master)).glob("*.parquet")]
    return {pd.Timestamp(name[:10]): f"{_folder(master)}/{name}" for name in sorted(names)
            if re.fullmatch(r"\d{4}-\d\d-\d\d\.parquet", name)}


def parts(master, since=None, local=None):
    """The region's days from `since` on (all without it) as open parquet files, oldest first: the finished weeks,
    then the master, read from `local` where a copy of it is at hand. A file on R2 is read in place, only the
    columns asked for. No day comes twice: a week the master still holds, after a night that stopped between
    writing the two, is read from the master."""
    def opened(path):
        return pq.ParquetFile(r2.open_file(path), pre_buffer=True) if _remote(path) else pq.ParquetFile(path)

    newest = opened(local or master)
    first = first_day(newest).normalize()
    since = pd.Timestamp.min if since is None else pd.Timestamp(since)
    return [opened(path) for start, path in weeks(master).items()
            if since < start + WEEK <= first] + [newest]


def _week(parquet, start):
    """The rows of the week from `start`, sorted by place: a place's own columns then repeat, a third smaller."""
    pieces = []
    for group in range(parquet.num_row_groups):
        first, last = _span(parquet, group)
        if first < start + WEEK and last >= start:
            for batch in parquet.iter_batches(row_groups=[group], batch_size=131_072):
                table = pa.Table.from_batches([batch])
                days = _days(table)
                pieces.append(table.filter(pc.and_(pc.greater_equal(days, pa.scalar(start.to_datetime64())),
                                                   pc.less(days, pa.scalar((start + WEEK).to_datetime64())))))
    return pa.concat_tables(pieces).sort_by([("Location_Id", "ascending"), ("Date", "ascending")])


def put_away(master, local, before):
    """Give each finished week of `local` (the master as the run found it) before `before`, a Monday, its own file.
    Call it before publishing the master without them. A week that has its file keeps it."""
    parquet = pq.ParquetFile(local)
    found = set()
    for group in range(parquet.num_row_groups):
        if _span(parquet, group)[0] < before:
            days = _days(parquet.read_row_group(group, columns=["Date"])).drop_null().unique().to_pandas()
            found |= {monday(day) for day in days if day < before}
    if not found:
        return
    done = weeks(master)
    folder = COPIES / Path(_folder(master)).name if _remote(master) else Path(_folder(master))
    folder.mkdir(parents=True, exist_ok=True)
    for start in sorted(found - set(done)):
        name = f"{start:%Y-%m-%d}.parquet"
        part = folder / f"{name}.part"
        pq.write_table(_week(parquet, start), part, compression="zstd")
        part.replace(folder / name)
        if _remote(master):
            r2.client().upload_file(str(folder / name), os.environ["R2_BUCKET_NAME"],
                                    r2.key(f"{_folder(master)}/{name}"))
    print(f"Score history: {len(found - set(done))} finished weeks before {before.date()} got their own files")
