#!/usr/bin/env python3
# 権利の切れた曲の、全パートの入った MIDI から、太鼓ビートで鳴らすデータ（public/scores/<id>.json）を作る。要るもの：mido
# 使い方：make-scores.py <元の MIDI のフォルダ> <一覧 scores-src.json> <出す先> [旋律の手がかり mel.json]
import bisect, collections, json, math, os, re, sys
from multiprocessing import Pool
import mido
T = 48            # 1 拍（4 分音符）の細かさ
VOICES = 36       # 同時に鳴らす音の上限
SRC, LIST, OUT = sys.argv[1:4]
MEL = json.load(open(sys.argv[4])) if len(sys.argv) > 4 else {}
NAMES = [(r'pi[ck]+olo', 'piccolo'), (r'^fl|flaut|flute|flûte|fløyte|recorder', 'flute'), (r'obo|hautb|english horn|corno ingl|cor angl', 'oboe'), (r'clari|klari', 'clarinet'),
  (r'sax', 'sax'), (r'basso+n|fagot', 'bassoon'), (r'tromb|cimbasso|euphon|posaun', 'trombone'), (r'tuba', 'tuba'), (r'trump|tromp|bugle|cornet|tromba', 'trumpet'),
  (r'horn|corn[oi]\b|^cor\b', 'horn'), (r'banda', 'brass'), (r'timp|pauk|timbal', 'timp'), (r'glock', 'glocken'), (r'celest', 'celesta'), (r'marimba|xylo', 'marimba'), (r'harpsi|cembal|continuo', 'cembalo'), (r'harp', 'harp'), (r'organ', 'pipeorgan'),
  (r'contrabas|contreb|double b|kontrab|^basses', 'cbass'), (r'violonc|cello', 'vc'), (r'violin|fiolin|viola|brats|strings', 'vn'),
  (r'sopran|\balt[o]?\b|tenor|bariton|^bass$|chor|ramfis|priest|voice|sing|slaves|people', 'choir')]
PROG = {0: 'piano', 6: 'cembalo', 8: 'celesta', 9: 'glocken', 10: 'musicbox', 11: 'glocken', 12: 'marimba', 13: 'marimba', 14: 'glocken', 19: 'pipeorgan', 24: 'nylon', 25: 'steel', 32: 'cbass', 40: 'vn', 41: 'vn', 42: 'vc', 43: 'cbass', 44: 'trem', 45: 'pizz', 46: 'harp', 47: 'timp',
  48: 'strings', 49: 'strings', 52: 'choir', 53: 'choir', 56: 'trumpet', 57: 'trombone', 58: 'tuba', 59: 'trumpet', 60: 'horn', 61: 'brass', 64: 'sax', 65: 'sax', 66: 'sax', 67: 'sax', 68: 'oboe', 69: 'oboe', 70: 'bassoon', 71: 'clarinet', 72: 'piccolo', 73: 'flute', 74: 'flute', 75: 'flute'}
RANGE = {'piano': (28, 96), 'strings': (36, 104), 'strhi': (88, 104), 'trem': (40, 88), 'pizz': (36, 88), 'cbass': (28, 55), 'violin': (55, 96), 'cello': (36, 67), 'flute': (60, 96), 'piccolo': (74, 103), 'oboe': (58, 88), 'clarinet': (50, 88), 'bassoon': (34, 70),
  'sax': (46, 80), 'horn': (41, 77), 'trumpet': (55, 88), 'trombone': (34, 72), 'tuba': (28, 55), 'brass': (43, 84), 'timp': (40, 57), 'choir': (43, 84), 'harp': (28, 100), 'celesta': (60, 108), 'glocken': (72, 103), 'marimba': (48, 96), 'cembalo': (36, 88), 'pipeorgan': (36, 96), 'nylon': (40, 84), 'musicbox': (60, 96), 'steel': (40, 84)}
