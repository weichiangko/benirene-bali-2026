#!/usr/bin/env python3
"""離線地圖：把 Overture Maps（OpenStreetMap 等，ODbL／CDLA）峇里島的資料整理成一個小檔案給網站用。
用法：python3 build.py <放 parquet 的資料夾> <輸出檔>    （parquet 用 get.py 下載）"""
import sys, json, gzip, math, struct, collections, re
import numpy as np, pyarrow.parquet as pq, shapely
from shapely import STRtree
from shapely.ops import linemerge
SRC, OUT = sys.argv[1], sys.argv[2]
W, S, E, N = 114.43, -8.93, 115.74, -8.04          # 峇里島＋佩尼達島
BITS = 26; U = 2 ** BITS                             # 座標單位：全世界 2^26 格，約 0.6 公尺
def proj(a):
    x = (a[:, 0] + 180) / 360 * U
    s = np.sin(np.radians(a[:, 1])); y = (0.5 - np.log((1 + s) / (1 - s)) / (4 * math.pi)) * U
    return np.column_stack([x, y])
load = lambda t: pq.read_table(f'{SRC}/{t}.parquet').to_pydict()
box = shapely.transform(shapely.box(W, S, E, N), proj); bx0, by0, bx1, by1 = box.bounds
geo = lambda wkbs: shapely.transform(shapely.from_wkb(wkbs), proj)
name = lambda n: ((n or {}).get('primary') or '').strip()
polys = lambda g: [p for p in shapely.get_parts(g) if p.geom_type == 'Polygon'] if g.geom_type != 'Polygon' else [g]
CELL = 2 ** (BITS - 12)                              # 面切成 z12 的格子，畫一張圖磚只畫碰得到的

