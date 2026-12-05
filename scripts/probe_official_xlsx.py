import urllib.request, tempfile, os
from openpyxl import load_workbook
import xlrd

FILES = {
    "A_population": "000040463584",
    "E_education": "000040463588",
    "F_labor": "000040463589",
    "census_average_age_2020": "000032142408",
    "census_commuting_flow_2020": "000032214145",
}
for label, stat_id in FILES.items():
    url = f"https://www.e-stat.go.jp/stat-search/file-download?statInfId={stat_id}&fileKind=0"
    try:
        req = urllib.request.Request(url, headers={"User-Agent":"Mozilla/5.0 municipality-data-builder"})
        with urllib.request.urlopen(req, timeout=60) as res:
            body = res.read()
        print(f"\n=== {label} id={stat_id} bytes={len(body)} magic={body[:8].hex()} ===")
        if body[:2] == b"PK":
            from io import BytesIO
            book=load_workbook(BytesIO(body),read_only=True,data_only=True)
            print("SHEETS",book.sheetnames)
            for ws in book.worksheets:
                print("SHEET",ws.title,"size",ws.max_row,ws.max_column)
                for ri,row in enumerate(ws.iter_rows(min_row=1,max_row=min(ws.max_row,12),values_only=True),1):
                    print("ROW",ri," | ".join("" if x is None else str(x) for x in row))
                if label == "census_commuting_flow_2020":
                    for ri,row in enumerate(ws.iter_rows(min_row=11,values_only=True),11):
                        if str(row[1]).strip() == "34212":
                            print("FLOW_EAST_HIROSHIMA",ri," | ".join("" if x is None else str(x) for x in row))
                elif label == "census_average_age_2020":
                    for ri,row in enumerate(ws.iter_rows(min_row=13,values_only=True),13):
                        if str(row[7]).strip() == "34212":
                            print("AGE_EAST_HIROSHIMA",ri,"ident",row[2],"old_code",row[4],"old_name",row[5],"new_code",row[7],"new_name",row[8],"avg",row[118])
                else:
                    for ri,row in enumerate(ws.iter_rows(values_only=True),1):
                        line=" | ".join("" if x is None else str(x) for x in row)
                        if "東広島市" in line or "34212" in line:
                            print("EAST_HIROSHIMA_ROW",ws.title,ri,line[:1200])
                            break
            book.close()
        else:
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