WEIGHT = {'tuba': .8, 'trombone': .78, 'trumpet': .85, 'brass': .8, 'horn': .85, 'timp': .85, 'cbass': .95, 'choir': .8, 'piccolo': .7, 'strings': 1, 'piano': 1, 'sax': .8, 'pipeorgan': .8, 'cembalo': .7, 'glocken': .7}
def fix(s):
    try: return s.encode('latin1').decode('utf8')
    except Exception: return s
def drum(name, n):
    s = name.lower()
    if 'triang' in s and 'cymb' not in s: return ('kit', 'triangle')
    if re.search('tamb', s): return ('kit', 'tamb')
    if re.search('castan', s): return ('kit', 'castanets')
    if re.search('snare|side dr|petite', s): return ('orch', 'snare')
    if re.search('cymb|bekken|piatti', s) and not re.search('drum', s): return ('orch', 'cymbal')
    if re.search('bass ?drum|basstrom|gran cassa', s) and 'cymb' not in s: return ('orch', 'bassdrum')
    return {35: ('orch', 'bassdrum'), 36: ('orch', 'bassdrum'), 41: ('orch', 'bassdrum'), 43: ('orch', 'bassdrum'), 38: ('orch', 'snare'), 40: ('orch', 'snare'), 37: ('kit', 'stick'), 49: ('orch', 'cymbal'), 57: ('orch', 'cymbal'), 59: ('orch', 'cymbal'), 51: ('orch', 'cymbal'), 52: ('orch', 'cymbal'), 55: ('orch', 'cymbal'),
            54: ('kit', 'tamb'), 81: ('kit', 'triangle'), 80: ('kit', 'trianglemute'), 85: ('kit', 'castanets'), 42: ('kit', 'hat'), 46: ('kit', 'hatopen'), 83: ('kit', 'sleigh'), 76: ('kit', 'blockhi'), 77: ('kit', 'blocklo')}.get(n)
def load(path):
    m = mido.MidiFile(path, clip=True); q = m.ticks_per_beat; tracks, tempos, sigs, last = [], [], [], {}
    for t in m.tracks:
        now, on, prog, ns, name = 0, {}, {}, [], ''
        for e in t:
            now += e.time
            if e.type == 'track_name': name = name or fix(e.name).strip()
            elif e.type == 'program_change': prog[e.channel] = e.program
            elif e.type == 'set_tempo': tempos.append((now / q, 6e7 / e.tempo))
            elif e.type == 'time_signature': sigs.append((now / q, e.numerator * 4 / e.denominator))
            elif e.type == 'note_on' and e.velocity: on.setdefault((e.channel, e.note), []).append((now, e.velocity, prog.get(e.channel)))
            elif e.type in ('note_on', 'note_off'):
                k = on.get((e.channel, e.note))
                if k: s, v, p = k.pop(0); ns.append([s / q, max(.05, (now - s) / q), e.note, v, e.channel, p])
        if prog: last[name] = dict(prog)
        for x in ns:
            if x[5] is None: x[5] = last.get(name, {}).get(x[4], next(iter(last.get(name, {}).values()), 0))
        if ns: tracks.append((name, sorted(ns)))
    tempos.sort(); sigs.sort()
    if not tempos or tempos[0][0] > 0: tempos.insert(0, (0, 120))
    return tracks, tempos, sigs or [(0, 4)]
def top(ns):  # いちばん上の線。上の音がのびているあいだの下の音は数えない
    best = {}
    for x in ns:
        k = round(x[0] * T)
        if k not in best or x[2] > best[k][2]: best[k] = x
    out = []
    for k in sorted(best):
        x = best[k]
        if out and out[-1][0] + out[-1][1] > x[0] + .1 and out[-1][2] > x[2] + 2: continue
        out.append(x)
    return out
