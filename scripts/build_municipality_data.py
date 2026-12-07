#!/usr/bin/env python3
"""Build official municipality statistics from the Statistics Dashboard API."""
import json, time, re, urllib.parse, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
API = "https://dashboard.e-stat.go.jp/api/1.0/Json/"
BASE = json.loads((DATA / "population.json").read_text(encoding="utf-8"))
CITIES = BASE["cities"]
BY_CODE = {str(c["code"]).zfill(5): c for c in CITIES}
for c in CITIES:
    c.setdefault("values", {})
    c.setdefault("sources", {})

def api(path, params):
    url = API + path + "?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={"User-Agent": "municipality-statistics-builder/1.0"})
    with urllib.request.urlopen(req, timeout=45) as res:
        obj = json.loads(res.read().decode("utf-8"))
    time.sleep(0.12)
    return obj

def classes(obj):
    v = obj.get("GET_META_INDICATOR_INF", {}).get("METADATA_INF", {}).get("CLASS_INF", {}).get("CLASS_OBJ", [])
    return v if isinstance(v, list) else [v] if v else []

def variants(c):
    v = c.get("CLASS", [])
    return v if isinstance(v, list) else [v] if v else []

def norm(s):
    return str(s or "").replace(" ", "").replace("　", "").replace("（", "(").replace("）", ")").replace("％", "%")

def valid_variant(v, year, required_rank="4"):
    rank = str(v.get("RegionalRank", {}).get("@code", ""))
    cycle = str(v.get("cycle", {}).get("@code", ""))
    seasonal = str(v.get("IsSeasonal", {}).get("@code", "1"))
    fr = str(v.get("@fromDate", ""))[:4]
    to = str(v.get("@toDate", ""))[:4]
    return rank == str(required_rank) and cycle in ("3", "4") and seasonal == "1" and (not fr or int(fr) <= year) and (not to or int(to) >= year)

def get_values(code, year, cycle, regional_rank="4"):
    obj = api("getData", {"Lang":"JP","IndicatorCode":code,"Time":f"{year}{'FY' if cycle=='4' else 'CY'}00",
                          "RegionalRank":str(regional_rank),"Cycle":cycle,"IsSeasonalAdjustment":"1",
                          "MetaGetFlg":"Y","SectionHeaderFlg":"1"})
    root = obj.get("GET_STATS", {})
    status = str(root.get("RESULT", {}).get("status", "0"))
    if status not in ("0", ""):
        return {}
    data = root.get("STATISTICAL_DATA", {}).get("DATA_INF", {}).get("DATA_OBJ", [])
    if isinstance(data, dict): data = [data]
    out = {}
    for row in data:
        val = row.get("VALUE", {})
        region = str(val.get("@regionCode", "")).zfill(5)
        raw = val.get("$")
        try:
            n = float(str(raw).replace(",", ""))
            if region and n == n: out[region] = n
        except (TypeError, ValueError):
            pass
    return out

