import urllib.request, tempfile, os
from openpyxl import load_workbook
import xlrd

FILES = {
    "A_population": "000040463584",
    "E_education": "000040463588",
    "F_labor": "000040463589",
    "census_average_age_2020": "000032142408",
}
for label, stat_id in FILES.items():
    url = f"https://www.e-stat.go.jp/stat-search/file-download?statInfId={stat_id}&fileKind=0"
    try:
        req = urllib.request.Request(url, headers={"User-Agent":"Mozilla/5.0 municipality-data-builder"})
        with urllib.request.urlopen(req, timeout=60) as res:
            body = res.read()
        print(f"\n=== {label} id={stat_id} bytes={len(body)} magic={body[:8].hex()} ===")
        book=xlrd.open_workbook(file_contents=body)
        print("SHEETS",book.sheet_names())
        for ws in book.sheets():
            print("SHEET",ws.name,"size",ws.nrows,ws.ncols)
            for ri in range(min(ws.nrows,12)):
                print("ROW",ri+1," | ".join(str(ws.cell_value(ri,ci)) for ci in range(ws.ncols)))
            for ri in range(10,ws.nrows):
                if str(ws.cell_value(ri,1)).strip() == "34212":
                    print("EAST_HIROSHIMA_ROW",ri+1," | ".join(str(ws.cell_value(ri,ci)) for ci in range(ws.ncols)))
                    break
            hits=0
            for ri in range(ws.nrows):
                line=" | ".join(str(ws.cell_value(ri,ci)) for ci in range(ws.ncols))
                if any(k in line for k in ("平均年齢","生産年齢人口","65歳以上人口","第三次産業","大学学生数","大学生","通勤・通学","平均寿命")):
                    print("HIT",line[:700]); hits+=1
                    if hits>=35: break
    except Exception as e:
        print("ERROR",label,repr(e))
