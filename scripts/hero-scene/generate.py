#!/usr/bin/env python3
"""
Cinematic hero city for the home page.

Reads the flat street plan in source-basemap.svg (map units, 2400 x 2000) and
renders it through a real perspective camera: high above the streets, looking
steeply down between towers, with golden-hour light, long cast shadows and
atmospheric haze. Everything stays in the site's flat vector style; only the
camera and the light change.

Outputs (run from the repo root:  python3 scripts/hero-scene/generate.py):
  src/lib/assets/scenes/hero-basemap.svg          ground (inlined by hero-map)
  static/images/map/hero-shadows.svg              cast shadows (under overlays)
  static/images/map/hero-buildings-{1..4}.svg     buildings in depth bands, far -> near
  src/lib/components/guest/sections/hero/hero-scene.json   projected overlays
  src/lib/components/guest/sections/hero/live/plan.json    the plan itself, in
                                                           metres, for the live
                                                           MapLibre version
Optional: --preview out.png draws a quick raster preview with Pillow.

Pure Python 3; deterministic (fixed seed) so the output is stable.
"""

import json
import math
import random
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
SRC = (HERE / 'source-basemap.svg').read_text()

W, H = 1440, 900

# --------------------------------------------------------------------------
# Palette: the site's map colours, plus light and haze for the new camera
# --------------------------------------------------------------------------
GROUND = (242, 239, 233)  # #F2EFE9
ROAD_CASE = (226, 220, 207)  # #E2DCCF
ROAD = (255, 255, 255)
HWY_CASE = (233, 196, 111)  # #E9C46F
HWY = (255, 227, 163)  # #FFE3A3
WATER = (170, 211, 230)  # #AAD3E6
PARK = (205, 232, 194)  # #CDE8C2
PARK_LINE = (179, 215, 165)
TREE = (183, 220, 169)
HAZE = (233, 228, 221)  # warm paper haze toward the horizon
SUN_TINT = (255, 214, 160)  # golden-hour light on lit faces
SHADE_TINT = (150, 160, 182)  # cool sky fill in the shade

TOP = (236, 231, 222)  # #ECE7DE
SIDE_L = (216, 208, 194)  # #D8D0C2
SIDE_D = (198, 188, 170)  # #C6BCAA
EDGE = (210, 201, 185)  # #D2C9B9


def mix(a, b, t):
	return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


def hexc(c):
	return '#%02X%02X%02X' % c


# --------------------------------------------------------------------------
# Camera
# --------------------------------------------------------------------------
# The old oblique view: screen = A·map + t. Used only to aim the new camera at
# the same part of town and keep the same bearing.
A = (0.93969, -0.20521, 0.34202, 0.56382, -489.65, 112.44)


def old_inv(sx, sy):
	a, b, c, d, e, f = A
	det = a * d - b * c
	x, y = sx - e, sy - f
	return ((d * x - c * y) / det, (-b * x + a * y) / det)


PITCH = math.radians(60)  # looking down
HFOV = math.radians(84)
F = (W / 2) / math.tan(HFOV / 2)
DIST = 880.0  # camera to target along the view ray

# Bearing (compass, map north is -y). The old view used 20°; turning to 48°
# sends the A -> B route away from the camera, so the street recedes
# between the towers instead of running across the frame.
BEARING = 48
DIR = (math.sin(math.radians(BEARING)), -math.cos(math.radians(BEARING)))
# the route, the park and the polygon sit a little below the frame centre
TARGET = (1080.0, 1450.0)

CAM = (
	TARGET[0] - DIR[0] * DIST * math.cos(PITCH),
	TARGET[1] - DIR[1] * DIST * math.cos(PITCH),
	DIST * math.sin(PITCH)
)
FWD = (DIR[0] * math.cos(PITCH), DIR[1] * math.cos(PITCH), -math.sin(PITCH))


def cross(a, b):
	return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def norm(v):
	l = math.sqrt(sum(c * c for c in v))
	return tuple(c / l for c in v)


_R0 = norm(cross((0, 0, 1), FWD))
_U0 = cross(FWD, _R0)
# a slight roll, like a camera swinging between the towers
ROLL = math.radians(-5)
RIGHT = tuple(_R0[k] * math.cos(ROLL) + _U0[k] * math.sin(ROLL) for k in range(3))
UP = tuple(_U0[k] * math.cos(ROLL) - _R0[k] * math.sin(ROLL) for k in range(3))
NEAR = 4.0


def to_cam(p):
	r = (p[0] - CAM[0], p[1] - CAM[1], p[2] - CAM[2])
	return (
		r[0] * RIGHT[0] + r[1] * RIGHT[1] + r[2] * RIGHT[2],
		r[0] * UP[0] + r[1] * UP[1] + r[2] * UP[2],
		r[0] * FWD[0] + r[1] * FWD[1] + r[2] * FWD[2]
	)


# Lens shift: the action sits right of centre, in the gap between the hero's
# glass panels on desktop (and near the phone crop's focus).
CX, CY = W / 2 + 110, H / 2 - 20


def proj_cam(c):
	return (CX + F * c[0] / c[2], CY - F * c[1] / c[2])


def proj(p):
	c = to_cam(p)
	if c[2] <= NEAR:
		return None
	return proj_cam(c)


def clip_project(poly3):
	"""Clip a 3D polygon against the near plane, then project it."""
	cam = [to_cam(p) for p in poly3]
	out = []
	for i in range(len(cam)):
		a, b = cam[i], cam[(i + 1) % len(cam)]
		ina, inb = a[2] > NEAR, b[2] > NEAR
		if ina:
			out.append(a)
		if ina != inb:
			t = (NEAR - a[2]) / (b[2] - a[2])
			out.append(tuple(a[k] + (b[k] - a[k]) * t for k in range(3)))
	if len(out) < 3:
		return None
	return [proj_cam(c) for c in out]


def dist_to_cam(x, y, z=0.0):
	return math.dist((x, y, z), CAM)


def haze_t(d):
	# 0 near the camera, up to 0.62 in the distance
	return max(0.0, min(0.7, (d - 850) / 1500 * 0.7))


def jacobian(x, y):
	"""Local affine map (screen per map unit) at a ground point, for labels."""
	p0 = proj((x, y, 0))
	px = proj((x + 1, y, 0))
	py = proj((x, y + 1, 0))
	return p0, (px[0] - p0[0], px[1] - p0[1]), (py[0] - p0[0], py[1] - p0[1])