def iv(p, n=5): return [tuple(b - a for a, b in zip(p[i:], p[i + 1:i + n + 1])) for i in range(len(p) - n)]
def work(s):
    tracks, tempos, sigs = load(os.path.join(SRC, s['file']))
    if s.get('bpm'): k = s['bpm'] / tempos[0][1]; tempos = [(b, v * k) for b, v in tempos]
    end = max(x[0] + x[1] for _, ns in tracks for x in ns)
    bars, i = [0.0], 0
    while bars[-1] < end - 1e-6:
        while i + 1 < len(sigs) and sigs[i + 1][0] <= bars[-1] + 1e-6: i += 1
        nxt = bars[-1] + sigs[i][1]
        if i + 1 < len(sigs) and sigs[i + 1][0] < nxt - 1e-6: nxt = sigs[i + 1][0]
        bars.append(nxt)
    def clock(b):
        t, pb, pv = 0, 0, tempos[0][1]
        for tb, v in tempos[1:]:
            if tb >= b: break
            t += (tb - pb) * 60 / pv; pb, pv = tb, v
        return t + (b - pb) * 60 / pv
    # 楽器
    solo = s.get('solo', {}); parts, hits = [], []
    strings = sum(1 for n, ns in tracks if any(x[5] in (40, 41, 42, 43, 44, 45, 48) and x[4] != 9 for x in ns))
    known = lambda name: any(re.search(k, name, re.I) for k in solo) or any(re.search(k, name.lower()) for k, _ in NAMES)
    for name, ns in tracks:
        by = collections.defaultdict(list)
        for x in ns:
            if x[4] == 9 and not known(name):
                h = drum(name, x[2])
                if h: hits.append((x[0], *h, x[3]))
                continue
            inst = next((v for k, v in solo.items() if re.search(k, name, re.I)), None)
            if not inst and x[5] in (44, 45): inst = PROG[x[5]]
            if not inst and not s.get('byprog'): inst = next((v for k, v in NAMES if re.search(k, name.lower())), None)
            if inst == 'choir' and x[5] in (40, 41, 42, 43, 48): inst = 'vn'  # フランス語の Alto はヴィオラ
            inst = inst or PROG.get(x[5], 'piano')
            if inst == 'vn': inst = 'strings' if strings >= 4 or x[5] == 48 else 'violin'
            if inst == 'vc': inst = 'strings' if strings >= 4 or x[5] == 48 else 'cello'
            by[inst].append(x)
        for inst, xs in by.items(): parts.append([name, inst, xs])
    lines = [top(p[2]) for p in parts]
    # 旋律の手がかりとの一致
    key = set(iv([x[2] for x in MEL.get(s['id'], [])])); hit_at = []
    marks = []
    for L in lines:
        m = set()
        if key:
            for j, g in enumerate(iv([x[2] for x in L])):
                if g in key: m.update(range(j, j + 6))
        marks.append(m); hit_at += [L[j][0] for j in m]
    nb = len(bars) - 1; bar_of = lambda b: min(nb - 1, max(0, bisect.bisect_right(bars, b + 1e-6) - 1))
    # どこから・どこまで
    first = 0
    if s.get('from') == 'theme' and hit_at:
        c = collections.Counter(bar_of(b) for b in hit_at); win = {b: sum(min(c[b + i], 12) for i in range(8)) for b in c}
        first = max(0, min(b for b in win if win[b] >= .6 * max(win.values()) and c[b]) - s.get('lead_bars', 0))
    elif isinstance(s.get('from'), int): first = s['from']
    else: first = bar_of(min(x[0] for p in parts for x in p[2]))
    t0, stop, fade = clock(bars[first]), nb, s.get('fade', 0)
    allns = sorted((x for p in parts for x in p[2]), key=lambda x: x[0]); ons = sorted({round(x[0], 3) for x in allns})
    if isinstance(s.get('to'), int): stop = min(nb, s['to'])
    elif clock(bars[nb]) - t0 > s.get('max', 200):
        want = s.get('len', 140); pick = []
        for j in range(first + 4, nb):
            sec = clock(bars[j]) - t0
            if not want - 35 <= sec <= want + 35: continue
            b = bars[j]; cross = sum(1 for x in allns if x[0] < b - .01 and x[0] + x[1] > b + .1)
            prev = ons[bisect.bisect_left(ons, b - .01) - 1]; quiet = (clock(b) - clock(prev))
            busy = lambda a, z: sum(1 for x in allns if a <= x[0] < z) / max(.1, z - a)
            change = abs(math.log((busy(b, bars[min(nb, j + 2)]) + .3) / (busy(bars[max(0, j - 2)], b) + .3)))
            pick.append((min(1.5, quiet) * 2 + change - cross * .12 + (.5 if (j - first) % 8 == 0 else 0) + (.3 if (j - first) % 4 == 0 else 0) - abs(sec - want) / 60, j, quiet))
        if pick:
            _, stop, quiet = max(pick); fade = 0 if quiet > .6 else 2.5
    b0, b1 = bars[first], bars[stop]; inside = lambda x: b0 - 1e-6 <= x[0] < b1 - .02
    barAt = [round((b - b0) * T) for b in bars[first:stop + 1]]
    # 旋律（叩く手がかり）：小節ごとに、いちばん旋律らしいパート
    onset = collections.defaultdict(set)
    for p in parts:
        for x in p[2]: onset[(round(x[0] * T), x[2] % 12)].add(id(p))
    vels = sorted(x[3] for p in parts for x in p[2]); vlo, vhi = vels[len(vels) // 20], vels[-1 - len(vels) // 50]; flat = len(set(vels)) <= 12 or vhi - vlo < 12
    per = [[[] for _ in range(nb)] for _ in lines]
    for a, L in enumerate(lines):
        for j, x in enumerate(L): per[a][bar_of(x[0])].append((j, x))
    def salient(a, b):
        xs = per[a][b]; n = len(xs); name, inst, _ = parts[a]
        if not n or inst in ('timp', 'cbass', 'tuba'): return -3
        ps = [x[2] for _, x in xs]
        r = min(n, 6) / 6 + max(-.6, min(1, (sum(ps) / n - 60) / 22)) + .9 * len(set(ps)) / n + (0 if flat else .8 * (sum(x[3] for _, x in xs) / n - vlo) / max(1, vhi - vlo))
        r += .8 * sum(len(onset[(round(x[0] * T), x[2] % 12)]) > 1 for _, x in xs) / n
        if n > 14: r -= .5
        if any(re.search(k, name, re.I) for k in solo): r += 2.5
        return r + 3 * sum(j in marks[a] for j, _ in xs) / n
    score = [[salient(a, b) for a in range(len(lines))] for b in range(first, stop)]
    cost, back = list(score[0]), []
    for row in score[1:]:
        m = max(range(len(cost)), key=cost.__getitem__); back.append([a if cost[a] >= cost[m] - .9 else m for a in range(len(cost))])
        cost = [max(cost[a], cost[m] - .9) + row[a] for a in range(len(cost))]
    way = [max(range(len(cost)), key=cost.__getitem__)]
    for r in reversed(back): way.append(r[way[-1]])
    way.reverse(); lead = []
    for k, a in enumerate(way):
        b = first + k; got = [x for _, x in per[a][b] if inside(x)]
        spots = sorted([bars[b]] + [x[0] + min(x[1], 1.5) for x in got] + [bars[b + 1]])
        for o in sorted(range(len(lines)), key=lambda o: -score[k][o])[:4]:  # 1.5 拍より長いあきは、次に旋律らしいパートで埋める
            if o == a or score[k][o] < .6: continue
            for _, x in per[o][b]:
                if inside(x) and all(abs(x[0] - y[0]) > .2 for y in got) and not any(y[0] - .2 < x[0] < y[0] + max(1.5, y[1]) for y in got): got.append(x)
        lead += sorted(got, key=lambda x: x[0])
    lead = [x for i, x in enumerate(lead) if i == 0 or x[0] > lead[i - 1][0] + .01]; isLead = {id(x) for x in lead}
    leadKey = {(round(x[0] * T), x[2]) for x in lead}
    # 強さ
    def level(x, inst, main, b):
        if flat:
            pos = x[0] - bars[b]; v = .58 + (.12 if pos < .02 else .05 if abs(pos - round(pos)) < .02 else 0) + .1 * (busyBar[b] - .5)
        else: v = .32 + .6 * max(0, min(1.05, (x[3] - vlo) / max(1, vhi - vlo)))
        return max(4, min(99, round(100 * v * WEIGHT.get(inst, .9) * (1.12 if main else .78 if inst != 'piano' else .72))))
    cnt = collections.Counter(bar_of(x[0]) for x in allns); big = max(cnt.values()); busyBar = [cnt[b] / big for b in range(nb)]
    events = {}
    for name, inst, xs in parts:
        lo, hi = RANGE[inst]
        for x in xs:
            if not inside(x): continue
            m = x[2]
            while m > hi + 3: m -= 12
            while m < lo - 3: m += 12
            ins = 'strhi' if inst == 'strings' and m > 90 else inst  # 弦の高いところは別の録音
            on = round((x[0] - b0) * T); d = max(3, round(min(x[1], b1 - x[0]) * T)); main = id(x) in isLead or (on + round(b0 * T), x[2]) in leadKey
            v = level(x, inst, main, bar_of(x[0])); k = (on, ins, m)
            if k in events: e = events[k]; e[3] = min(99, e[3] + 4); e[1] = max(e[1], d); e[4] = e[4] or main  # 同じ楽器の同じ音は 1 つに
            else: events[k] = [on, d, m, v, main, ins]
    evs = sorted(events.values(), key=lambda e: (e[0], not e[4], -e[3])); keep, live, cut = [], [], 0
    for e in evs:
        live = [y for y in live if y[0] + y[1] > e[0]]
        if len(live) >= VOICES and not e[4]:
            twin = any(y[2] % 12 == e[2] % 12 for y in live)
            if twin or len(live) >= VOICES + 6: cut += 1; continue
        keep.append(e); live.append(e)
    by = collections.defaultdict(list)
    for e in keep: by[e[5]].append(e)
    def pack(xs):
        out, p = [], 0
        for on, d, m, v, main, _ in xs: out += [on - p, d, m, v + (100 if main else 0)]; p = on
        return out
    hv = [h for h in hits if inside(h)]; hout = {}
    for h in hv: hout[(round((h[0] - b0) * T), h[1], h[2])] = round(min(90, 20 + .6 * h[3]))
    tp = [[0, round(next((v for b, v in reversed(tempos) if b <= b0 + 1e-6), tempos[0][1]), 2)]] + [[round((b - b0) * T), round(v, 2)] for b, v in tempos if b0 < b < b1]
    sec = clock(b1) - t0
    data = {'v': 1, 'id': s['id'], 't': T, 'barAt': barAt, 'tempos': tp, 'fade': fade, 'lead': pack([[round((x[0] - b0) * T), max(3, round(min(x[1], b1 - x[0]) * T)), x[2], 50, False, 0] for x in lead]),
            'parts': {k: pack(v) for k, v in sorted(by.items())}, 'hits': [[a, b, c, v] for (a, b, c), v in sorted(hout.items())]}
    json.dump(data, open(f"{OUT}/{s['id']}.json", 'w'), separators=(',', ':'), ensure_ascii=False)
    poly = 0; live = []
    for e in keep: live = [y for y in live if y[0] + y[1] > e[0]] + [e]; poly = max(poly, len(live))
    gaps = [clock(b[0]) - clock(a[0]) for a, b in zip(lead, lead[1:])]
    return dict(id=s['id'], sec=round(sec), bars=f'{first}-{stop}/{nb}', notes=len(keep), cut=cut, poly=poly, lead=len(lead), lps=round(len(lead) / sec, 2), gap=round(max(gaps), 1), start=round(clock(lead[0][0]) - t0, 1), flat=flat, fade=fade, kb=round(os.path.getsize(f"{OUT}/{s['id']}.json") / 1024), inst=list(by), hit=len(hout), theme=len({round(b, 2) for b in hit_at if b0 <= b < b1}))
if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True); src = json.load(open(LIST)); src = src if len(sys.argv) < 6 else [s for s in src if s['id'] in sys.argv[5].split(',')]
    def safe(s): pass
    with Pool(8) as p: got = p.map(work, src, 1)
    for g in got: print(' '.join(f'{k}={",".join(v) if isinstance(v, list) else v}' for k, v in g.items()))
