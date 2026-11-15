#!/usr/bin/env python3
# Regenerate with: python3 scripts/draw-horse.py src/components/horse-art.ts
"""Generates the hand-inked horse as tapered brush strokes.

Every line is a filled shape: thick in the middle, thin at the ends, with a
little wobble in width, the way a dip pen or brush lays ink. Output is a TS
module with path data for a detailed version and a bold small-size version.
"""
import math, random, json, sys

random.seed(7)

def catmull(pts, n=48):
    out = []
    P = [pts[0]] + pts + [pts[-1]]
    segs = len(pts) - 1
    for i in range(segs):
        p0, p1, p2, p3 = P[i], P[i + 1], P[i + 2], P[i + 3]
        steps = max(4, n // segs)
        for k in range(steps):
            t = k / steps
            t2, t3 = t * t, t * t * t
            x = 0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3)
            y = 0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3)
            out.append((x, y))
    out.append(pts[-1])
    return out

def profile(u, kind):
    if kind == 'mid':
        return math.sin(math.pi * u) ** 0.55
    if kind == 'start':  # heavy at the start, flicks out
        return (1 - u) ** 0.7 * min(1, u * 8 + 0.35)
    if kind == 'end':
        return u ** 0.7 * min(1, (1 - u) * 8 + 0.35)
    if kind == 'even':
        return min(1, u * 10, (1 - u) * 10) * 0.95 + 0.05
    return 1

def stroke(pts, w, kind='mid', wobble=0.12, n=36):
    c = catmull(pts, n)
    L, R = [], []
    m = len(c)
    phase = random.random() * 6
    for i, (x, y) in enumerate(c):
        a = c[max(i - 1, 0)]
        b = c[min(i + 1, m - 1)]
        dx, dy = b[0] - a[0], b[1] - a[1]
        d = math.hypot(dx, dy) or 1
        nx, ny = -dy / d, dx / d
        u = i / (m - 1)
        ww = w * profile(u, kind) * (1 + wobble * math.sin(phase + u * 9.0) * 0.5 + wobble * (random.random() - 0.5) * 0.4)
        ww = max(ww, 0.12)
        L.append((x + nx * ww / 2, y + ny * ww / 2))
        R.append((x - nx * ww / 2, y - ny * ww / 2))
    poly = L + R[::-1]
    return 'M' + 'L'.join(f'{x:.1f} {y:.1f}' for x, y in poly) + 'Z'

def ell(cx, cy, rx, ry, rot=0):
    r = math.radians(rot)
    pts = []
    for k in range(24):
        t = 2 * math.pi * k / 24
        x, y = rx * math.cos(t), ry * math.sin(t)
        pts.append((cx + x * math.cos(r) - y * math.sin(r), cy + x * math.sin(r) + y * math.cos(r)))
    return 'M' + ' L'.join(f'{x:.1f} {y:.1f}' for x, y in pts) + ' Z'

def bez(p0, p1, p2, p3, n=12):
    out = []
    for k in range(n + 1):
        t = k / n
        u = 1 - t
        out.append((u**3*p0[0] + 3*u*u*t*p1[0] + 3*u*t*t*p2[0] + t**3*p3[0], u**3*p0[1] + 3*u*u*t*p1[1] + 3*u*t*t*p2[1] + t**3*p3[1]))
    return out

