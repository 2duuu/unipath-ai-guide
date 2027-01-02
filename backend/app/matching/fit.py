"""Which parts of the index match and which do not. Contract: docs/decisions/0028-free-explanations.md"""
from typing import Any, Dict, List

LISTED = 3
# Shares of a part's points, as on the results page (docs/decisions/0018). The margin is for rounding errors.
MATCHES_FROM, MISSES_UP_TO, MARGIN = 0.7, 0.4, 1e-9


def fit_of(parts: List[Dict[str, Any]]) -> Dict[str, List[str]]:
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