# --------------------------------------------------------------------------
# Parse the flat plan
# --------------------------------------------------------------------------
NUM = r'-?\d+(?:\.\d+)?'


def parse_path(d):
	"""Absolute M/L/H/V/C/Q/Z only (that is all the source uses)."""
	toks = re.findall(r'[MLHVCQZ]|' + NUM, d)
	subs, cur, pos, i, cmd = [], [], (0.0, 0.0), 0, None
	while i < len(toks):
		t = toks[i]
		if re.match(r'[A-Z]', t):
			cmd = t
			i += 1
			if cmd == 'Z':
				if cur:
					subs.append((cur, True))
				cur = []
			continue
		if cmd == 'M':
			if cur:
				subs.append((cur, False))
			pos = (float(toks[i]), float(toks[i + 1]))
			cur = [pos]
			i += 2
			cmd = 'L'
		elif cmd == 'L':
			pos = (float(toks[i]), float(toks[i + 1]))
			cur.append(pos)
			i += 2
		elif cmd == 'H':
			pos = (float(toks[i]), pos[1])
			cur.append(pos)
			i += 1
		elif cmd == 'V':
			pos = (pos[0], float(toks[i]))
			cur.append(pos)
			i += 1
		elif cmd == 'C':
			p1 = (float(toks[i]), float(toks[i + 1]))
			p2 = (float(toks[i + 2]), float(toks[i + 3]))
			p3 = (float(toks[i + 4]), float(toks[i + 5]))
			p0 = pos
			for k in range(1, 13):
				t_ = k / 12
				u = 1 - t_
				cur.append((
					u * u * u * p0[0] + 3 * u * u * t_ * p1[0] + 3 * u * t_ * t_ * p2[0] + t_ ** 3 * p3[0],
					u * u * u * p0[1] + 3 * u * u * t_ * p1[1] + 3 * u * t_ * t_ * p2[1] + t_ ** 3 * p3[1]
				))
			pos = p3
			i += 6
		elif cmd == 'Q':
			p1 = (float(toks[i]), float(toks[i + 1]))
			p2 = (float(toks[i + 2]), float(toks[i + 3]))
			p0 = pos
			for k in range(1, 9):
				t_ = k / 8
				u = 1 - t_
				cur.append((
					u * u * p0[0] + 2 * u * t_ * p1[0] + t_ * t_ * p2[0],
					u * u * p0[1] + 2 * u * t_ * p1[1] + t_ * t_ * p2[1]
				))
			pos = p2
			i += 4
		else:
			i += 1
	if cur:
		subs.append((cur, False))
	return subs


def attr_paths(fill=None, stroke=None):
	out = []
	for m in re.finditer(r'<path ([^>]*)>', SRC):
		a = m.group(1)
		f = re.search(r'fill="([^"]+)"', a)
		s = re.search(r'stroke="([^"]+)"', a)
		if fill and (not f or f.group(1) != fill):
			continue
		if stroke and (not s or s.group(1) != stroke):
			continue
		out.append(re.search(r'(?:^|\s)d="([^"]+)"', a).group(1))
	return out


road_d = attr_paths(stroke='#E2DCCF')[0]
SEGMENTS = [pts for pts, _ in parse_path(road_d)]
# The plan is 2400 x 2000; the new camera sees past its edges, so carry the
# street grid on outward (outside the plan only, the plan itself is untouched).
_vx = sorted({round(a[0]) for s in SEGMENTS for a, b in zip(s, s[1:]) if a[0] == b[0]})
_hy = sorted({round(a[1]) for s in SEGMENTS for a, b in zip(s, s[1:]) if a[1] == b[1]})
_ex = [x for x in range(2480, 3800, 104)] + [x for x in range(-90, -1200, -112)]
_ey = [y for y in range(2096, 3400, 98)] + [y for y in range(-96, -1200, -108)]
for x in _vx + _ex:
	SEGMENTS.append([(x, 2000), (x, 3400)])
	SEGMENTS.append([(x, -1200), (x, 0)])
for y in _hy + _ey:
	SEGMENTS.append([(2400, y), (3800, y)])
	SEGMENTS.append([(-1200, y), (0, y)])
for x in _ex:
	if 0 < x < 2400:
		continue
	SEGMENTS.append([(x, 0), (x, 2000)])
for y in _ey:
	SEGMENTS.append([(0, y), (2400, y)]) if not (0 <= y <= 2000) else None
PARKS = [pts for d in attr_paths(fill='#CDE8C2') for pts, _ in parse_path(d)]
PARK_LINES = [pts for d in attr_paths(stroke='#B3D7A5') for pts, _ in parse_path(d)]
RIVER = parse_path(attr_paths(stroke='#AAD3E6')[0])[0][0]
POND = parse_path(attr_paths(fill='#AAD3E6')[0])[0][0]
HIGHWAYS = [pts for pts, _ in parse_path(attr_paths(stroke='#E9C46F')[0])]
TREES = [
	(float(x), float(y), float(r))
	for x, y, r in re.findall(r'<circle cx="(' + NUM + ')" cy="(' + NUM + ')" r="(' + NUM + ')" fill="#B7DCA9"', SRC)
]


def ribbon(pts, w):
	"""Polyline -> polygon of width w (simple miter-free offset)."""
	left, right = [], []
	for i, p in enumerate(pts):
		a = pts[max(0, i - 1)]
		b = pts[min(len(pts) - 1, i + 1)]
		tx, ty = b[0] - a[0], b[1] - a[1]
		l = math.hypot(tx, ty) or 1
		nx, ny = -ty / l * w / 2, tx / l * w / 2
		left.append((p[0] + nx, p[1] + ny))
		right.append((p[0] - nx, p[1] - ny))
	return left + right[::-1]


def seg_rect(a, b, w):
	"""Axis-aligned road segment -> rectangle, extended by w/2 at both ends."""
	(x1, y1), (x2, y2) = a, b
	h = w / 2
	return [
		(min(x1, x2) - h, min(y1, y2) - h),
		(max(x1, x2) + h, min(y1, y2) - h),
		(max(x1, x2) + h, max(y1, y2) + h),
		(min(x1, x2) - h, max(y1, y2) + h)
	]


# --------------------------------------------------------------------------
# SVG helpers
# --------------------------------------------------------------------------
def fmt(v):
	# whole pixels are plenty at 1440 x 900; keeps the inlined SVG small
	return str(round(v))