def matches(key, name):
    n = norm(name)
    rules = {
      "business_establishments": ("事業所数", "民営事業所数", "事業所"),
      "fiscal_strength_index": ("財政力指数",),
      "manufacturing_shipments": ("製造品出荷額等", "製造品出荷額"),
      "average_age": ("平均年齢", "平均年令"),
      "life_expectancy": ("平均寿命", "市区町村別生命表"),
      "housing_starts": ("新設住宅着工戸数", "新設住宅着工"),
      "university_students": ("大学在学者数", "大学学生数", "大学生数"),
    }
    if key == "business_establishments":
        return "事業所数(民営)" in n and "～2016年" not in n and not any(x in n for x in ("従業者", "人口当たり", "密度"))
    if key == "fiscal_strength_index": return "財政力指数" in n
    if key == "manufacturing_shipments": return "製造品出荷額" in n
    if key == "average_age": return any(x in n for x in rules[key]) and not any(x in n for x in ("男性", "女性", "年齢中央値"))
    if key == "working_age_share": return any(x in n for x in ("生産年齢人口割合", "生産年齢人口比率", "15～64歳人口割合", "15～64歳人口比率"))
    if key == "elderly_share": return any(x in n for x in ("65歳以上人口割合", "65歳以上人口比率", "老年人口割合", "高齢化率"))
    if key == "tertiary_share_direct": return any(x in n for x in ("第三次産業就業者割合", "第三次産業就業者比率", "第3次産業就業者割合", "第3次産業就業者比率"))
    if key == "life_expectancy": return "平均寿命" in n or "市区町村別生命表" in n
    if key == "housing_starts": return ("新設住宅着工" in n and "総戸数" in n and "季調" not in n and "前年" not in n and "前月" not in n)
    if key == "university_students": return n == "大学学生数"
    if key == "total_area": return "総面積" in n and not any(x in n for x in ("可住地", "森林"))
    if key == "foreign_population": return "外国人人口" in n and not any(x in n for x in ("割合", "比率"))
    if key == "working_age_population": return (("15～64歳人口" in n or "15-64歳人口" in n or "15歳～64歳人口" in n or "生産年齢人口" in n) and not any(x in n for x in ("割合", "比率", "構成比", "率", "人口10万人当たり")))
    if key == "elderly_population": return (("65歳以上人口" in n or "老年人口" in n) and not any(x in n for x in ("施設", "人口10万人当たり", "人口千人当たり", "割合", "比率", "構成比", "率")))
    if key == "daytime_population": return "昼間人口" in n and "比率" not in n
    if key == "labor_force": return "労働力人口" in n and "率" not in n
    if key == "unemployed_count": return "完全失業者数" in n or "失業者数" in n
    if key == "employed_count": return "就業者数" in n and "第三次産業" not in n
    if key == "tertiary_workers": return (("第三次産業就業者数" in n or "第3次産業就業者数" in n) and not any(x in n for x in ("割合", "比率", "構成比", "率", "人口当たり")))
    if key == "commuters_out": return ("他市区町村への通勤者数" in n or "他市町村への通勤者数" in n)
    if key == "out_commuting_school_count": return ("他市区町村で従業・通学" in n or "他市町村で従業・通学" in n) and "県内" in n and "割合" not in n
    if key == "out_commuting_outside_prefecture": return ("他県で従業・通学" in n or "県外で従業・通学" in n) and "割合" not in n
    if key == "all_work_school_count": return ("常住地による総数" in n or "就業者・通学者数（総数）" in n or "従業者・通学者総数" in n) and "他市区町村" not in n
    if key == "taxable_income_total": return "課税対象所得" in n and "一人当たり" not in n and "一人あたり" not in n
    if key == "taxpayer_count": return "納税義務者数" in n
    if key == "population_2015": return n == "総人口" or n == "総人口(総数)"
    if key == "future_population_2050": return ("将来推計人口" in n or "将来人口" in n) and "指数" not in n
    return False

