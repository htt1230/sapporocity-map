"""Local metre coordinates and heading-aware road matching for traffic import."""

from collections import defaultdict
from dataclasses import dataclass
from math import atan2, ceil, cos, degrees, dist, floor, radians


def add(a, b):
    return a[0] + b[0], a[1] + b[1]


def subtract(a, b):
    return a[0] - b[0], a[1] - b[1]


def scale(a, k):
    return a[0] * k, a[1] * k


def dot(a, b):
    return a[0] * b[0] + a[1] * b[1]


def cross(a, b):
    return a[0] * b[1] - a[1] * b[0]


def interpolate(a, b, t):
    return add(a, scale(subtract(b, a), t))


def bearing(direction):
    return degrees(atan2(direction[0], direction[1])) % 360


def bounds(points):
    xs, ys = zip(*points)
    return min(xs), min(ys), max(xs), max(ys)


def overlaps(a, b):
    return a[0] <= b[2] and b[0] <= a[2] and a[1] <= b[3] and b[1] <= a[3]


class Projection:
    def __init__(self, origin):
        self.origin = origin
        self.x_scale = 111320 * cos(radians(origin[1]))

    def xy(self, point):
        return ((point[0] - self.origin[0]) * self.x_scale,
                (point[1] - self.origin[1]) * 111132)

    def lonlat(self, point):
        return [round(self.origin[0] + point[0] / self.x_scale, 9),
                round(self.origin[1] + point[1] / 111132, 9)]


@dataclass
class Segment:
    road: str
    a: tuple
    b: tuple
    start: float
    length: float
    direction: tuple

    def project(self, point):
        along = max(0, min(self.length, dot(subtract(point, self.a), self.direction)))
        return self.start + along, dist(add(self.a, scale(self.direction, along)), point)


class Network:
    cell_size = 25
    match_radius = 10

    def __init__(self, roads, projection):
        self.roads = {road['id']: road for road in roads}
        self.segments = defaultdict(list)
        self.cells = defaultdict(list)
        self.ends = defaultdict(list)
        self.lengths = {}
        for road in roads:
            points = [projection.xy(p) for p in road['points']]
            start = 0
            for a, b in zip(points, points[1:]):
                length = dist(a, b)
                if length < 0.01:
                    continue
                segment = Segment(road['id'], a, b, start, length,
                                  scale(subtract(b, a), 1 / length))
                start += length
                self.segments[road['id']].append(segment)
                for cell in self.grid_keys(bounds((a, b)), self.match_radius):
                    self.cells[cell].append(segment)
            if start > 0:
                self.lengths[road['id']] = start
                for station, point in ((0, points[0]), (start, points[-1])):
                    self.ends[self.cell(point)].append((road['id'], station, point))

    def cell(self, point):
        return tuple(floor(value / self.cell_size) for value in point)

    def grid_keys(self, bbox, inset):
        x0, y0 = self.cell((bbox[0] - inset, bbox[1] - inset))
        x1, y1 = self.cell((bbox[2] + inset, bbox[3] + inset))
        for x in range(x0, x1 + 1):
            for y in range(y0, y1 + 1):
                yield x, y

    def frame(self, road, station):
        station = max(0, min(self.lengths[road], station))
        segment = next(s for s in self.segments[road] if s.start + s.length >= station)
        return add(segment.a, scale(segment.direction, station - segment.start)), segment.direction

    def points(self, road, low, high):
        return [self.frame(road, low)[0],
                *(s.b for s in self.segments[road] if low < s.start + s.length < high),
                self.frame(road, high)[0]]

    def candidates(self, point, heading=None):
        best = {}
        for segment in self.cells[self.cell(point)]:
            station, gap = segment.project(point)
            if gap > self.match_radius:
                continue
            agreement = dot(segment.direction, heading) if heading else 1
            if abs(agreement) < 0.78:
                continue
            score = gap + (1 - abs(agreement)) * 12
            candidate = (score, segment.road, station, 1 if agreement > 0 else -1)
            if segment.road not in best or candidate < best[segment.road]:
                best[segment.road] = candidate
        return sorted(best.values())

    def neighbours(self, road, station, tolerance=1.6):
        point, _ = self.frame(road, station)
        for cell in self.grid_keys(bounds([point]), tolerance):
            for other, other_station, end in self.ends[cell]:
                if other != road and dist(point, end) <= tolerance:
                    yield other, other_station

    def match_line(self, points):
        """Project short subsegments in sequence, preferring continuous road paths."""
        runs = []
        previous = None
        for a, b in zip(points, points[1:]):
            length = dist(a, b)
            if length < 0.01:
                continue
            heading = scale(subtract(b, a), 1 / length)
            steps = ceil(length / 4)
            for index in range(steps):
                start = interpolate(a, b, index / steps)
                end = interpolate(a, b, (index + 1) / steps)
                candidates = self.candidates(interpolate(start, end, 0.5), heading)
                if not candidates:
                    previous = None
                    continue
                linked = set()
                if previous:
                    linked.add(previous[0])
                    linked.update(road for road, _ in self.neighbours(*previous, tolerance=5))
                score, road, station, sign = min(
                    candidates, key=lambda item: item[0] + (2 if linked and item[1] not in linked else 0))
                heading_segments = [s for s in self.segments[road] if abs(dot(s.direction, heading)) >= 0.78]
                low, high = sorted(min((s.project(p) for s in heading_segments), key=lambda p: p[1])[0]
                                   for p in (start, end))
                if high - low < 0.05:
                    continue
                if previous and runs[-1][0] == road and runs[-1][3] == sign and low <= runs[-1][2] + 2 and high >= runs[-1][1] - 2:
                    last = runs[-1]
                    runs[-1] = road, min(low, last[1]), max(high, last[2]), sign
                else:
                    runs.append((road, low, high, sign))
                previous = road, station
        return [run for run in runs if run[2] - run[1] > 2]