def pts_d(pts):
	return 'M' + 'L'.join(fmt(x) + ' ' + fmt(y) for x, y in pts) + 'Z'


def onscreen(pts, m=80):
	xs = [p[0] for p in pts]
	ys = [p[1] for p in pts]
	return max(xs) > -m and min(xs) < W + m and max(ys) > -m and min(ys) < H + m


def ground_poly(pts, z=0.0):
	r = clip_project([(x, y, z) for x, y in pts])
	return r if r and onscreen(r) else None


PREVIEW = []  # (layer, pts, rgb, alpha)


def add_prev(layer, pts, rgb, alpha=1.0):
	PREVIEW.append((layer, pts, rgb, alpha))


# --------------------------------------------------------------------------
# Ground
# --------------------------------------------------------------------------
ground = []
big = [(-3000, -3000), (5400, -3000), (5400, 5000), (-3000, 5000)]
gp = ground_poly(big)
ground.append('<path d="%s" fill="%s"/>' % (pts_d(gp), hexc(GROUND)))
add_prev(0, gp, GROUND)

# Faint street-block tint so the ground reads as a city plan from altitude
for layer_w, col, name in ((13, ROAD_CASE, 'case'), (8, ROAD, 'fill')):
	ds = []
	for s in SEGMENTS:
		for a, b in zip(s, s[1:]):
			p = ground_poly(seg_rect(a, b, layer_w))
			if p:
				ds.append(pts_d(p))
				add_prev(0, p, col)
	ground.append('<path d="%s" fill="%s"/>' % (''.join(ds), hexc(col)))

for pts in PARKS:
	p = ground_poly(pts)
	if p:
		ground.append('<path d="%s" fill="%s"/>' % (pts_d(p), hexc(PARK)))
		add_prev(0, p, PARK)
for pts in PARK_LINES:
	pr = [proj((x, y, 0)) for x, y in pts]
	if all(pr):
		ground.append(
			'<path d="M%s" fill="none" stroke="%s" stroke-width="1.6" stroke-dasharray="4 4"/>'
			% ('L'.join('%.1f %.1f' % q for q in pr), hexc(PARK_LINE))
		)
for x, y, r in TREES:
	# trees become little round canopies with a soft shadow
	c = proj((x, y, 0))
	j = jacobian(x, y)
	s = math.hypot(*j[1])
	if c:
		rr = r * 1.6 * s
		ground.append('<ellipse cx="%.1f" cy="%.1f" rx="%.1f" ry="%.1f" fill="#9FBF92" opacity=".45"/>' % (c[0] + rr * .5, c[1] + rr * .35, rr, rr * .7))
		ground.append('<circle cx="%.1f" cy="%.1f" r="%.1f" fill="%s"/>' % (c[0], c[1] - rr * .3, rr, hexc(TREE)))
		add_prev(0, [(c[0] - rr, c[1] - rr), (c[0] + rr, c[1] - rr), (c[0] + rr, c[1] + rr), (c[0] - rr, c[1] + rr)], TREE)

river_poly = ground_poly(ribbon(RIVER, 46))
ground.append('<path d="%s" fill="%s"/>' % (pts_d(river_poly), hexc(WATER)))
add_prev(0, river_poly, WATER)
# glints on the water facing the low sun
glint = ground_poly(ribbon(RIVER[6:60], 10))
if glint:
	ground.append('<path d="%s" fill="#FFFFFF" opacity=".35"/>' % pts_d(glint))
pp = ground_poly(POND)
ground.append('<path d="%s" fill="%s"/>' % (pts_d(pp), hexc(WATER)))
add_prev(0, pp, WATER)

for w, col in ((16, HWY_CASE), (11, HWY)):
	for pts in HIGHWAYS:
		p = ground_poly(ribbon(pts, w))
		if p:
			ground.append('<path d="%s" fill="%s"/>' % (pts_d(p), hexc(col)))
			add_prev(0, p, col)


def ground_label(x, y, text, size, fill, extra=''):
	p0, ex, ey = jacobian(x, y)
	return (
		'<text transform="matrix(%.4f %.4f %.4f %.4f %.1f %.1f)" text-anchor="middle" '
		'font-family="Figtree, sans-serif" font-size="%d" font-weight="700" fill="%s"%s>%s</text>'
		% (ex[0], ex[1], ey[0], ey[1], p0[0], p0[1], size, fill, extra, text)
	)


# Taman Kota is named by the polygon layer's label in the hero, not here.
# River label follows the projected centre line
river_screen = [proj((x, y, 0)) for x, y in RIVER]
river_screen = [p for p in river_screen if p]
RIVER_D = 'M' + 'L'.join('%.1f %.1f' % p for p in river_screen)
ground.append('<path id="river3" d="%s" fill="none"/>' % RIVER_D)
ground.append(
	'<text font-family="Figtree, sans-serif" font-size="15" font-style="italic" font-weight="600" '
	'fill="#4A8BAA" letter-spacing="3" dy="5"><textPath href="#river3" startOffset="40%">Sungai</textPath></text>'
)

# Haze: the far streets fade into warm paper; a soft sun bloom top-left.
ground.append(
	'<defs><linearGradient id="hero-haze" x1="0" y1="0" x2="0" y2="1">'
	'<stop offset="0" stop-color="%s" stop-opacity=".78"/>'
	'<stop offset=".34" stop-color="%s" stop-opacity=".18"/>'
	'<stop offset=".6" stop-color="%s" stop-opacity="0"/></linearGradient></defs>'
	'<rect width="1440" height="900" fill="url(#hero-haze)"/>' % (hexc(HAZE), hexc(HAZE), hexc(HAZE))
)

# --------------------------------------------------------------------------
# Buildings
# --------------------------------------------------------------------------
random.seed(1977)

# Light: low golden-hour sun from the upper left of the frame.
# Sun low on the left of the frame, slightly behind the towers: one wall of
# each block catches warm light, the other stays in cool shade, and shadows
# stretch toward the viewer's right.
_a = math.radians(100)
_rx, _ry = RIGHT[0], RIGHT[1]
SUN_AZ = math.atan2(DIR[1] * math.cos(_a) - _ry * math.sin(_a), DIR[0] * math.cos(_a) - _rx * math.sin(_a))
SUN_EL = math.radians(22)
SUN = (math.cos(SUN_EL) * math.cos(SUN_AZ), math.cos(SUN_EL) * math.sin(SUN_AZ), math.sin(SUN_EL))
SHADOW_LEN = 1 / math.tan(SUN_EL)