def find_data(key, terms, years, preferred_cycle=None, regional_ranks=None):
    regional_ranks = regional_ranks or ["4"]
    for term in terms:
        try:
            meta = api("getIndicatorInfo", {"Lang":"JP","SearchIndicatorWord":term})
        except Exception as e:
            print(f"  metadata error {term}: {e}")
            continue
        candidates = classes(meta)
        if key in ("business_establishments", "working_age_population", "elderly_population", "tertiary_workers", "tertiary_share_direct", "working_age_share", "elderly_share", "housing_starts", "university_students", "average_age"):
            print(f"  candidates {key}/{term}: " + " | ".join(str(x.get("@name", "")) for x in candidates[:35]))
        for c in candidates:
            code = c.get("@code")
            name = c.get("@name", "")
            if not code or not matches(key, name): continue
            if key in ("housing_starts", "university_students", "business_establishments"):
                vv_debug = variants(c)
                print("  matched metadata", key, name, code, "variants", [(v.get("@fromDate"), v.get("@toDate"), v.get("RegionalRank",{}).get("@code"), v.get("cycle",{}).get("@code")) for v in vv_debug[:8]])
            for year in years:
                vv = [v for v in variants(c) if any(valid_variant(v, year, rank) for rank in regional_ranks)]
                vv.sort(key=lambda v: 0 if str(v.get("cycle",{}).get("@code")) == (preferred_cycle or ("4" if "FY" in str(year) else "3")) else 1)
                for v in vv:
                    cycle = str(v.get("cycle", {}).get("@code", "3"))
                    rank = str(v.get("RegionalRank", {}).get("@code", "4"))
                    try:
                        values = get_values(code, year, cycle, rank)
                        if values:
                            print(f"  found {key}: {name} [{code}] {year}/{cycle}, {len(values)} rows")
                            return {"values":values,"name":name,"code":code,"year":year,"cycle":cycle}
                    except Exception as e:
                        print(f"  data error {key}/{year}: {e}")
    return None

def put_direct(key, terms, years, unit, regional_ranks=None):
    found = find_data(key, terms, years, regional_ranks=regional_ranks)
    if not found: 
        print(f"  MISSING {key}")
        return
    count = 0
    for code, value in found["values"].items():
        city = BY_CODE.get(code)
        if city:
            scale = 100 if key == "manufacturing_shipments" else 1
            city["values"][key] = value * scale
            city.setdefault("sources", {})[key] = {"source":"総務省統計ダッシュボードAPI","indicator":found["name"],"indicator_code":found["code"],"year":found["year"],"unit":unit,"raw_unit":("百万円" if key == "manufacturing_shipments" else unit),"conversion":("百万円から万円へ×100" if key == "manufacturing_shipments" else "なし")}
            count += 1
    print(f"  saved {key}: {count}/{len(CITIES)}")

def put_aux(key, terms, years, regional_ranks=None):
    found = find_data(key, terms, years, regional_ranks=regional_ranks)
    if not found:
        print(f"  MISSING AUX {key}")
        return
    count = 0
    for code, value in found["values"].items():
        city = BY_CODE.get(code)
        if city:
            city["values"][key] = value
            city.setdefault("sources", {})[key] = {"source":"総務省統計ダッシュボードAPI","indicator":found["name"],"indicator_code":found["code"],"year":found["year"]}
            count += 1
    print(f"  saved aux {key}: {count}/{len(CITIES)}")

# Always rebuild from the population-only base. Clear stale or misclassified outputs.
for c in CITIES:
    for k in ("business_establishments", "average_age", "life_expectancy", "working_age_share", "elderly_share", "tertiary_industry_share", "university_students_per_10k", "out_commuting_share", "housing_starts_per_1k", "population_density", "taxable_income_per_capita"):
        c["values"].pop(k, None)
        c.get("sources", {}).pop(k, None)

# Retain existing user-confirmed values; only fill missing cells.
put_direct("business_establishments", ["民営事業所数","事業所数"], [2021,2016], "事業所")
put_direct("fiscal_strength_index", ["財政力指数"], [2024,2023,2022,2021,2020], "指数")
put_direct("manufacturing_shipments", ["製造品出荷額等"], [2023,2022,2021,2020], "百万円")
put_direct("average_age", ["平均年齢"], [2020,2015], "歳")
put_direct("life_expectancy", ["平均寿命"], [2020,2015], "年")
put_direct("housing_starts", ["新設住宅着工戸数"], [2019], "戸")
put_direct("university_students", ["大学学生数"], [2024,2023,2022,2021,2020], "人", regional_ranks=["3","4"])
put_direct("working_age_share", ["生産年齢人口割合","生産年齢人口比率","15～64歳人口割合"], [2020,2015], "%")
put_direct("elderly_share", ["65歳以上人口割合","65歳以上人口比率","老年人口割合","高齢化率"], [2020,2015], "%")
put_direct("tertiary_industry_share", ["第三次産業就業者割合","第三次産業就業者比率","第3次産業就業者割合"], [2020,2015], "%")

