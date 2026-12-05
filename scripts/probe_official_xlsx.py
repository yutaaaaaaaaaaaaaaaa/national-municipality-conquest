import urllib.request, tempfile, os
from openpyxl import load_workbook

FILES = {
    "A_population": "000040463584",
    "E_education": "000040463588",
    "F_labor": "000040463589",
    "life_table_2020": "000040052725",
}
for label, stat_id in FILES.items():
    url = f"https://www.e-stat.go.jp/stat-search/file-download?statInfId={stat_id}&fileKind=0"
    path = tempfile.mktemp(suffix=".xlsx")
    try:
        req = urllib.request.Request(url, headers={"User-Agent":"Mozilla/5.0 municipality-data-builder"})
        with urllib.request.urlopen(req, timeout=60) as res:
            body = res.read()
        with open(path,"wb") as f: f.write(body)
        print(f"\n=== {label} id={stat_id} bytes={len(body)} ===")
        wb=load_workbook(path,read_only=True,data_only=True)
        print("SHEETS",wb.sheetnames)
        for ws in wb.worksheets:
            print("SHEET",ws.title,"size",ws.max_row,ws.max_column)
            hits=[]
            for row in ws.iter_rows(min_row=1,max_row=min(ws.max_row or 1,100),values_only=True):
                vals=[str(x) for x in row if x is not None]
                line=" | ".join(vals)
                if any(k in line for k in ("平均年齢","生産年齢人口","65歳以上人口","第三次産業","大学学生数","大学生","通勤・通学","平均寿命","市区町村コード","地域コード")):
                    hits.append(line[:500])
            for h in hits[:25]: print("HIT",h)
            for row in ws.iter_rows(min_row=1,max_row=min(ws.max_row or 1,8),min_col=1,max_col=min(ws.max_column or 1,12),values_only=True):
                print("ROW"," | ".join("" if x is None else str(x) for x in row))
        wb.close()
    except Exception as e:
        print("ERROR",label,repr(e))
    finally:
        try: os.remove(path)
        except: pass
