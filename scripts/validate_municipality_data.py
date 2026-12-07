#!/usr/bin/env python3
"""Validate the published municipality dataset and the 19 game indicators."""
import json
import math
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
cities_doc = json.loads((DATA / "cities.json").read_text(encoding="utf-8"))
criteria_doc = json.loads((DATA / "criteria.json").read_text(encoding="utf-8"))
cities = cities_doc.get("cities", [])
criteria = criteria_doc.get("criteria", [])

errors = []
if len(criteria) != 19:
    errors.append(f"criteria.json must contain exactly 19 criteria; found {len(criteria)}")
if len(cities) != cities_doc.get("metadata", {}).get("municipality_count"):
    errors.append("metadata municipality_count does not match cities array")

codes = [str(city.get("code", "")) for city in cities]
bad_codes = [code for code in codes if not re.fullmatch(r"\\d{5}", code)]
if bad_codes:
    errors.append(f"invalid municipality codes: {bad_codes[:10]}")
duplicates = sorted({code for code in codes if codes.count(code) > 1})
if duplicates:
    errors.append(f"duplicate municipality codes: {duplicates[:10]}")

ids = [item.get("id") for item in criteria]
if len(set(ids)) != len(ids):
    errors.append("criterion IDs must be unique")

coverage = {}
eligible = 0
for city in cities:
    values = city.get("values", {})
    sources = city.get("sources", {})
    valid_count = 0
    for criterion in criteria:
        key = criterion["id"]
        value = values.get(key)
        valid = isinstance(value, (int, float)) and math.isfinite(value)
        if valid:
            valid_count += 1
            coverage[key] = coverage.get(key, 0) + 1
            if not isinstance(sources.get(key), dict):
                errors.append(f"{city.get('code')} {key}: source metadata missing")
        if key in values and value is not None and not valid:
            errors.append(f"{city.get('code')} {key}: non-numeric or non-finite value")
    if valid_count >= 15:
        eligible += 1

if cities and eligible < 1800:
    errors.append(f"only {eligible} municipalities have 15 or more valid indicators (minimum 1800)")

percentage_ids = {
    "foreign_resident_share", "working_age_share", "elderly_share",
    "unemployment_rate", "tertiary_industry_share", "out_commuting_share"
}
for city in cities:
    values = city.get("values", {})
    for key in percentage_ids:
        value = values.get(key)
        if isinstance(value, (int, float)) and math.isfinite(value) and not 0 <= value <= 100:
            errors.append(f"{city.get('code')} {key}: percentage outside 0-100 ({value})")
    for key, upper in (("average_age", 100), ("life_expectancy", 100),
                       ("fiscal_strength_index", 3), ("population_index_2050", 300),
                       ("day_night_ratio", 3000), ("population_change_rate", 10000)):
        value = values.get(key)
        if isinstance(value, (int, float)) and math.isfinite(value) and not 0 <= value <= upper:
            errors.append(f"{city.get('code')} {key}: outside plausible audit range ({value})")

print(f"Municipalities: {len(cities)}")
print(f"Unique municipality codes: {len(set(codes))}")
print(f"Eligible (15/19 indicators): {eligible}")
for criterion in criteria:
    key = criterion["id"]
    count = coverage.get(key, 0)
    print(f"{key}: {count}/{len(cities)}")
    if cities and count / len(cities) < 0.85:
        errors.append(f"{key}: coverage below 85% ({count}/{len(cities)})")

if errors:
    print("\nVALIDATION FAILED")
    for error in errors[:100]:
        print(" - " + error)
    raise SystemExit(1)

print("\nVALIDATION PASSED")