AUX = [
 ("total_area",["総面積"],[2024,2023,2020]),
 ("out_commuting_school_count",["県内他市区町村で従業・通学"],[2020],),
 ("out_commuting_outside_prefecture",["他県で従業・通学","県外で従業・通学"],[2020],),
 ("foreign_population",["外国人人口"],[2020,2021,2022,2023,2024]),
 ("working_age_population",["15～64歳人口","生産年齢人口"],[2020,2015]),
 ("elderly_population",["65歳以上人口","老年人口"],[2020,2015]),
 ("daytime_population",["昼間人口"],[2020,2015]),
 ("labor_force",["労働力人口"],[2020,2015]),
 ("unemployed_count",["完全失業者数","失業者数"],[2020,2015]),
 ("employed_count",["就業者数"],[2020,2015]),
 ("tertiary_workers",["第三次産業就業者数","第3次産業就業者数"],[2020,2015]),
 ("commuters_out",["他市区町村への通勤者数","他市区町村への通勤"],[2020,2015]),
 ("taxable_income_total",["課税対象所得"],[2023,2022,2021,2020]),
 ("taxpayer_count",["納税義務者数"],[2023,2022,2021,2020]),
 ("population_2015",["総人口"],[2015]),
 ("future_population_2050",["将来推計人口","将来人口"],[2050]),
]
for k,t,y in AUX:
    if not all(k in c["values"] for c in CITIES):
        put_aux(k,t,y)

def fill(key, fn, unit, note):
    count = 0
    for c in CITIES:
        if key in c["values"] and c["values"][key] is not None: continue
        try: value = fn(c["values"])
        except Exception: value = None
        if value is not None and value == value:
            c["values"][key] = round(float(value), 4)
            c.setdefault("sources", {})[key] = {"source":"公式統計から算出","note":note}
            count += 1
    print(f"  derived {key}: {count}/{len(CITIES)}")

def num(v,k):
    try: return float(v[k])
    except (KeyError,TypeError,ValueError): return None


def import_ssds_population_and_labor():
    """Import official 2026 Municipal Statistics Excel A and F tables (2020 census values)."""
    import xlrd
    specs = [
        ("000040463584", {
            "working_age_population":"15～64歳人口",
            "elderly_population":"65歳以上人口",
        }),
        ("000040463589", {
            "employed_count":"就業者数",
            "tertiary_workers":"第３次産業就業者数",
            "commuters_out":"他市区町村への通勤者数",
        }),
    ]
    saved = {}
    for stat_id, wanted in specs:
        url = f"https://www.e-stat.go.jp/stat-search/file-download?statInfId={stat_id}&fileKind=0"
        req = urllib.request.Request(url, headers={"User-Agent":"Mozilla/5.0 municipality-statistics-builder"})
        try:
            with urllib.request.urlopen(req, timeout=90) as res:
                body = res.read()
            book = xlrd.open_workbook(file_contents=body)
            ws = book.sheet_by_index(0)
            header_row = [re.sub(r"\s+", "", str(ws.cell_value(5, c))) for c in range(ws.ncols)]
            cols = {}
            for key, label in wanted.items():
                target = re.sub(r"\s+", "", label)
                for c, header in enumerate(header_row):
                    if target in header:
                        cols[key] = c
                        break
                if key not in cols:
                    print(f"  SSDS column missing {key}: {label}")
            for ri in range(10, ws.nrows):
                raw_code = str(ws.cell_value(ri, 1)).strip()
                if not raw_code.isdigit():
                    continue
                code = raw_code.zfill(5)
                city = BY_CODE.get(code)
                if not city:
                    continue
                for key, col in cols.items():
                    try:
                        value = float(ws.cell_value(ri, col))
                        if value < 0: continue
                        city["values"][key] = value
                        city.setdefault("sources", {})[key] = {
                            "source":"総務省統計局・統計でみる市区町村のすがた2026",
                            "table":("A 人口・世帯" if stat_id == "000040463584" else "F 労働"),
                            "year":2020,
                            "indicator":wanted[key],
                        }
                        saved[key] = saved.get(key, 0) + 1
                    except (TypeError, ValueError):
                        pass
            book.release_resources()
        except Exception as e:
            print(f"  SSDS import error {stat_id}:", repr(e))
    for key, count in saved.items():
        print(f"  imported SSDS {key}: {count}/{len(CITIES)}")