def inside(point, ring, edge=False):
    """Ray crossing test with explicit handling of points on the ring."""
    x, y = point
    enclosed = False
    for a, b in zip(ring, ring[1:] + ring[:1]):
        vector = subtract(b, a)
        from_a = subtract(point, a)
        length = dist(a, b)
        if length > 0 and abs(cross(vector, from_a)) <= length * 0.02 and 0 <= dot(from_a, vector) <= length ** 2:
            return edge
        if (a[1] > y) != (b[1] > y) and x < a[0] + (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]):
            enclosed = not enclosed
    return enclosed


def area_intervals(network, ring, holes, edge=False):
    for road, segments in network.segments.items():
        intervals = []
        for segment in segments:
            cuts = {0, segment.length}
            for boundary in (ring, *holes):
                for a, b in zip(boundary, boundary[1:] + boundary[:1]):
                    path = subtract(b, a)
                    offset = subtract(a, segment.a)
                    determinant = cross(segment.direction, path)
                    if abs(determinant) < 1e-8:
                        if abs(cross(offset, segment.direction)) < 0.02:
                            cuts.update(s for p in (a, b) if 0 < (s := dot(subtract(p, segment.a), segment.direction)) < segment.length)
                        continue
                    station = cross(offset, path) / determinant
                    fraction = cross(offset, segment.direction) / determinant
                    if 0 < station < segment.length and 0 <= fraction <= 1:
                        cuts.add(station)
            stations = sorted(cuts)
            for start, end in zip(stations, stations[1:]):
                point = add(segment.a, scale(segment.direction, (start + end) / 2))
                if not inside(point, ring, edge) or any(inside(point, hole, True) for hole in holes):
                    continue
                low, high = segment.start + start, segment.start + end
                if intervals and low - intervals[-1][1] < 0.01:
                    intervals[-1] = intervals[-1][0], high
                else:
                    intervals.append((low, high))
        for low, high in intervals:
            if high - low > 0.5:
                yield road, low, high, 1