def build(scale=1.0, detail=True):
    S = scale  # stroke-width multiplier
    out = []
    add = lambda d: out.append(d)

    # --- Ears ---------------------------------------------------------
    add(stroke([(123, 58), (126, 40), (131, 24), (135, 15)], 3.0 * S, 'start'))          # front ear, back edge
    add(stroke([(135, 15), (139, 30), (141, 46), (139, 60)], 2.6 * S, 'end'))            # front ear, front edge
    if detail:
        add(stroke([(129, 50), (132, 36), (135, 26)], 1.1 * S, 'mid'))                  # inner ear fold
    add(stroke([(110, 58), (111, 40), (115, 27), (119, 21)], 2.2 * S, 'start'))          # back ear
    add(stroke([(119, 21), (122, 34), (123, 48)], 1.6 * S, 'end'))

    # --- Face: forehead, nasal line, nose -----------------------------
    add(stroke([(139, 60), (146, 72), (155, 88), (165, 108), (175, 128), (183, 146), (188, 158)], 3.4 * S, 'mid'))
    add(stroke([(186, 150), (191, 160), (190, 168), (185, 173)], 3.2 * S, 'mid'))        # front of the nose
    add(stroke([(185, 173), (179, 177), (173, 176)], 2.6 * S, 'start'))                  # upper lip
    add(stroke([(176, 179), (173, 185), (166, 188), (160, 186)], 2.6 * S, 'mid'))        # lower lip and chin
    add(stroke([(171, 175), (166, 175)], 1.4 * S, 'mid'))                                # mouth corner

    # --- Jaw and jowl, one sweeping line ------------------------------
    add(stroke([(160, 186), (150, 181), (138, 173), (126, 166), (114, 158), (107, 146), (105, 132), (109, 118), (116, 108)], 3.6 * S, 'mid'))

    # --- Neck ----------------------------------------------------------
    add(stroke([(106, 128), (101, 148), (98, 172), (98, 200), (101, 232)], 3.2 * S, 'start'))   # throat
    add(stroke([(119, 54), (100, 60), (82, 76), (68, 102), (58, 136), (53, 172), (52, 210), (53, 236)], 2.4 * S, 'even'))  # crest, under the mane

    # --- Eye ----------------------------------------------------------
    add(stroke([(130, 85), (136, 80.5), (143, 79.5), (149, 83)], 2.4 * S, 'mid'))        # upper lid
    add(stroke([(133, 88), (139, 91.5), (146, 89.5), (149, 85)], 1.2 * S, 'mid'))        # lower lid
    add(ell(140.5, 85.2, 4.3, 3.4, 18))                                                  # iris
    if detail:
        add(stroke([(128, 76), (137, 71), (147, 72), (153, 78)], 1.3 * S, 'mid'))        # brow
        add(stroke([(133, 81.5), (131, 78.5)], 0.9 * S, 'end'))                          # lashes
        add(stroke([(137, 80), (136, 76.5)], 0.9 * S, 'end'))
        add(stroke([(141, 79.5), (141.5, 76)], 0.9 * S, 'end'))

    # --- Nostril ------------------------------------------------------
    add(stroke([(173, 145), (179, 148), (182, 154), (179, 160)], 2.8 * S, 'mid'))
    if detail:
        add(stroke([(176, 151), (178, 155)], 1.2 * S, 'mid'))

    # --- Inner contours ----------------------------------------------
    add(stroke([(121, 100), (129, 113), (132, 129), (128, 144), (120, 153)], 1.8 * S, 'mid'))   # cheek muscle
    if detail:
        add(stroke([(152, 98), (161, 116), (169, 134)], 1.0 * S, 'mid'))                 # face vein
        add(stroke([(156, 156), (162, 166), (168, 170)], 0.9 * S, 'mid'))                # muzzle fold
        add(stroke([(112, 98), (104, 112), (100, 124)], 1.0 * S, 'mid'))                 # behind the jowl

    # --- Shading: hatching under the jaw and down the neck ------------
    if detail:
        for k, off in enumerate([6, 10.5, 15, 19.5, 24]):
            ln = 1 - k * 0.17
            pts = bez((104 - off * 0.2, 136 + off * 0.4), (100 - off, 160), (99 - off, 186), (101 - off * 0.9, 200 + 30 * ln))
            pts = pts[: max(4, int(len(pts) * ln))]
            add(stroke(pts, 1.1 * S * (1 - k * 0.12), 'mid', 0.2))
        for k, (a, b) in enumerate([((116, 160), (136, 172)), ((120, 156), (138, 167)), ((126, 154), (140, 162))]):
            add(stroke([a, ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + 1.5), b], (0.9 - k * 0.15) * S, 'mid', 0.2))
        for k in range(5):  # light strokes along the shoulder of the neck
            y = 150 + k * 14
            add(stroke([(66 - k * 1.6, y), (72 - k * 1.2, y + 10), (76 - k, y + 22)], 0.8 * S, 'mid', 0.25))

    # --- Forelock ------------------------------------------------------
    add(stroke([(124, 54), (130, 62), (133, 72), (131, 80)], 2.0 * S, 'start'))
    if detail:
        add(stroke([(121, 56), (125, 66), (125, 74)], 1.3 * S, 'start'))

    # --- Mane: six strings, plus wisps ---------------------------------
    crest = catmull([(119, 54), (100, 60), (82, 76), (68, 102), (58, 136), (53, 172), (52, 210)], 120)
    def at(t):
        i = min(len(crest) - 2, int(t * (len(crest) - 1)))
        (x, y), (x2, y2) = crest[i], crest[i + 1]
        d = math.hypot(x2 - x, y2 - y) or 1
        tx, ty = (x2 - x) / d, (y2 - y) / d
        nx, ny = ty, -tx
        if nx > 0:
            nx, ny = -nx, -ny
        return (x, y), (tx, ty), (nx, ny)

    # Each strand lifts off the crest, then falls back and down the neck,
    # with a slight S. Same shape for all six, so they read as strings.
    def strand(t, L, w, kind, lift=0.28):
        (x, y), (tx, ty), (nx, ny) = at(t)
        p0 = (x + nx * 1.5, y + ny * 1.5)
        p1 = (x + nx * L * lift, y + ny * L * lift)
        p2 = (x - L * 0.55, y + L * 0.12)
        p3 = (x - L * 0.88, y + L * 0.5)
        return stroke(bez(p0, p1, p2, p3, 18), w, kind, 0.14, 60)

    for k, t in enumerate([0.0, 0.09, 0.19, 0.3, 0.42, 0.55]):
        add(strand(t, 62 - k * 2, 3.3 * S, 'start'))
    if detail:
        for k, t in enumerate([0.05, 0.15, 0.25, 0.37, 0.5, 0.64, 0.74]):
            add(strand(t, 38 + (k % 3) * 7, 1.1 * S, 'start', 0.22))
    return out

