#!/usr/bin/env python3
# MuseScore_General（MIT）の楽器を 1 音ずつ書き出して、楽器ごとに 1 つの mp3 と置き場の一覧を作る。要るもの：fluidsynth・ffmpeg・mido・numpy
# 使い方：make-samples.py <sf3> <出す先>。mp3 の頭のずれはブラウザで違うので、MARK 秒に小さな「カチ」を入れて、読み込んだ側がそこから数える
import json, os, subprocess, sys, wave
from concurrent.futures import ThreadPoolExecutor
import mido, numpy as np
SF, OUT = sys.argv[1], sys.argv[2]
SR, MARK, HEAD, GAP = 44100, 0.05, 0.25, 0.06
# 名前: (GM の番号, 低い音, 高い音, 何半音ごと, 鳴らす秒, 余韻の秒, 伸ばす楽器か)
TONES = {
  'piano': (0, 28, 96, 4, 3.0, .4, 0), 'glocken': (9, 72, 103, 5, 1.6, .3, 0), 'musicbox': (10, 60, 96, 5, 1.6, .3, 0),
  'accordion': (21, 48, 88, 4, 4.0, .2, 1), 'nylon': (24, 40, 84, 4, 2.2, .3, 0), 'steel': (25, 40, 84, 4, 2.2, .3, 0),
  'upright': (32, 28, 55, 3, 1.8, .2, 0), 'bass': (33, 28, 55, 3, 2.0, .2, 0), 'violin': (40, 55, 96, 4, 4.0, .3, 1),
  'cello': (42, 36, 67, 4, 4.0, .3, 1), 'pizz': (45, 36, 88, 5, .9, .2, 0), 'harp': (46, 36, 96, 5, 2.2, .3, 0),
  'strings': (48, 36, 88, 4, 4.5, .6, 1), 'trumpet': (56, 55, 88, 4, 3.5, .25, 1), 'tuba': (58, 28, 55, 4, 2.0, .2, 1),
  'mutetrumpet': (59, 55, 88, 4, 3.0, .2, 1), 'horn': (60, 41, 77, 4, 4.0, .3, 1), 'brass': (61, 43, 84, 4, 3.0, .3, 1),
  'sax': (66, 46, 80, 4, 3.5, .25, 1), 'oboe': (68, 58, 88, 4, 3.5, .25, 1), 'clarinet': (71, 50, 88, 4, 3.5, .25, 1),
  'piccolo': (72, 74, 103, 4, 2.5, .2, 1), 'flute': (73, 60, 96, 4, 4.0, .3, 1), 'shakuhachi': (77, 55, 86, 4, 3.5, .3, 1),
  'epiano': (4, 36, 88, 4, 3.0, .3, 0), 'organ': (16, 40, 88, 4, 3.0, .15, 1), 'eguitar': (27, 40, 84, 4, 2.4, .25, 0), 'mute': (28, 40, 76, 4, .5, .15, 0),
  'drive': (30, 40, 76, 4, 3.0, .2, 1), 'synbass': (38, 28, 55, 3, 2.0, .15, 1), 'square': (80, 48, 96, 4, 2.5, .15, 1), 'saw': (81, 48, 96, 4, 2.5, .15, 1),
  'pad': (89, 40, 84, 4, 4.5, .6, 1), 'synstr': (50, 40, 88, 4, 4.5, .5, 1), 'marimba': (12, 48, 96, 4, 1.0, .2, 0),
  'bassoon': (70, 34, 70, 4, 3.5, .25, 1), 'trombone': (57, 34, 74, 4, 3.5, .25, 1), 'cbass': (43, 28, 56, 4, 4.0, .4, 1), 'trem': (44, 40, 88, 4, 4.0, .4, 1),
  'timp': (47, 40, 58, 3, 1.8, .4, 0), 'choir': (52, 43, 84, 4, 4.5, .5, 1), 'strhi': (48, 88, 104, 4, 4.0, .5, 1), 'celesta': (8, 60, 108, 5, 1.8, .3, 0), 'cembalo': (6, 36, 88, 4, 2.0, .2, 0), 'pipeorgan': (19, 36, 96, 4, 4.0, .4, 1),
  'shamisen': (106, 48, 84, 4, 1.4, .2, 0), 'koto': (107, 48, 88, 4, 2.2, .3, 0),
}
KITS = {  # 名前: (ドラムの組, {呼び名: (番号, 秒)})
  'kit': (0, {'kick': (36, .6), 'stick': (37, .3), 'snare': (38, .5), 'clap': (39, .4), 'hat': (42, .25), 'hatpedal': (44, .25), 'hatopen': (46, .8), 'tom1': (50, .7), 'tom2': (48, .8), 'tom3': (45, .9), 'tom4': (43, 1.0), 'crash': (49, 2.2), 'ride': (51, 1.4), 'ridebell': (53, 1.4), 'tamb': (54, .35), 'cowbell': (56, .4), 'bongohi': (60, .4), 'bongolo': (61, .5), 'conga': (63, .6), 'cabasa': (69, .2), 'maracas': (70, .15), 'claves': (75, .2), 'blockhi': (76, .2), 'blocklo': (77, .25), 'triangle': (81, 1.4), 'trianglemute': (80, .25), 'shaker': (82, .2), 'sleigh': (83, .5), 'castanets': (85, .25)}),
  'e808': (25, {'kick': (36, .8), 'snare': (38, .5), 'clap': (39, .4), 'rim': (37, .3), 'hat': (42, .2), 'hatopen': (46, .7), 'crash': (49, 1.8), 'cowbell': (56, .4), 'shaker': (70, .2)}),
  'dance': (24, {'kick': (36, .6), 'snare': (38, .5), 'snare2': (40, .5), 'hat': (42, .2), 'hatopen': (46, .6), 'tom1': (50, .6), 'tom3': (45, .7), 'crash': (49, 1.8)}),
  'brush': (40, {'kick': (36, .6), 'tap': (38, .5), 'swish': (40, .5)}),
  'orch': (48, {'bassdrum': (36, 1.6), 'snare': (38, .5), 'roll': (40, .5), 'cymbal': (59, 2.4)}),
}
def render(name, hits, ch, prog, vel):
    mf = mido.MidiFile(ticks_per_beat=1000); tr = mido.MidiTrack(); mf.tracks.append(tr)
    tr.append(mido.MetaMessage('set_tempo', tempo=1000000))  # 1 拍 = 1 秒
    tr.append(mido.Message('program_change', channel=ch, program=prog))
    for c, v in ((7, 100), (11, 127), (10, 64), (91, 0), (93, 0)): tr.append(mido.Message('control_change', channel=ch, control=c, value=v))
    now, at, list_ = 0, HEAD, []
    for key, m, hold, tail in hits:
        t0 = round(at * 1000)
        tr.append(mido.Message('note_on', channel=ch, note=m, velocity=vel, time=t0 - now))
        tr.append(mido.Message('note_off', channel=ch, note=m, velocity=0, time=round(hold * 1000)))
        now = t0 + round(hold * 1000)
        list_.append((key, m, at, hold + tail)); at += hold + tail + GAP
    tr.append(mido.Message('note_on', channel=ch, note=0, velocity=0, time=300))
    mf.save(f'{name}.mid')
    subprocess.run(['fluidsynth', '-ni', '-q', '-g', '0.8', '-r', str(SR), '-o', 'synth.reverb.active=0', '-o', 'synth.chorus.active=0', '-F', f'{name}.wav', SF, f'{name}.mid'], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    with wave.open(f'{name}.wav') as w: x = np.frombuffer(w.readframes(w.getnframes()), np.int16).reshape(-1, 2).astype(float).mean(1)
    y = np.zeros(int((at + .1) * SR)); n = min(len(x), len(y)); y[:n] = x[:n]; out = np.zeros_like(y); table = []
    peak = np.abs(y).max(); k = 0.8 * 32767 / peak
    for key, m, a, d in list_:
        i, j = int(a * SR), int((a + d) * SR); s = y[i:j].copy()
        big = np.abs(s).max()
        on = int(np.argmax(np.abs(s) > big * .06)); on = max(0, on - int(.002 * SR))  # 音の立ち上がりまで詰める
        s = s[on:]; f = int(.05 * SR); s[-f:] *= np.linspace(1, 0, f); s[:44] *= np.linspace(0, 1, 44)
        out[i:i + len(s)] = s * k
        rms = np.sqrt(np.mean((s[:int(.3 * SR)] * k / 32767) ** 2))
        table.append([key, round(a, 4), round(len(s) / SR, 3), round(float(rms), 4)])
    p = int(MARK * SR); out[p:p + 3] = [32000, -32000, 16000]
    with wave.open(f'{name}-o.wav', 'wb') as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes(np.clip(out, -32767, 32767).astype(np.int16).tobytes())
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', f'{name}-o.wav', '-c:a', 'libmp3lame', '-b:a', '80k', '-ac', '1', f'{OUT}/{name}.mp3'], check=True)
    return name, table
def job(n):
    if n in KITS:
        prog, hs = KITS[n]; return render(n, [(k, m, s, .15) for k, (m, s) in hs.items()], 9, prog, 112)
    g, lo, hi, step, hold, tail, _ = TONES[n]
    return render(n, [(m, m, hold, tail) for m in range(lo, hi + 1, step)], 0, g, 96)
os.makedirs(OUT, exist_ok=True)
old = f'{OUT}/index.json'; OLD = json.load(open(old))['files'] if os.path.exists(old) else {}  # もうある楽器は作り直さない（作り直すときは mp3 を消す）
with ThreadPoolExecutor(6) as ex: got = dict(ex.map(job, [n for n in [*TONES, *KITS] if not os.path.exists(f'{OUT}/{n}.mp3') or not OLD])); got = {**OLD, **got}
json.dump({'mark': MARK, 'note': '[高さか呼び名, はじまりの秒, 長さの秒, はじめの 0.3 秒の強さ]。はじまりは mark からではなくファイルの頭から', 'hold': [n for n in TONES if TONES[n][6]], 'files': got}, open(f'{OUT}/index.json', 'w'), ensure_ascii=False, separators=(',', ':'))