xs = sorted({p[0] for s in SEGMENTS for p in s})
ys = sorted({p[1] for s in SEGMENTS for p in s})


def point_in_poly(x, y, poly):
	inside = False
	j = len(poly) - 1
	for i in range(len(poly)):
		xi, yi = poly[i]
		xj, yj = poly[j]
		if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi + 1e-9) + xi:
			inside = not inside
		j = i
	return inside


def near_polyline(x, y, pts, r):
	for a, b in zip(pts, pts[1:]):
		vx, vy = b[0] - a[0], b[1] - a[1]
		l2 = vx * vx + vy * vy or 1
		t = max(0, min(1, ((x - a[0]) * vx + (y - a[1]) * vy) / l2))
		if math.hypot(x - a[0] - t * vx, y - a[1] - t * vy) < r:
			return True
	return False


ROUTE = [(723, 1459), (999, 1459), (999, 1652), (1299, 1652)]
# The polygon layer outlines Taman Kota, the park the plan already labels.
def _inside(x, y, poly):
	inside, j = False, len(poly) - 1
	for i in range(len(poly)):
		(xi, yi), (xj, yj) = poly[i], poly[j]
		if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi + 1e-9) + xi:
			inside = not inside
		j = i
	return inside


POLY = next(p for p in PARKS if _inside(1114, 1418, p))
POLY_HA = abs(sum(POLY[i][0] * POLY[i - 1][1] - POLY[i - 1][0] * POLY[i][1] for i in range(len(POLY)))) / 2 / 10000
def unproject(sx, sy):
	"""Ground point (z = 0) under a screen pixel."""
	cx, cy = (sx - CX) / F, -(sy - CY) / F
	d = tuple(RIGHT[k] * cx + UP[k] * cy + FWD[k] for k in range(3))
	t = -CAM[2] / d[2]
	return (CAM[0] + d[0] * t, CAM[1] + d[1] * t)


# The buffer sits on a plaza in the upper middle of the frame, where the
# desktop hero leaves the map uncovered (the old one hid under the layer panel).
# The buffer is the 200 m reach around a pier on the river, near the top
# middle of the frame.
_bx, _by = unproject(720, 235)
_pi = min(range(len(RIVER)), key=lambda i: math.dist(RIVER[i], (_bx, _by)))
PIER = RIVER[_pi]
_t = (RIVER[_pi + 1][0] - RIVER[_pi - 1][0], RIVER[_pi + 1][1] - RIVER[_pi - 1][1])
_tl = math.hypot(*_t)
PIER_T = (_t[0] / _tl, _t[1] / _tl)
PIER_N = (-PIER_T[1], PIER_T[0])
BUFFER = (round(PIER[0]), round(PIER[1]), 200)


def blocked(x0, y0, x1, y1):
	cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
	for px, py in ((x0, y0), (x1, y0), (x1, y1), (x0, y1), (cx, cy)):
		for park in PARKS:
			if point_in_poly(px, py, park):
				return True
		if point_in_poly(px, py, POND):
			return True
		if near_polyline(px, py, RIVER, 40):
			return True
		for hw in HIGHWAYS:
			if near_polyline(px, py, hw, 22):
				return True
		if point_in_poly(px, py, POLY):
			return True
		if math.hypot(px - BUFFER[0], py - BUFFER[1]) < 115:
			return True
	return False


lots = []
for i in range(len(xs) - 1):
	for j in range(len(ys) - 1):
		bx0, bx1 = xs[i] + 11, xs[i + 1] - 11
		by0, by1 = ys[j] + 11, ys[j + 1] - 11
		if bx1 - bx0 < 22 or by1 - by0 < 22:
			continue
		# split the block into a few lots
		nx = max(1, min(3, round((bx1 - bx0) / 55)))
		ny = max(1, min(3, round((by1 - by0) / 55)))
		cw, ch = (bx1 - bx0) / nx, (by1 - by0) / ny
		for a in range(nx):
			for b in range(ny):
				if random.random() < 0.12:
					continue
				x0 = bx0 + a * cw + 3
				y0 = by0 + b * ch + 3
				x1 = x0 + cw - 6
				y1 = y0 + ch - 6
				# a little variety in the footprint
				sx = (x1 - x0) * random.uniform(0, 0.18)
				sy = (y1 - y0) * random.uniform(0, 0.18)
				x0 += sx * random.random()
				x1 -= sx * random.random()
				y0 += sy * random.random()
				y1 -= sy * random.random()
				if x1 - x0 < 10 or y1 - y0 < 10 or blocked(x0, y0, x1, y1):
					continue
				lots.append((x0, y0, x1, y1))

# Downtown: towers cluster around two centres; the camera hangs among them.
DOWNTOWN = [(1500, 1150, 520), (760, 1050, 420)]


def height_for(x0, y0, x1, y1):
	cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
	h = random.uniform(14, 52)
	for dxc, dyc, r in DOWNTOWN:
		k = max(0.0, 1 - math.hypot(cx - dxc, cy - dyc) / r)
		h += k * k * random.uniform(60, 300)
	# Foreground towers at the frame edges: the "between skyscrapers" view.
	base = proj((cx, cy, 0))
	dcam = dist_to_cam(cx, cy)
	if base and dcam < 1150 and random.random() < 0.55:
		h += random.uniform(200, 520)
	# never above the camera: we look down on every roof
	return min(h, CAM[2] * 0.82)


def footprint(l):
	x0, y0, x1, y1 = l
	return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]


def box_screen(l, h):
	pts = []
	for x, y in footprint(l):
		for z in (0, h):
			p = proj((x, y, z))
			if p is None:
				return None
			pts.append(p)
	return (min(p[0] for p in pts), min(p[1] for p in pts), max(p[0] for p in pts), max(p[1] for p in pts))


def hull(points):
	def cr(o, a, b):
		return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])

	points = sorted(set(points))
	lower, upper = [], []
	for p in points:
		while len(lower) >= 2 and cr(lower[-2], lower[-1], p) <= 0:
			lower.pop()
		lower.append(p)
	for p in reversed(points):
		while len(upper) >= 2 and cr(upper[-2], upper[-1], p) <= 0:
			upper.pop()
		upper.append(p)
	return lower[:-1] + upper[:-1]