def import_commuting_school_share():
    """Import the official 2020 Census outbound work/school share by residence municipality."""
    from io import BytesIO
    from openpyxl import load_workbook
    url = "https://www.e-stat.go.jp/stat-search/file-download?statInfId=000032214247&fileKind=0"
    req = urllib.request.Request(url, headers={"User-Agent":"Mozilla/5.0 municipality-statistics-builder"})
    try:
        with urllib.request.urlopen(req, timeout=120) as res:
            body = res.read()
        wb = load_workbook(BytesIO(body), read_only=True, data_only=True)
        print("  commuting workbook sheets:", wb.sheetnames)
        ws = wb.worksheets[0]
        print("  commuting workbook title:", ws.cell(2, 1).value)
        by_pref_name = {}
        for city in CITIES:
            pref = str(city.get("prefectureCode", city.get("prefecture", ""))).zfill(2)
            by_pref_name[(pref, str(city.get("name", "")).strip())] = city
        totals = {}
        outbound = {}
        for row in ws.iter_rows(min_row=11, values_only=True):
            if len(row) < 10: continue
            if "東広島市" in str(row[3]): print("HIROSHIMA_FLOW_ROW", row[3], row[4], row[5], row[9])
            pref_raw = str(row[2] or "").strip()
            name_raw = str(row[3] or "").strip()
            category = str(row[5] or "").strip()
            try:
                pref = pref_raw.split("_", 1)[0].zfill(2)
                name = name_raw.split("_", 1)[1].strip()
            except (IndexError, AttributeError):
                continue
            city = by_pref_name.get((pref, name))
            if not city: continue
            code = str(city["code"]).zfill(5)
            try:
                value = float(row[9])
            except (TypeError, ValueError):
                continue
            residence_type = str(row[4]).strip().split("_", 1)[0]
            if residence_type == "1" and category.startswith("0_総数"):
                totals[code] = value
            elif residence_type == "2" and category.startswith("02_他市区町村で従業・通学"):
                outbound[code] = value
        saved = 0
        for code, total in totals.items():
            out_count = outbound.get(code)
            city = BY_CODE.get(code)
            if city is None or out_count is None or total <= 0: continue
            city["values"]["out_commuting_share"] = round(out_count / total * 100, 4)
            city["values"]["out_commuting_school_count"] = out_count
            city["values"]["all_work_school_count"] = total
            city.setdefault("sources", {})["out_commuting_share"] = {
                "source":"総務省統計局・令和2年国勢調査 従業地・通学地による人口・就業状態等集計 第3表",
                "year":2020,
                "numerator":"他市区町村で従業・通学する者（15歳未満通学者を含む）",
                "denominator":"常住地による総数（従業・通学者）",
                "calculation":"他市区町村で従業・通学する者÷常住地による総数×100"
            }
            saved += 1
        wb.close()
        print(f"  imported out_commuting_share: {saved}/{len(CITIES)}")
    except Exception as e:
        print("  commuting/school import error:", repr(e))

