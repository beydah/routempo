"""Regenerate history-data.js with Python 3 and requests. No geocoded user data."""
import datetime, json, statistics, collections, time
from pathlib import Path
import requests
cells='sxk974 sxk97w sxk9es sxk9sn sxk9s9 sxk9mp sxk9jp sxk9hq sxk9n2 sxk928 sxk93x sxk3jv'.split()
api='https://data.ibb.gov.tr/api/3/action/'
def read(action,**params):
    response=requests.get(api+action,params=params,timeout=30)
    response.raise_for_status()
    return response.json()['result']
resources=read('package_show',id='hourly-traffic-density-data-set')['resources']
speeds=collections.defaultdict(list)
for i in range(2,14):
    month='2024%02d'%i if i<=12 else '202501'
    resource=next(r for r in resources if month in r['url'])
    result=read('datastore_search',resource_id=resource['id'],filters=json.dumps({'GEOHASH':cells}),limit=10000,fields='GEOHASH,DATE_TIME,AVERAGE_SPEED')
    print(month,result['total'],flush=True)
    assert len(result['records'])==result['total']>0
    for row in result['records']:
        dt=datetime.datetime.fromisoformat(row['DATE_TIME'])
        assert dt.strftime('%Y%m')==month and row['GEOHASH'] in cells
        speed=float(row['AVERAGE_SPEED'])
        if speed>0:
            speeds[(dt.weekday()>=5,dt.hour,row['GEOHASH'])].append(speed)
    time.sleep(1)
data=[]
for weekend in [False,True]:
    for h in range(24):
        samples=[speeds[(weekend,h,c)] for c in cells]
        assert all(len(s)>=30 for s in samples)
        data.append([round(statistics.mean(statistics.median(s) for s in samples),1),sum(map(len,samples))])
Path(__file__).with_name('history-data.js').write_text('// IBB Istanbul open data. Derived with build-history.py\nexport default '+json.dumps(data)+'\n')
