"""Overture Maps GeoParquet reader: parallel, resumable bbox extracts into tools/miami/.cache/overture/.

DuckDB's httpfs extension can't be downloaded in cloud threads, so this reads the release's GeoParquet straight
from S3 with pyarrow over fsspec HTTPS range reads. Each file's footer carries per-row-group statistics of the
`bbox` struct, so only row groups that intersect the bbox are read, then rows are filtered by their own bbox.

Cache layout: .cache/overture/<release>/<theme>/<type>/<part>.parquet (rows in the bbox) or <part>.empty (none).
A part that has either file is skipped on a re-run, so an interrupted scan resumes where it stopped.
"""
from __future__ import annotations

import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

import fsspec
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq
import requests

from frame import CACHE

BUCKET = "https://overturemaps-us-west-2.s3.amazonaws.com/"
RELEASE = "2026-11-18.0"


def list_keys(theme: str, typ: str, release: str = RELEASE) -> list[str]:
    """Every parquet key of a theme/type, following S3 list continuation tokens."""
    prefix = f"release/{release}/theme={theme}/type={typ}/"
    keys: list[str] = []
    token = None
    while True:
        params = {"list-type": "2", "prefix": prefix}
        if token:
            params["continuation-token"] = token
        r = requests.get(BUCKET, params=params, timeout=60)
        r.raise_for_status()
        keys += [k for k in re.findall(r"<Key>([^<]*)</Key>", r.text) if k.endswith(".parquet")]
        m = re.search(r"<NextContinuationToken>([^<]*)</NextContinuationToken>", r.text)
        if "<IsTruncated>true</IsTruncated>" not in r.text or not m:
            return keys
        token = m.group(1)


def _rg_hits(md: pq.FileMetaData, bbox) -> list[int]:
    west, south, east, north = bbox
    names = [md.schema.column(i).path for i in range(md.num_columns)]
    col = {n: names.index(f"bbox.{n}") for n in ("xmin", "xmax", "ymin", "ymax")}
    hits = []
    for i in range(md.num_row_groups):
        rg = md.row_group(i)
        st = {n: rg.column(j).statistics for n, j in col.items()}
        if any(s is None or not s.has_min_max for s in st.values()):
            hits.append(i)  # no statistics: read it to be safe
            continue
        if st["xmin"].min <= east and st["xmax"].max >= west and st["ymin"].min <= north and st["ymax"].max >= south:
            hits.append(i)
    return hits


def _scan_one(fs, key: str, bbox, out_dir: Path, retries: int = 4) -> tuple[str, int, int]:
    stem = Path(key).name.removesuffix(".parquet")
    done_pq, done_empty = out_dir / f"{stem}.parquet", out_dir / f"{stem}.empty"
    if done_pq.exists():
        return key, -1, pq.ParquetFile(done_pq).metadata.num_rows
    if done_empty.exists():
        return key, -1, 0
    last = None
    for attempt in range(retries):
        try:
            with fs.open(BUCKET + key, block_size=1 << 16) as fh:
                pf = pq.ParquetFile(fh)
                hits = _rg_hits(pf.metadata, bbox)
                if not hits:
                    done_empty.touch()
                    return key, 0, 0
                tables = []
                west, south, east, north = bbox
                for i in hits:
                    t = pf.read_row_group(i)
                    b = t.column("bbox")
                    m = pc.and_(
                        pc.and_(pc.less_equal(pc.struct_field(b, "xmin"), east), pc.greater_equal(pc.struct_field(b, "xmax"), west)),
                        pc.and_(pc.less_equal(pc.struct_field(b, "ymin"), north), pc.greater_equal(pc.struct_field(b, "ymax"), south)),
                    )
                    t = t.filter(m)
                    if t.num_rows:
                        tables.append(t)
            if not tables:
                done_empty.touch()
                return key, len(hits), 0
            t = pa.concat_tables(tables)
            tmp = done_pq.with_suffix(".tmp")
            pq.write_table(t, tmp, compression="zstd")
            tmp.rename(done_pq)
            return key, len(hits), t.num_rows
        except Exception as e:  # network hiccups: retry with backoff
            last = e
            time.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f"{key}: {last}")


def fetch(theme: str, typ: str, bbox, workers: int = 24, release: str = RELEASE, cache: str = "overture") -> Path:
    """Extract the rows of theme/type whose bbox intersects `bbox` (west, south, east, north) into the cache.
    `cache` names the cache folder: one per bbox (a part already scanned for another bbox would be skipped)."""
    out_dir = CACHE / cache / release / f"theme={theme}" / f"type={typ}"
    out_dir.mkdir(parents=True, exist_ok=True)
    keys = list_keys(theme, typ, release)
    fs = fsspec.filesystem("https")
    t0 = time.time()
    rows = done = 0
    with ThreadPoolExecutor(workers) as ex:
        futs = [ex.submit(_scan_one, fs, k, bbox, out_dir) for k in keys]
        for f in as_completed(futs):
            _, _, n = f.result()
            rows += n
            done += 1
            if done % 32 == 0 or done == len(keys):
                print(f"  {theme}/{typ}: {done}/{len(keys)} files, {rows} rows, {time.time() - t0:.0f}s", file=sys.stderr)
    return out_dir


def load(theme: str, typ: str, release: str = RELEASE, cache: str = "overture") -> pa.Table:
    """The cached extract of theme/type as one table (call fetch first)."""
    out_dir = CACHE / cache / release / f"theme={theme}" / f"type={typ}"
    parts = sorted(out_dir.glob("*.parquet"))
    if not parts:
        return pa.table({})
    tables = [pq.read_table(p) for p in parts]
    return pa.concat_tables(tables, promote_options="permissive")