def _samples():
	pts = []

	def add_line(seq, step=6):
		for a, b in zip(seq, seq[1:]):
			n_ = max(1, int(math.dist(a, b) // step))
			for k in range(n_ + 1):
				t = k / n_
				pts.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))

	add_line(ROUTE)
	add_line(POLY + POLY[:1])
	cx_, cy_ = sum(p[0] for p in POLY) / len(POLY), sum(p[1] for p in POLY) / len(POLY)
	pts.append((cx_, cy_))
	add_line(ring(BUFFER[0], BUFFER[1], 200, 40) + [ring(BUFFER[0], BUFFER[1], 200, 40)[0]], 12)
	add_line(ring(BUFFER[0], BUFFER[1], 100, 24) + [ring(BUFFER[0], BUFFER[1], 100, 24)[0]], 12)
	out = []
	for x, y in pts:
		sp = proj((x, y, 0))
		if sp and -20 < sp[0] < W + 20 and -20 < sp[1] < H + 20:
			out.append((sp, dist_to_cam(x, y)))
	# the pins stand 45 px tall over the route's ends
	for x, y in (ROUTE[0], ROUTE[-1]):
		sp = proj((x, y, 0))
		for dy in range(0, 50, 8):
			for dx in (-16, 0, 16):
				out.append(((sp[0] + dx, sp[1] - dy), dist_to_cam(x, y)))
	return out


def ring(cx, cy, r, n=48):
	return [(cx + r * math.cos(2 * math.pi * k / n), cy + r * math.sin(2 * math.pi * k / n)) for k in range(n)]


def in_convex(p, poly):
	sign = 0
	for i in range(len(poly)):
		a, b = poly[i], poly[(i + 1) % len(poly)]
		c = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])
		if c:
			if sign and (c > 0) != (sign > 0):
				return False
			sign = c
	return True


def occludes(l, h, d):
	pts = []
	for x, y in footprint(l):
		for z in (0, h):
			q_ = proj((x, y, z))
			if q_ is None:
				return True
			pts.append(q_)
	hl = hull(pts)
	xs_ = [p[0] for p in hl]
	ys_ = [p[1] for p in hl]
	box = (min(xs_) - 10, min(ys_) - 10, max(xs_) + 10, max(ys_) + 10)
	for sp, sd in SAMPLES:
		if sd < d + 30:
			continue  # the overlay is nearer than the building
		if not (box[0] < sp[0] < box[2] and box[1] < sp[1] < box[3]):
			continue
		for ox, oy in ((0, 0), (9, 0), (-9, 0), (0, 9), (0, -9)):
			if in_convex((sp[0] + ox, sp[1] + oy), hl):
				return True
	return False


def overlaps(a, b):
	return a[0] < b[2] and a[2] > b[0] and a[1] < b[3] and a[3] > b[1]


SAMPLES = _samples()
buildings = []
offscreen = []  # lots outside this frame; the live map can pan and turn to them
for l in lots:
	cx, cy = (l[0] + l[2]) / 2, (l[1] + l[3]) / 2
	if to_cam((cx, cy, 0))[2] < 60:
		offscreen.append(l)
		continue
	h = height_for(*l)
	d = dist_to_cam(cx, cy, h / 2)
	# keep the route, the pins, the polygon and the buffer in view: a tower
	# may stand beside them, never in front of them
	while h > 12 and occludes(l, h, d):
		h *= 0.75
	bs = box_screen(l, h)
	if bs is None or not overlaps(bs, (-60, -60, W + 60, H + 60)):
		offscreen.append(l)
		continue
	buildings.append((l, h))

shadow_paths = []
faces_by_band = {1: [], 2: [], 3: [], 4: []}


LIT = (242, 212, 170)  # side in golden-hour sun
SHADE = (192, 186, 184)  # side in shade, lit by the cool sky
ROOF = (244, 238, 227)


def shade(normal, d, top=False):
	lam = max(0.0, normal[0] * SUN[0] + normal[1] * SUN[1] + normal[2] * SUN[2])
	if top:
		col = mix(ROOF, SUN_TINT, 0.12 + lam * 0.22)
	else:
		# lam for a wall runs 0 (away from the sun) to cos(SUN_EL) (facing it)
		col = mix(SHADE, LIT, min(1.0, lam / math.cos(SUN_EL)) ** 0.8)
	return mix(col, HAZE, haze_t(d))


SUN_H = (SUN[0] / math.cos(SUN_EL), SUN[1] / math.cos(SUN_EL))


