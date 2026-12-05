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
        print("MAGIC",body[:24].hex(),body[:120])
        wb=load_workbook(path,read_only=True,data_only=True)
        print("SHEETS",wb.sheetnames)
        idx=wb["目次"] if "目次" in wb.sheetnames else None
        if idx:
            for row in idx.iter_rows(values_only=True):
                if any("東広島市" in str(v) or "広島市" in str(v) for v in row if v is not None): print("INDEX_MATCH",row)
        for ws in wb.worksheets:
            print("SHEET",ws.title,"size",ws.max_row,ws.max_column)
            if ws.title.startswith("生命表"):
                for i,row in enumerate(ws.iter_rows(values_only=True),1):
                    if any("東広島市" in str(v) or "表34212" in str(v) or "表34000" in str(v) for v in row if v is not None):
                        print("TABLE_MATCH",ws.title,i,row)
                        for k in range(i,min(i+10,ws.max_row)+1): print("NEAR",k,[ws.cell(k,j).value for j in range(1,8)])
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
