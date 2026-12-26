"""What a student without the full comparison gets: every fact, but the points of one part only.

Contract: docs/decisions/0027-free-and-full-comparison.md
"""
from typing import Any, Dict, List

OPEN_PART = "field"
LISTED = 3
# Shares of a part's points, as on the results page (docs/decisions/0018). The margin is for rounding errors.
MATCHES_FROM, MISSES_UP_TO, MARGIN = 0.7, 0.4, 1e-9

BASIC, FULL = "basic", "full"
Entry = Dict[str, Any]


def limit_results(body: Entry, is_full: bool) -> Entry:
    """Version 2's results of either quiz. The comparison in them is not changed."""
    if is_full:
        return {**body, "access": FULL}
    return {**body, "access": BASIC, **{name: _with_fit(body[name]) for name in ("matches", "unranked")}}


def limit_comparison(comparison: Entry, is_full: bool) -> Entry:
    """The comparison data of either version."""
    if is_full:
        return {**comparison, "access": FULL}
    # Version 1 has its strong and weak points already.
    limit = _with_fit if comparison["schema_version"] == "2" else _limited
    return {**comparison, "access": BASIC, "programs": limit(comparison["programs"])}


def _limited(entries: List[Entry]) -> List[Entry]:
    return [{**entry, "components": [_limit_part(part) for part in entry["components"]]} for entry in entries]


def _with_fit(entries: List[Entry]) -> List[Entry]:
    return [{**limited, "fit": fit_of(entry["components"])} for limited, entry in zip(_limited(entries), entries)]


def _limit_part(part: Entry) -> Entry:
    if part["id"] == OPEN_PART:
        return part
    if part["status"] in ("unknown", "not_asked"):
        return {**part, "max_points": None}  # missing data is not something to sell
    return {**part, "points": None, "max_points": None, "locked": True}


def fit_of(parts: List[Entry]) -> Dict[str, List[str]]:
    """The parts that match and those that do not, the most important first."""
    scored = [part for part in parts if part["status"] == "scored"]
    matches = [part for part in scored if part["points"] >= MATCHES_FROM * part["max_points"] - MARGIN]
    mismatches = [part for part in scored if part["points"] <= MISSES_UP_TO * part["max_points"] + MARGIN]
    matches.sort(key=lambda part: -part["points"])
    mismatches.sort(key=lambda part: part["points"] - part["max_points"])
    return {
        "matches": [part["id"] for part in matches[:LISTED]],
        "mismatches": [part["id"] for part in mismatches[:LISTED]],
    }