def import_average_age_2020():
    """Aggregate exact mean age to current 2020 municipalities using the official 2000-boundary subareas."""
    from io import BytesIO
    from openpyxl import load_workbook
    url = "https://www.e-stat.go.jp/stat-search/file-download?statInfId=000032142408&fileKind=0"
    req = urllib.request.Request(url, headers={"User-Agent":"Mozilla/5.0 municipality-statistics-builder"})
    try:
        with urllib.request.urlopen(req, timeout=120) as res:
            body = res.read()
        wb = load_workbook(BytesIO(body), read_only=True, data_only=True)
        ws = wb["b02_05"]
        header = next(ws.iter_rows(min_row=7, max_row=7, values_only=True))
        col_avg = next(i for i, v in enumerate(header) if str(v).strip() == "平均年齢")
        id_header = next(ws.iter_rows(min_row=12, max_row=12, values_only=True))
        col_code = next(i for i, v in enumerate(id_header) if str(v).strip() == "2020年_地域コード")
        groups = {}
        for row in ws.iter_rows(min_row=13, values_only=True):
            if str(row[0]).strip() != "0_国籍総数" or str(row[1]).strip() != "0_総数":
                continue
            raw_code = str(row[col_code]).strip()
            if not raw_code.isdigit(): continue
            code = raw_code.zfill(5)
            if code not in BY_CODE: continue
            try:
                total_pop = float(row[9])
                unknown_age = float(row[111] or 0)
                known_pop = total_pop - unknown_age
                age = float(row[col_avg])
                if known_pop <= 0 or age <= 0: continue
                group = groups.setdefault(code, [0.0, 0.0])
                group[0] += age * known_pop
                group[1] += known_pop
            except (TypeError, ValueError, IndexError):
                pass
        for code, (weighted_sum, known_pop) in groups.items():
            city = BY_CODE[code]
            city["values"]["average_age"] = round(weighted_sum / known_pop, 5)
            city.setdefault("sources", {})["average_age"] = {
                "source":"総務省統計局・令和2年国勢調査 人口等基本集計 表2-5",
                "year":2020,
                "indicator":"平均年齢（国籍総数・男女総数）",
                "note":"旧2000年市区町村別の平均年齢を年齢不詳を除く人口で加重平均し、2020年市区町村境域に再集計"
            }
        wb.close()
        print(f"  imported average_age: {len(groups)}/{len(CITIES)}")
    except Exception as e:
        print("  census average-age import error:", repr(e))

def import_university_students_2020():
    """Import resident university students from 2020 Census table 15-3, by municipality."""
    from io import BytesIO
    from openpyxl import load_workbook
    url = "https://www.e-stat.go.jp/stat-search/file-download?statInfId=000032201235&fileKind=0"
    req = urllib.request.Request(url, headers={"User-Agent":"Mozilla/5.0 municipality-statistics-builder"})
    try:
        with urllib.request.urlopen(req, timeout=120) as res:
            body = res.read()
        wb = load_workbook(BytesIO(body), read_only=True, data_only=True)
        ws = wb["c15_03"]
        saved = 0
        duplicates = 0
        seen = set()
        for row in ws.iter_rows(min_row=10, values_only=True):
            if len(row) < 10 or str(row[0]).strip() != "0_総数":
                continue
            raw_region = str(row[3] or "").strip()
            code = raw_region.split("_", 1)[0].zfill(5)
            if code not in BY_CODE:
                continue
            try:
                value = float(row[9])  # (在学者)大学
            except (TypeError, ValueError):
                continue
            if code in seen:
                duplicates += 1
                continue
            seen.add(code)
            city = BY_CODE[code]
            city["values"]["university_students"] = value
            city.setdefault("sources", {})["university_students"] = {
                "source":"総務省統計局・令和2年国勢調査 就業状態等基本集計 第15-3表",
                "year":2020,
                "indicator":"在学者（大学）",
                "definition":"当該自治体に常住する大学在学者数（大学所在地別ではない）"
            }
            saved += 1
        wb.close()
        print(f"  imported university_students: {saved}/{len(CITIES)}; duplicate rows skipped={duplicates}")
    except Exception as e:
        print("  university census import error:", repr(e))