# 圖層編號：0 陸地 1 沙灘 2 樹林 3 農田 4 公園球場 5 住宅區 6 濕地 7 水域 8 河 9 溪 10 主幹道 11 省道 12 次要 13 三級 14 一般 15 巷弄 16 步道
lay_hi = collections.defaultdict(list); lay_lo = collections.defaultdict(list)
def add_poly(k, g, tol, min_area, lo_area=None):
    g = shapely.make_valid(g)
    g = shapely.intersection(g, box)
    if g.is_empty: return
    for p in polys(g):
        if p.area < min_area: continue
        q = shapely.make_valid(shapely.simplify(p, tol))
        x0, y0, x1, y1 = q.bounds
        cx0, cy0, cx1, cy1 = [int(v // CELL) for v in (x0, y0, x1, y1)]
        if (cx0, cy0) == (cx1, cy1): cells = [q]
        else:
            b = 24; cells = [shapely.intersection(q, shapely.box(cx * CELL - b, cy * CELL - b, (cx + 1) * CELL + b, (cy + 1) * CELL + b)) for cx in range(cx0, cx1 + 1) for cy in range(cy0, cy1 + 1)]
        for c in cells: lay_hi[k] += polys(c) if not c.is_empty else []
        if lo_area and p.area > lo_area:
            lo = shapely.make_valid(shapely.simplify(p, 100)); lay_lo[k] += [r for r in polys(lo) if r.area > lo_area]
LA = load('land')
bali = [n for n in range(len(LA['id'])) if LA['class'][n] in ('land', 'islet', 'island') and LA['subtype'][n] == 'land']
# island 是整塊的峇里島；land 是切塊的，兩者重複，用整塊＋沒被包含的小島
G = {n: geo(LA['geometry'][n]) for n in bali if not name(LA['names'][n]).startswith(('Kepulauan', 'Jawa')) and LA['bbox'][n]['xmax'] > 114.7}
main = shapely.union_all([shapely.make_valid(g) for g in G.values() if g.geom_type in ('Polygon', 'MultiPolygon')])
add_poly(0, main, 2, 200, 6000)
M = 1 / (0.597 * math.cos(math.radians(8.5))); area = lambda m2: m2 * M * M   # 平方公尺 → 格²
FT = {'beach': 1, 'sand': 1, 'wood': 2, 'forest': 2, 'scrub': 2, 'wetland': 6}
for n in range(len(LA['id'])):
    k = FT.get(LA['class'][n])
    if k is not None: add_poly(k, geo(LA['geometry'][n]), 5, area(1500), area(400000))
LU = load('land_use')
UT = {'farmland': 3, 'meadow': 3, 'orchard': 2, 'park': 4, 'golf_course': 4, 'garden': 4, 'recreation_ground': 4, 'pitch': 4, 'cemetery': 4, 'residential': 5, 'commercial': 5, 'retail': 5, 'resort': 5, 'industrial': 5}
for n in range(len(LU['id'])):
    k = UT.get(LU['class'][n])
    if k is not None: add_poly(k, geo(LU['geometry'][n]), 5, area(2500), area(600000) if k != 5 else None)
WA = load('water'); lines = collections.defaultdict(list); wname = []
for n in range(len(WA['id'])):
    c, st = WA['class'][n], WA['subtype'][n]
    if st in ('ocean', 'physical', 'spring', 'human_made'): continue
    g = geo(WA['geometry'][n])
    if g.geom_type in ('Polygon', 'MultiPolygon'):
        add_poly(7, g, 3, area(300), area(200000))
        if st == 'lake' and name(WA['names'][n]): wname.append((name(WA['names'][n]), g.representative_point()))
    elif 'Line' in g.geom_type: lines[(8 if st == 'river' else 9, name(WA['names'][n]))].append(g)
SG = load('segment')
RT = {'motorway': 10, 'trunk': 10, 'primary': 11, 'secondary': 12, 'tertiary': 13, 'unclassified': 14, 'residential': 14, 'living_street': 15, 'service': 15, 'track': 15, 'unknown': 15, 'pedestrian': 16, 'path': 16, 'footway': 16, 'steps': 16, 'cycleway': 16}
gs = geo(SG['geometry'])
for n in range(len(gs)):
    if SG['subtype'][n] == 'road' and SG['class'][n] in RT: lines[(RT[SG['class'][n]], name(SG['names'][n]))].append(gs[n])
roadlab = []
for (k, nm), gg in lines.items():
    parts = [p for g in gg for p in shapely.get_parts(g)]
    parts = [p for p in parts if p.intersects(box) and p.length > 0]
    if not parts: continue
    m = linemerge(parts) if len(parts) > 1 else parts[0]
    for l in shapely.get_parts(m):
        if k >= 15 and l.length < 12 * M: continue
        q = shapely.simplify(l, 2.5 if k < 16 else 4)
        lay_hi[k].append(q)
        if k <= 13 and l.length > 150 * M: lay_lo[k].append(shapely.simplify(l, 60))
        if nm and 10 <= k <= 15: roadlab.append((k, nm, q))
        elif nm and k == 8 and l.length > 800 * M: roadlab.append((k, nm, q))

# ---- 標籤：每個標籤算出「從哪一級放大開始出現」。放大一級距離變兩倍，已經排好的不會再撞，所以一個數字就夠 ----
def tw(s, px): return sum(px if ord(c) > 0x2e80 else px * .56 for c in s)
cand = []   # (prio, minz, name, kind, x, y, angle, halfw, halfh, offx)
# kind：0 城市 1 鎮 2 村 3 聚落 4 湖 5 路名 6 河名 7 醫療 8 藥局 9 警察 10 銀行ATM 11 超商超市 12 加油 13 景點 14 吃的 15 住宿 16 其他
DV = load('division'); seen = set()
for n in range(len(DV['id'])):
    c, st, nm = DV['class'][n], DV['subtype'][n], name(DV['names'][n])
    if not nm or st in ('region', 'county', 'localadmin'): continue
    p = geo([DV['geometry'][n]])[0]
    if not p.intersects(box): continue
    k, z = {'city': (0, 8), 'town': (1, 10), 'village': (2, 12), 'hamlet': (3, 14)}.get(c, (3, 14))
    if (nm, int(p.x) >> 13, int(p.y) >> 13) in seen: continue
    seen.add((nm, int(p.x) >> 13, int(p.y) >> 13))
    pop = DV['population'][n] or 0; px = {0: 14, 1: 13, 2: 12, 3: 11}[k]
    cand.append(((k, -pop), z, nm, k, p.x, p.y, 0, tw(nm, px) / 2 + 6, px * .8, 0))
for nm, p in wname:
    if p.intersects(box): cand.append(((2, 0), 11, nm, 4, p.x, p.y, 0, tw(nm, 11) / 2 + 4, 8, 0))
PL = load('place')
CAT = {}
for k, z, cs in [(7, 13, 'hospital emergency_department emergency_or_urgent_care_facility'), (7, 14, 'primary_care_or_general_clinic medical_service'), (8, 14, 'pharmacy_and_drug_store'), (9, 14, 'police_station embassy'),
    (10, 15, 'atm bank_or_credit_union'), (11, 15, 'convenience_store superstore grocery_store supermarket'), (12, 14, 'gas_station fueling_station'),
    (13, 14, 'beach waterfall museum monument shopping_mall market farmers_market historic_site hindu_place_of_worship park'),
    (14, 16, 'restaurant cafe coffee_shop casual_eatery bar fast_food_restaurant bakery'), (15, 16, 'hotel resort lodging private_lodging')]:
    for c in cs.split(): CAT[c] = (k, z)
POL = re.compile(r'polisi|polsek|polres|polda|police|consul|konsul|embass|kedutaan', re.I)
gp = geo(PL['geometry']); dup = {}
BANK = re.compile(r'\b(atm|bank|bca|bni|bri|mandiri|cimb|money ?changer|bmc)\b', re.I)
SHOP = re.compile(r'indomaret|alfamart|circle ?k|mini ?mart|super ?market|pepito|bintang|coco|popular|market|7.?eleven|minimart|frestive|grand lucky|hypermart|lotte|carrefour|transmart', re.I)
MED = re.compile(r'hospital|rumah sakit|\brs\b|\brsu|\brsud|bimc|siloam|klinik|clinic|medical|puskesmas|medika|kasih ibu|prima medika', re.I)
for n in range(len(gp)):
    b, cf, nm = PL['basic_category'][n], PL['confidence'][n] or 0, name(PL['names'][n])
    if b not in CAT or not nm or len(nm) > 48 or PL['operating_status'][n] in ('permanently_closed',): continue
    k, z = CAT[b]
    if k == 10 and not BANK.search(nm): continue
    if k == 11 and not SHOP.search(nm): continue
    if k == 7 and not MED.search(nm): continue
    if k == 9 and not POL.search(nm): continue
    if cf < (.55 if k in (7, 8, 9, 11, 12) else .7 if k == 10 else .93 if k in (13, 14) else .95): continue
    p = gp[n]
    if not p.intersects(box): continue
    nm = re.sub(r'\s+', ' ', nm)
    if len(nm) > 34: nm = nm[:32].rstrip() + '…'
    key = nm.lower()
    if any(abs(p.x - x) < 200 and abs(p.y - y) < 200 for x, y in dup.get(key, [])): continue
    dup.setdefault(key, []).append((p.x, p.y))
    # 圓點在位置上，字在右邊：碰撞框往右偏
    w = tw(nm, 11); cand.append(((k if k in (7, 8, 9) else 10 + (k in (13,)) * 1 + (k in (14,)) * 2 + (k in (15,)) * 3, -cf), z, nm, k, p.x, p.y, 0, (w + 16) / 2, 7.5, (w + 4) / 2))
for k, nm, l in roadlab:
    L = l.length; step = 900 * M; cnt = max(1, int(L // step))
    for i in range(cnt):
        d = L * (i + .5) / cnt
        cand.append(((4 if k <= 13 else 20, k, -L), {10: 11, 11: 12, 12: 12, 13: 13, 14: 15, 15: 16, 8: 13}[k], nm, 5 if k != 8 else 6, l, d, None, tw(nm, 10.5) / 2 + 6, 7, 0))
cand.sort(key=lambda c: c[0])
grid = {}; placed = []; left = cand
for z in range(8, 19):
    f = 2 ** (8 + z - BITS); grid = {}; G_ = 64
    def cells(b): return [(i, j) for i in range(int(b[0] // G_), int(b[2] // G_) + 1) for j in range(int(b[1] // G_), int(b[3] // G_) + 1)]
    def hit(b): return any(b[0] < o[2] and o[0] < b[2] and b[1] < o[3] and o[1] < b[3] for c in cells(b) for o in grid.get(c, ()))
    def put(b):
        for c in cells(b): grid.setdefault(c, []).append(b)
    def bb(x, y, a, hw, hh, ox):
        c, s = abs(math.cos(a)), abs(math.sin(a)); ex, ey = hw * c + hh * s, hw * s + hh * c
        return (x * f + ox - ex, y * f - ey, x * f + ox + ex, y * f + ey)
    names_at = collections.defaultdict(list)
    for q in placed:
        put(bb(*q[2:8]))
        if q[1] in (5, 6): names_at[q[0]].append((q[2] * f, q[3] * f))
    rest = []
    for c in left:
        pr, mz, nm, k, x, y, a, hw, hh, ox = c
        if z < mz: rest.append(c); continue
        if k in (5, 6):
            l, d = x, y; need = hw * 2 / f
            if l.length < need * .85: rest.append(c); continue
            p0, p1 = l.interpolate(max(0, d - need / 2)), l.interpolate(min(l.length, d + need / 2))
            if math.hypot(p1.x - p0.x, p1.y - p0.y) < need * .8: rest.append(c); continue
            pm = l.interpolate(d); a = math.atan2(p1.y - p0.y, p1.x - p0.x)
            if a > math.pi / 2: a -= math.pi
            if a <= -math.pi / 2: a += math.pi
            mx, my = pm.x, pm.y
            if any(math.hypot(mx * f - i, my * f - j) < 420 for i, j in names_at[nm]): rest.append(c); continue
            if l.distance(shapely.Point((p0.x + p1.x) / 2, (p0.y + p1.y) / 2)) * f > 4: rest.append(c); continue
            x, y = mx, my
        b = bb(x, y, a, hw, hh, ox)
        if hit(b): rest.append(c); continue
        put(b); placed.append((nm, k, x, y, a, hw, hh, ox, z))
        if k in (5, 6): names_at[nm].append((x * f, y * f))
    left = rest
print('labels', len(placed), 'left', len(left), collections.Counter(p[8] for p in placed), collections.Counter(p[1] for p in placed))

# 東亞海岸線（Natural Earth，公有領域）：飛機那段縮得很小時才看得到陸地
wl = json.load(open(f'{SRC}/world.json')); far = []
for ring in wl:
    g = shapely.Polygon(ring); g = shapely.make_valid(g).intersection(shapely.box(85, -20, 155, 45))
    for p in polys(g) if not g.is_empty else []:
        p = shapely.transform(p, proj)
        if p.area > 4e8: far += polys(shapely.make_valid(shapely.simplify(p, 6000)))

# ---- 編碼：變長整數＋相對座標 ----
out = bytearray()
def vi(v):
    while v > 127: out.append(v & 127 | 128); v >>= 7
    out.append(v)
zz = lambda v: vi(v << 1 if v >= 0 else (-v << 1) - 1)
def morton(x, y):
    r = 0
    for i in range(16): r |= ((int(x) >> (10 + i)) & 1) << (2 * i) | ((int(y) >> (10 + i)) & 1) << (2 * i + 1)
    return r
def section(items):
    rings = []
    for g in items:
        if g.geom_type == 'Polygon': rings.append([np.asarray(r.coords)[:-1] for r in [g.exterior, *g.interiors]])
        elif g.geom_type == 'LineString': rings.append([np.asarray(g.coords)])
    rings.sort(key=lambda r: morton(*r[0][0])); vi(len(rings)); px = py = 0; pts = 0
    for r in rings:
        vi(len(r))
        for a in r:
            q = np.rint(a).astype(np.int64); keep = np.ones(len(q), bool); keep[1:] = np.any(np.diff(q, axis=0) != 0, axis=1); q = q[keep]
            vi(len(q)); pts += len(q)
            for x, y in q.tolist(): zz(x - px); zz(y - py); px, py = x, y
    return pts
info = {}
for tag, L in (('far', {0: far}), ('lo', lay_lo), ('hi', lay_hi)):
    vi(len(L))
    for k in sorted(L): vi(k); a = len(out); n = section(L[k]); info[f'{tag}{k}'] = (len(L[k]), n, len(out) - a)
names = {}; placed.sort(key=lambda p: morton(p[2], p[3])); vi(len(placed)); px = py = 0
for nm, k, x, y, a, hw, hh, ox, z in placed:
    x, y = round(x), round(y); vi(names.setdefault(nm, len(names))); vi(k); vi(z); zz(x - px); zz(y - py); px, py = x, y
    if k in (5, 6): zz(round(math.degrees(a)))
head = json.dumps({'v': 1, 'bounds': [W, S, E, N], 'release': '2026-12-16.0', 'names': list(names)}, ensure_ascii=False, separators=(',', ':')).encode()
raw = struct.pack('<I', len(head)) + head + bytes(out)
open(OUT, 'wb').write(gzip.compress(raw, 9, mtime=0))
for k, v in info.items(): print(k, v)
print('names', len(names), len(head), 'raw', len(raw), 'gz', len(gzip.compress(raw, 9)))