def draw_box(fp, z0, z1, d, band, detail=True):
	"""Faces of one prism, far faces culled. Returns SVG and the roof outline."""
	out = []
	h = z1 - z0
	sides = [
		((fp[0], fp[1]), (0, -1, 0)),
		((fp[1], fp[2]), (1, 0, 0)),
		((fp[2], fp[3]), (0, 1, 0)),
		((fp[3], fp[0]), (-1, 0, 0))
	]
	for (a, b), nrm in sides:
		mid = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (z0 + z1) / 2)
		v = (CAM[0] - mid[0], CAM[1] - mid[1], CAM[2] - mid[2])
		if v[0] * nrm[0] + v[1] * nrm[1] + v[2] * nrm[2] <= 0:
			continue
		quad = [proj((a[0], a[1], z0)), proj((b[0], b[1], z0)), proj((b[0], b[1], z1)), proj((a[0], a[1], z1))]
		if None in quad:
			continue
		col = shade(nrm, d)
		lit = nrm[0] * SUN_H[0] + nrm[1] * SUN_H[1] > 0.15
		qd = pts_d(quad)
		out.append('<path d="%s" fill="%s"/>' % (qd, hexc(col)))
		add_prev(band, quad, col)
		if not detail:
			continue
		# floor lines, thinned out so they never read as hatching
		if h > 90:
			step = 22
			p_lo, p_hi = proj((mid[0], mid[1], z0)), proj((mid[0], mid[1], z0 + step))
			while math.dist(p_lo, p_hi) < 9:
				step *= 2
				p_hi = proj((mid[0], mid[1], z0 + step))
			line = mix(col, (255, 247, 232) if lit else (236, 238, 248), 0.42)
			floors = []
			z = z0 + step
			while z < z1 - 6:
				p1, p2 = proj((a[0], a[1], z)), proj((b[0], b[1], z))
				floors.append('M%.1f %.1fL%.1f %.1f' % (p1[0], p1[1], p2[0], p2[1]))
				z += step
			# mullions on the near glass towers
			if h > 220 and d < 1250:
				wl = math.dist(a, b)
				n_ = int(wl // 13)
				for k in range(1, n_):
					t = k / n_
					x_, y_ = a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t
					p1, p2 = proj((x_, y_, z0)), proj((x_, y_, z1))
					floors.append('M%.1f %.1fL%.1f %.1f' % (p1[0], p1[1], p2[0], p2[1]))
			if floors:
				out.append('<path d="%s" stroke="%s" stroke-width="1" opacity=".55"/>' % (''.join(floors), hexc(line)))
		# depth: darker toward the street (ambient occlusion), and a warm
		# sheen climbing the sunlit walls
		if h > 60:
			out.append('<path d="%s" fill="url(#%s)"/>' % (qd, 'sheen' if lit else 'ao'))
	top = [proj((x, y, z1)) for x, y in fp]
	if None in top:
		return ''.join(out), None
	tcol = shade((0, 0, 1), d, top=True)
	out.append('<path d="%s" fill="%s" stroke="%s" stroke-width=".8"/>' % (pts_d(top), hexc(tcol), hexc(mix(EDGE, HAZE, haze_t(d)))))
	add_prev(band, top, tcol)
	return ''.join(out), top


# Painter's order: far to near
buildings.sort(key=lambda b: -dist_to_cam((b[0][0] + b[0][2]) / 2, (b[0][1] + b[0][3]) / 2))
dists = [dist_to_cam((b[0][0] + b[0][2]) / 2, (b[0][1] + b[0][3]) / 2) for b in buildings]
q = sorted(dists)
cuts = [q[int(len(q) * k)] for k in (0.75, 0.5, 0.25)]  # far, mid-far, mid-near

plants = []  # rooftop plant boxes: (building, x0, y0, x1, y1, height)
for (l, h), d in zip(buildings, dists):
	band = 1 if d >= cuts[0] else 2 if d >= cuts[1] else 3 if d >= cuts[2] else 4
	fp = footprint(l)
	# cast shadow on the ground: hull of the footprint and its copy along the sun
	k = h / math.tan(SUN_EL)
	sp = ground_poly(hull(fp + [(x - SUN_H[0] * k, y - SUN_H[1] * k) for x, y in fp]), 0.4)
	if sp:
		shadow_paths.append(pts_d(sp))
		add_prev(0.5, sp, (120, 112, 98), 0.22)

	body, top = draw_box(fp, 0, h, d, band)
	if top is None:
		continue
	faces = [body]
	x0, y0, x1, y1 = l
	w_, d_ = x1 - x0, y1 - y0
	# setback crown on tall towers, plant boxes on wide roofs
	if h > 200 and w_ > 30 and d_ > 30:
		ix, iy = w_ * 0.18, d_ * 0.18
		crown = [(x0 + ix, y0 + iy), (x1 - ix, y0 + iy), (x1 - ix, y1 - iy), (x0 + ix, y1 - iy)]
		cb, ctop = draw_box(crown, h, h + min(46, h * 0.12), d, band, detail=False)
		faces.append(cb)
		if ctop:
			faces.append('<path d="%s" fill="none" stroke="#FFF4E0" stroke-width="1.3" opacity=".85"/>' % pts_d(ctop))
	elif w_ * d_ > 1800 and h > 24 and random.random() < 0.35:
		ux = x0 + w_ * random.uniform(0.15, 0.5)
		uy = y0 + d_ * random.uniform(0.15, 0.5)
		uw, ud = w_ * random.uniform(0.3, 0.45), d_ * random.uniform(0.3, 0.45)
		uh = random.uniform(5, 10)
		plants.append((len(faces_by_band[1]) + len(faces_by_band[2]) + len(faces_by_band[3]) + len(faces_by_band[4]), ux, uy, ux + uw, uy + ud, uh))
		ub, _ = draw_box([(ux, uy), (ux + uw, uy), (ux + uw, uy + ud), (ux, uy + ud)], h, h + uh, d, band, detail=False)
		faces.append(ub)
	elif h > 120:
		faces.append('<path d="%s" fill="none" stroke="#FFF4E0" stroke-width="1.3" opacity=".8"/>' % pts_d(top))
	faces_by_band[band].append(''.join(faces))


GRADS = (
	'<defs>'
	'<linearGradient id="ao" x1="0" y1="1" x2="0" y2="0">'
	'<stop offset="0" stop-color="#4A4038" stop-opacity=".22"/>'
	'<stop offset=".55" stop-color="#4A4038" stop-opacity="0"/></linearGradient>'
	'<linearGradient id="sheen" x1="0" y1="1" x2="0" y2="0">'
	'<stop offset="0" stop-color="#7A4A2A" stop-opacity=".16"/>'
	'<stop offset=".5" stop-color="#FFE7C2" stop-opacity="0"/>'
	'<stop offset="1" stop-color="#FFF1DA" stop-opacity=".35"/></linearGradient>'
	'</defs>'
)


def svg_doc(body, extra_defs=''):
	return (
		'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1440 900" width="1440" height="900">'
		+ extra_defs + body + '</svg>'
	)


(ROOT / 'src/lib/assets/scenes/hero-basemap.svg').write_text(svg_doc(''.join(ground)))
(ROOT / 'static/images/map/hero-shadows.svg').write_text(
	svg_doc('<path d="%s" fill="#6E6656" opacity=".15"/>' % ''.join(shadow_paths))
)
for band, faces in faces_by_band.items():
	(ROOT / f'static/images/map/hero-buildings-{band}.svg').write_text(svg_doc(''.join(faces), GRADS))

# --------------------------------------------------------------------------
# Overlays for hero-map.svelte (screen space)
# --------------------------------------------------------------------------


def screen_path(pts, closed=False):
	pr = [proj((x, y, 0)) for x, y in pts]
	return 'M' + 'L'.join('%.1f %.1f' % p for p in pr) + ('Z' if closed else '')


def scale_at(x, y):
	_, ex, ey = jacobian(x, y)
	return math.sqrt(abs(ex[0] * ey[1] - ex[1] * ey[0]))


tiles = []
for col in range(8):
	for row in range(9):
		x, y = col * 256, row * 256
		quad = [(x, y), (x + 256, y), (x + 256, y + 256), (x, y + 256)]
		p = ground_poly(quad)
		if not p or not onscreen(p, 0):
			continue
		inner = ground_poly([(x + 3, y + 3), (x + 253, y + 3), (x + 253, y + 253), (x + 3, y + 253)])
		p0, ex, ey = jacobian(x + 14, y + 30)
		d = math.hypot(col - 4, row - 3.2)
		tiles.append({
			'd': pts_d(p),
			'inner': pts_d(inner) if inner else '',
			'label': f'16/{52326 + col}/{33966 + row}',
			'm': '%.4f %.4f %.4f %.4f %.1f %.1f' % (ex[0], ex[1], ey[0], ey[1], p0[0], p0[1]),
			'delay': round(0.1 + d * 0.16, 2)
		})

import hashlib


# --------------------------------------------------------------------------
# Life: traffic on the streets, boats and current on the river
# --------------------------------------------------------------------------
rnd = random.Random(2412)


def clip_screen_line(a, b):
	"""Ground segment -> screen segment, clipped to the near plane and frame."""
	ca, cb = to_cam((a[0], a[1], 0)), to_cam((b[0], b[1], 0))
	if ca[2] <= NEAR and cb[2] <= NEAR:
		return None
	if ca[2] <= NEAR or cb[2] <= NEAR:
		t = (NEAR + 1 - ca[2]) / (cb[2] - ca[2])
		cm = tuple(ca[k] + (cb[k] - ca[k]) * t for k in range(3))
		if ca[2] <= NEAR:
			ca = cm
		else:
			cb = cm
	p, q = proj_cam(ca), proj_cam(cb)
	# Liang-Barsky against the frame (with a margin so cars enter from outside)
	m = 40
	t0, t1 = 0.0, 1.0
	dx_, dy_ = q[0] - p[0], q[1] - p[1]
	for pk, qk in ((-dx_, p[0] + m), (dx_, W + m - p[0]), (-dy_, p[1] + m), (dy_, H + m - p[1])):
		if pk == 0:
			if qk < 0:
				return None
			continue
		r = qk / pk
		if pk < 0:
			t0 = max(t0, r)
		else:
			t1 = min(t1, r)
	if t0 >= t1:
		return None
	return (
		(p[0] + dx_ * t0, p[1] + dy_ * t0),
		(p[0] + dx_ * t1, p[1] + dy_ * t1),
		(a[0] + (b[0] - a[0]) * (t0 + t1) / 2, a[1] + (b[1] - a[1]) * (t0 + t1) / 2)
	)


# merge the street pieces into whole streets
_streets = {}
for seg in SEGMENTS:
	for a, b in zip(seg, seg[1:]):
		if a[0] == b[0]:
			key, lo, hi = ('v', a[0]), min(a[1], b[1]), max(a[1], b[1])
		elif a[1] == b[1]:
			key, lo, hi = ('h', a[1]), min(a[0], b[0]), max(a[0], b[0])
		else:
			continue
		_streets.setdefault(key, []).append((lo, hi))
streets = []
for (o, c), spans in _streets.items():
	spans.sort()
	cur = list(spans[0])
	for lo, hi in spans[1:] + [(1e9, 1e9)]:
		if lo <= cur[1] + 1:
			cur[1] = max(cur[1], hi)
			continue
		a, b = ((c, cur[0]), (c, cur[1])) if o == 'v' else ((cur[0], c), (cur[1], c))
		r = clip_screen_line(a, b)
		if r and math.dist(r[0], r[1]) > 220:
			streets.append((r, o))
		cur = [lo, hi]

CAR_COLOURS = ['#FFFFFF', '#FFFFFF', '#F4F1EA', '#E0662B', '#2B4C80', '#F2C14E', '#9AA3AD', '#C7453B']
traffic = []
rnd.shuffle(streets)
for (p, q, mid), o in streets[:22]:
	sc = scale_at(*mid)
	if sc < 0.25:
		continue
	length = math.dist(p, q)
	for k in range(rnd.choice((1, 2, 2, 3))):
		back = rnd.random() < 0.5
		# keep right: offset each direction to its own side of the street
		nx, ny = -(q[1] - p[1]) / length, (q[0] - p[0]) / length
		off = 2.6 * sc * (1 if back else -1)
		a2 = (p[0] + nx * off, p[1] + ny * off)
		b2 = (q[0] + nx * off, q[1] + ny * off)
		traffic.append({
			'd': 'M%.0f %.0fL%.0f %.0f' % (a2 + b2) if not back else 'M%.0f %.0fL%.0f %.0f' % (b2 + a2),
			'w': round(13 * sc, 1),
			'h': round(6.5 * sc, 1),
			'c': rnd.choice(CAR_COLOURS),
			'dur': round(length / rnd.uniform(38, 70), 1),
			'delay': round(-rnd.uniform(0, 30), 1)
		})


def lane(offset, a=0, b=None):
	pts = RIVER[a:b]
	out = []
	for i, p in enumerate(pts):
		u = pts[max(0, i - 1)]
		v = pts[min(len(pts) - 1, i + 1)]
		tx, ty = v[0] - u[0], v[1] - u[1]
		l = math.hypot(tx, ty) or 1
		q = proj((p[0] - ty / l * offset, p[1] + tx / l * offset, 0))
		if q and -200 < q[0] < W + 200 and -200 < q[1] < H + 200:
			out.append(q)
	return 'M' + 'L'.join('%.0f %.0f' % q for q in out)


rs_ = scale_at(*RIVER[len(RIVER) // 2])
river_life = {
	'flow': [lane(o) for o in (-13, -4, 6, 14)],
	'boats': [
		{'d': lane(-8), 'dur': 46, 'delay': -6, 'back': False, 'c': '#FFFFFF'},
		{'d': lane(9), 'dur': 58, 'delay': -31, 'back': True, 'c': '#E9C46F'},
		{'d': lane(-2), 'dur': 72, 'delay': -50, 'back': False, 'c': '#C7453B'}
	],
	'boatScale': round(max(1.0, rs_) * 1.7, 2)
}

_h = hashlib.sha1()
for name in ['hero-shadows.svg'] + [f'hero-buildings-{n}.svg' for n in range(1, 5)]:
	_h.update((ROOT / 'static/images/map' / name).read_bytes())

scene = {
	# cache-buster for the static layers, which keep their file names
	'v': _h.hexdigest()[:8],
	'camera': {'pitch': round(math.degrees(PITCH)), 'bearing': BEARING, 'fov': round(math.degrees(HFOV))},
	'route': screen_path(ROUTE),
	'routeScale': round(scale_at(1000, 1550), 2),
	'poly': screen_path(POLY, True),
	'park': {
		'at': [round(c, 1) for c in proj((sum(p[0] for p in POLY) / len(POLY), sum(p[1] for p in POLY) / len(POLY), 0))],
		'ha': round(POLY_HA, 1)
	},
	'polyScale': round(scale_at(1110, 1400), 2),
	'buffer': {
		'outer': screen_path(ring(BUFFER[0], BUFFER[1], 200), True),
		'inner': screen_path(ring(BUFFER[0], BUFFER[1], 100), True),
		'centre': [round(c, 1) for c in proj((BUFFER[0], BUFFER[1], 0))],
		# a small pier reaching from the bank into the water
		'pier': screen_path([
			(PIER[0] + PIER_N[0] * k + PIER_T[0] * w, PIER[1] + PIER_N[1] * k + PIER_T[1] * w)
			for k, w in ((-34, -4), (-34, 4), (6, 4), (6, -4))
		], True),
		'scale': round(scale_at(BUFFER[0], BUFFER[1]), 2)
	},
	'pins': [
		{'l': 'A', 'at': [round(c, 1) for c in proj((723, 1459, 0))]},
		{'l': 'B', 'at': [round(c, 1) for c in proj((1299, 1652, 0))]}
	],
	'tiles': tiles,
	'traffic': traffic,
	'river': river_life
}
(ROOT / 'src/lib/components/guest/sections/hero/hero-scene.json').write_text(json.dumps(scene, separators=(',', ':')))

print('camera', [round(c) for c in CAM], 'target', [round(c) for c in TARGET])
print('buildings', len(buildings), 'per band', {k: len(v) for k, v in faces_by_band.items()})
print('pins', scene['pins'], 'cars', len(traffic), 'streets', len(streets))

# --------------------------------------------------------------------------
# The plan for the live map (live/plan.json): the same city, not projected.
# Whole metres east and north of the camera's target.
# --------------------------------------------------------------------------
def east(x):
	return round(x - TARGET[0])


def north(y):
	return round(TARGET[1] - y)


def flat(pts):
	return [v for x, y in pts for v in (east(x), north(y))]


def flat_box(x0, y0, x1, y1):
	return [east(x0), north(y1), east(x1), north(y0)]


# Lots this frame never shows, for when the live map is panned or turned. Their
# own generator: the numbers above must not move.
rnd2 = random.Random(77)
VIEW_R = 1750
extra = []
for l in offscreen:
	cx, cy = (l[0] + l[2]) / 2, (l[1] + l[3]) / 2
	if math.dist((cx, cy), TARGET) > VIEW_R:
		continue
	h = rnd2.uniform(14, 52)
	for dxc, dyc, r in DOWNTOWN:
		k = max(0.0, 1 - math.hypot(cx - dxc, cy - dyc) / r)
		h += k * k * rnd2.uniform(60, 300)
	if dist_to_cam(cx, cy) < 1300 and rnd2.random() < 0.25:
		h += rnd2.uniform(80, 320)
	extra.append((l, min(h, CAM[2] * 0.7)))

plan_streets = []
for (o, c), spans in sorted(_streets.items()):
	spans.sort()
	cur = list(spans[0])
	for lo, hi in spans[1:] + [(1e9, 1e9)]:
		if lo <= cur[1] + 1:
			cur[1] = max(cur[1], hi)
			continue
		# [vertical?, offset, from, to]
		plan_streets.append([1, east(c), north(cur[1]), north(cur[0])] if o == 'v' else [0, north(c), east(cur[0]), east(cur[1])])
		cur = [lo, hi]

live = {
	'sun': [round(SUN[0], 4), round(-SUN[1], 4), round(SUN[2], 4)],
	'streets': plan_streets,
	'parks': [flat(p) for p in PARKS],
	'paths': [flat(p) for p in PARK_LINES],
	'trees': [v for x, y, r in TREES for v in (east(x), north(y), round(r, 1))],
	'river': flat(RIVER),
	'pond': flat(POND),
	'highways': [flat(p) for p in HIGHWAYS],
	# x0, y0, x1, y1, height; the ones in the opening view first, far to near
	'buildings': [v for l, h in buildings + extra for v in flat_box(*l) + [round(h)]],
	'inView': len(buildings),
	'plants': [v for i, x0, y0, x1, y1, h in plants for v in [i] + flat_box(x0, y0, x1, y1) + [round(h)]],
	'route': flat(ROUTE),
	'park': PARKS.index(POLY),
	'parkHa': round(POLY_HA, 1),
	'pier': {'at': [east(PIER[0]), north(PIER[1])], 'along': [round(PIER_T[0], 3), round(-PIER_T[1], 3)]}
}
LIVE = ROOT / 'src/lib/components/guest/sections/hero/live'
LIVE.mkdir(exist_ok=True)
(LIVE / 'plan.json').write_text(json.dumps(live, separators=(',', ':')))
print('live plan', len(buildings), '+', len(extra), 'buildings', len(plan_streets), 'streets')

# --------------------------------------------------------------------------
# Optional raster preview (Pillow), for checking the camera without a browser
# --------------------------------------------------------------------------
if '--preview' in sys.argv:
	from PIL import Image, ImageDraw

	out = sys.argv[sys.argv.index('--preview') + 1]
	img = Image.new('RGB', (W, H), GROUND)
	ov = Image.new('RGBA', (W, H))
	for layer in (0, 0.5, 1, 2, 3, 4):
		dr = ImageDraw.Draw(ov)
		for lay, pts, rgb, alpha in PREVIEW:
			if lay == layer:
				dr.polygon([(round(x), round(y)) for x, y in pts], fill=rgb + (round(alpha * 255),))
		img = Image.alpha_composite(img.convert('RGBA'), ov)
		ov = Image.new('RGBA', (W, H))
		if layer == 0.5:
			d2 = ImageDraw.Draw(img)
			rp = [proj((x, y, 0)) for x, y in ROUTE]
			d2.line(rp, fill=(224, 102, 43), width=8)
			d2.polygon([proj((x, y, 0)) for x, y in POLY], outline=(43, 76, 128), width=4)
	img.convert('RGB').save(out)
	print('preview', out)