def import_life_expectancy():
    """Import official 2020 municipal life tables; average male/female e0."""
    from io import BytesIO
    from openpyxl import load_workbook
    url = "https://www.e-stat.go.jp/stat-search/file-download?statInfId=000040052725&fileKind=0"
    req = urllib.request.Request(url, headers={"User-Agent":"Mozilla/5.0 municipality-statistics-builder"})
    try:
        with urllib.request.urlopen(req, timeout=90) as res:
            body = res.read()
        wb = load_workbook(BytesIO(body), read_only=True, data_only=True)
        by_code = {}
        for ws in wb.worksheets:
            if ws.title == "目次": continue
            code = None
            sex = None
            for row in ws.iter_rows(values_only=True):
                a = row[0] if row else None
                if isinstance(a, str) and a.startswith("表") and a[1:].isdigit():
                    code = a[1:].zfill(5)
                    sex = None
                elif a in ("男", "女"):
                    sex = a
                elif code and sex and isinstance(a, (int, float)) and a == 0:
                    try:
                        e0 = float(row[6])
                        by_code.setdefault(code, {})[sex] = e0
                    except (TypeError, ValueError, IndexError):
                        pass
                    sex = None
        wb.close()
        saved = 0
        for code, vals in by_code.items():
            if "男" not in vals or "女" not in vals: continue
            city = BY_CODE.get(code)
            if not city: continue
            city["values"]["life_expectancy"] = round((vals["男"] + vals["女"]) / 2, 2)
            city.setdefault("sources", {})["life_expectancy"] = {
                "source":"厚生労働省・令和2年市区町村別生命表（e-Stat）",
                "year":2020,
                "male_e0":vals["男"],
                "female_e0":vals["女"],
                "calculation":"男性・女性の0歳平均余命の単純平均"
            }
            saved += 1
        print(f"  imported life_expectancy: {saved}/{len(CITIES)}")
    except Exception as e:
        print("  life-table import error:", repr(e))


import_average_age_2020()
import_university_students_2020()
import_life_expectancy()
import_ssds_population_and_labor()
import_commuting_school_share()