def mark():
    """Small-size mark: the same horse, ink-filled, with a few cuts and bold strands."""
    loop = [(112, 58), (112, 40), (116, 27), (119, 20), (124, 34), (126, 44), (128, 34), (131, 23), (135, 14), (139, 28), (141, 46), (141, 60),
            (147, 72), (156, 89), (166, 108), (176, 128), (184, 146), (189, 155), (192, 163), (190, 170), (185, 174), (179, 178), (175, 179),
            (173, 186), (166, 189), (159, 187), (149, 182), (137, 174), (125, 167), (113, 159), (106, 147), (104, 134),
            (101, 148), (98, 172), (98, 200), (100, 238), (52, 238), (51, 210), (52, 172), (57, 136), (67, 102), (81, 75), (99, 60)]
    c = catmull(loop, 260)
    fill = 'M' + 'L'.join(f'{x:.1f} {y:.1f}' for x, y in c) + 'Z'
    cuts = [
        ell(140.5, 85.5, 5.2, 4.0, 18),
        stroke([(173, 145), (179, 148), (182, 154), (179, 160)], 3.6, 'mid', 0.05),
        stroke([(171, 175), (164, 175)], 2.6, 'mid', 0.05),
        stroke([(121, 101), (129, 114), (131, 130), (126, 145), (118, 153)], 3.0, 'mid', 0.05),
    ]
    crest = catmull([(119, 54), (100, 60), (82, 76), (68, 102), (58, 136), (53, 172), (52, 210)], 120)
    strands = []
    for k, t in enumerate([0.0, 0.11, 0.23, 0.36, 0.5, 0.64]):
        idx = min(len(crest) - 2, int(t * (len(crest) - 1)))
        (x, y), (x2, y2) = crest[idx], crest[idx + 1]
        d = math.hypot(x2 - x, y2 - y) or 1
        tx, ty = (x2 - x) / d, (y2 - y) / d
        nx, ny = ty, -tx
        if nx > 0:
            nx, ny = -nx, -ny
        L = 60 - k * 2
        pts = bez((x + nx * 1.5, y + ny * 1.5), (x + nx * L * 0.28, y + ny * L * 0.28), (x - L * 0.55, y + L * 0.12), (x - L * 0.88, y + L * 0.5), 18)
        strands.append(stroke(pts, 7.5, 'start', 0.05, 40))
    return fill, ' '.join(cuts), ' '.join(strands)

detailed = build(1.0, True)
ts = '/* Generated by the horse drawing script: tapered ink strokes, viewBox 0 0 240 240. */\n'
ts += 'export const HORSE_DETAILED = ' + json.dumps(' '.join(detailed)) + '\n'
fill, cuts, strands = mark()
ts += 'export const MARK_FILL = ' + json.dumps(fill) + '\n'
ts += 'export const MARK_CUTS = ' + json.dumps(cuts) + '\n'
ts += 'export const MARK_MANE = ' + json.dumps(strands) + '\n'
open(sys.argv[1], 'w').write(ts)
print(len(detailed), 'strokes;', len(ts) // 1024, 'KB')
