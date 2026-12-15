"""Stream October 2024 IBB validations, keep no raw data."""
import csv, requests, datetime, io, json, collections, statistics
from pathlib import Path
url='https://data.ibb.gov.tr/dataset/a6855ce7-4092-40a5-82b5-34cf3c7e36e3/resource/ea8daee8-62e4-4c42-903f-15b5e372d902/download/hourly_transportation_202410.csv'
totals=collections.defaultdict(collections.Counter)
dates=set()
with requests.get(url,stream=True,timeout=30) as r:
    r.raise_for_status()
    r.raw.decode_content=True
    rows=csv.reader(io.TextIOWrapper(r.raw,encoding='utf-8-sig',errors='replace'))
    head=next(rows)
    assert head[6]=='number_of_passage' and head[11]=='line_name'
    for row in rows:
        if not row: continue
        date=row[0]
        if date not in dates:
            dates.add(date)
            print(date,flush=True)
        if datetime.date.fromisoformat(date).weekday()>=5: continue
        line=row[11].strip().upper()
        if line:totals[line][date,int(row[1])]+=int(row[6])
data={}
for line,counts in totals.items():
    medians={}
    for hour in range(24):
        samples=[counts[d,hour] for d in dates if counts[d,hour]>0]
        if len(samples)>=3:medians[hour]=statistics.median(samples)
    if len(medians)<5:continue
    profile=[None]*24
    for h,value in medians.items():
        profile[h]=round(100*sum(other<value for other in medians.values())/(len(medians)-1))
    data[line]=profile
print(len(data))
Path(__file__).with_name('demand-data.js').write_text('export default '+json.dumps(data,sort_keys=True,separators=(',',':'))+'\n')