fill("population_density", lambda v: num(v,"population")/(num(v,"total_area")/100) if num(v,"population") and num(v,"total_area") else None, "人/km2", "2020年人口÷総面積（haをkm2に換算）")
fill("population_change_rate", lambda v: (num(v,"population")/num(v,"population_2015")-1)*100 if num(v,"population") and num(v,"population_2015") else None, "%", "2020年人口と2015年人口から算出")
fill("day_night_ratio", lambda v: num(v,"daytime_population")/num(v,"population")*100 if num(v,"daytime_population") is not None and num(v,"population") else None, "%", "昼間人口÷夜間人口（総人口）×100")
fill("foreign_resident_share", lambda v: num(v,"foreign_population")/num(v,"population")*100 if num(v,"foreign_population") is not None and num(v,"population") else None, "%", "外国人人口÷総人口×100")
fill("working_age_share", lambda v: num(v,"working_age_population")/num(v,"population")*100 if num(v,"working_age_population") is not None and num(v,"population") else None, "%", "2020年15～64歳人口÷総人口×100（総務省統計局）")
fill("elderly_share", lambda v: num(v,"elderly_population")/num(v,"population")*100 if num(v,"elderly_population") is not None and num(v,"population") else None, "%", "2020年65歳以上人口÷総人口×100（総務省統計局）")
fill("tertiary_industry_share", lambda v: num(v,"tertiary_workers")/num(v,"employed_count")*100 if num(v,"tertiary_workers") is not None and num(v,"employed_count") else None, "%", "2020年第三次産業就業者数÷就業者数×100（総務省統計局）")
fill("working_age_share", lambda v: num(v,"working_age_population")/num(v,"population")*100 if num(v,"working_age_population") is not None and num(v,"population") else None, "%", "15～64歳人口÷総人口×100")
fill("elderly_share", lambda v: num(v,"elderly_population")/num(v,"population")*100 if num(v,"elderly_population") is not None and num(v,"population") else None, "%", "65歳以上人口÷総人口×100")
fill("unemployment_rate", lambda v: num(v,"unemployed_count")/num(v,"labor_force")*100 if num(v,"unemployed_count") is not None and num(v,"labor_force") else None, "%", "完全失業者数÷労働力人口×100")
fill("tertiary_industry_share", lambda v: num(v,"tertiary_workers")/num(v,"employed_count")*100 if num(v,"tertiary_workers") is not None and num(v,"employed_count") else None, "%", "第三次産業就業者数÷就業者数×100")
fill("out_commuting_share", lambda v: num(v,"out_commuting_school_count")/num(v,"all_work_school_count")*100 if num(v,"out_commuting_school_count") is not None and num(v,"all_work_school_count") else None, "%", "2020年国勢調査の他市区町村で従業・通学する者÷常住地による従業・通学者総数×100")
fill("university_students_per_10k", lambda v: num(v,"university_students")/num(v,"population")*10000 if num(v,"university_students") is not None and num(v,"population") else None, "人/1万人", "2020年国勢調査の当該自治体在住大学在学者数÷総人口×10000（大学所在地別ではなく居住地ベース）")
fill("population_index_2050", lambda v: num(v,"future_population_2050")/num(v,"population")*100 if num(v,"future_population_2050") is not None and num(v,"population") else None, "指数(2020=100)", "2050年将来推計人口÷2020年人口×100")
fill("taxable_income_per_capita", lambda v: num(v,"taxable_income_total")/num(v,"taxpayer_count") if num(v,"taxable_income_total") is not None and num(v,"taxpayer_count") else None, "千円", "課税対象所得（千円）÷納税義務者数")
fill("housing_starts_per_1k", lambda v: num(v,"housing_starts")/num(v,"population")*1000 if num(v,"housing_starts") is not None and num(v,"population") else None, "戸/1000人", "新設住宅着工総戸数÷人口×1000")

# Keep the original 19-item game schema, and expose auxiliary fields only for audit.
CRITERIA = json.loads((DATA/"criteria.json").read_text(encoding="utf-8"))["criteria"]
for c in CITIES:
    c.setdefault("sources", {})["population"] = {
        "source": BASE.get("source", "総務省統計ダッシュボードAPI"),
        "indicator": BASE.get("indicatorName", "総人口"),
        "indicator_code": BASE.get("indicatorCode"),
        "year": int(str(BASE.get("time", "2020CY00"))[:4]),
        "unit": "人"
    }
    c["type"] = "municipality"
    c["prefecture"] = c.get("prefecture", c.get("prefectureCode",""))
    c["id"] = c.get("id") or c["code"]
    # Keep all original values, including helper fields; game reads only criterion IDs.
out = {
 "metadata":{"schema_version":1,"source":"総務省統計ダッシュボードAPI・公式統計からの算出","base_year":2020,
             "municipality_count":len(CITIES),"generated_at":time.strftime("%Y-%m-%dT%H:%M:%SZ",time.gmtime()),
             "notice":"値が確認できない項目は欠測のまま。各値の出典は各自治体のsourcesに記録。"},
 "cities":CITIES
}
(DATA/"cities.json").write_text(json.dumps(out,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
summary={}
for criterion in CRITERIA:
    key=criterion["id"]
    summary[key]=sum(1 for c in CITIES if isinstance(c.get("values",{}).get(key),(int,float)))
print("FINAL COUNTS",json.dumps(summary,ensure_ascii=False))
print("WROTE data/cities.json",len(CITIES),"municipalities")
