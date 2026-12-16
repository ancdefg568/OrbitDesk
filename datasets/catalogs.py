from concurrent.futures import ThreadPoolExecutor
import json,urllib.request as u,sys,pathlib,time,random
from pathlib import Path
sites={'WH':(114.293,30.556,'武汉 · 长江汉江交汇处'),'SH':(121.336,31.197,'上海 · 虹桥机场'),'PY':(116.25,29.21,'江西 · 鄱阳湖'),'GZ':(113.318,23.109,'广州 · 珠江'),'BJ':(116.585,40.08,'北京 · 首都机场'),'QD':(120.256,36.075,'青岛 · 胶州湾')}
sets={'S2':'sentinel-2-l2a','L8':'landsat-c2-l2','S1':'sentinel-1-rtc'}
def fetch(url,interval=None,tries=4):
 for i in range(tries):
  try:
   hdr={'Range':'bytes=%d-%d'%interval} if interval else {}
   with u.urlopen(u.Request(url,headers=hdr),timeout=20) as r:
    if interval and (r.status!=206 or not r.headers['Content-Range'].startswith('bytes %d-'%interval[0])):raise ValueError('invalid byte range')
    return r.read()
  except Exception as err:
   if i==tries-1:raise
   time.sleep(.3+random.random())

