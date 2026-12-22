"""Generate the editable district traffic dataset from public source snapshots."""

import argparse
import csv
import json
import math
import tempfile
import zipfile
from collections import Counter, defaultdict
from pathlib import Path

from traffic_geometry import Network, Projection, add, area_intervals, bearing, bounds, dist, dot, overlaps, scale, subtract
from traffic_sources import JARTIC_PAGE, fetch_jartic, fetch_osm, osm_observations, osm_records, osm_xml, read_jartic


def subtract_intervals(runs, exclusions):
    for road, low, high, direction in runs:
        pieces = [(low, high)]
        for ex_road, ex_low, ex_high, _ in exclusions:
            if ex_road != road:
                continue
            pieces = [(start, end) for a, b in pieces for start, end in
                      ((a, min(b, ex_low)), (max(a, ex_high), b)) if end - start > 0.5]
        for start, end in pieces:
            yield road, start, end, direction


def line_intervals(record, network, projection):
    points = [projection.xy(point) for point in record['points']]
    excluded_lines = []
    excluded_areas = []
    for group in record.get('exclusions', []):
        coordinates = [projection.xy(p) for p in group]
        if len(group) >= 4 and group[0] == group[-1]:
            excluded_areas.append(coordinates)
        elif len(group) >= 2:
            excluded_lines.extend(network.match_line(coordinates))
    if record.get('zone'):
        if len(points) < 4 or dist(points[0], points[-1]) > 2:
            return []
        # The k_2.1 perimeter flag does not identify the included portions of a partly included perimeter.
        content = record.get('conditions', {}).get('規制内容', '')
        whole_perimeter = record.get('perimeter') == '1' and any(word in content for word in ('全周', '外周道路すべて', '外周道路全て'))
        runs = list(area_intervals(network, points, excluded_areas, whole_perimeter))
    else:
        if len(points) < 2:
            return []
        runs = network.match_line(points)
        for hole in excluded_areas:
            excluded_lines.extend(area_intervals(network, hole, [], True))
    return list(subtract_intervals(runs, excluded_lines))


def priority(record):
    return (record['source'] != 'JARTIC', bool(record.get('zone')), record['id'])


def same_rule(a, b):
    return a is not None and b is not None and all(a.get(key) == b.get(key) for key in ('speed', 'conditions'))


def matched_intervals(records, network, projection, unresolved):
    pools = defaultdict(list)
    for record in records:
        if record['type'] == 'speed' and record.get('speed') is None:
            unresolved.append(dict(record, reason='missing-numeric-speed'))
            continue
        intervals = line_intervals(record, network, projection)
        if not intervals:
            continue
        for road, low, high, sense in intervals:
            direction = record.get('direction')
            directions = [direction * sense] if direction else [-1, 1]
            for value in directions:
                pools[record['type'], road, value].append(dict(record, low=low, high=high))

    result = {}
    for key, candidates in pools.items():
        # JARTIC one-way rules have priority even when OSM has the opposite orientation.
        kind, road, direction = key
        opposite = pools.get((kind, road, -direction), []) if kind == 'oneway' else []
        cuts = sorted({p[field] for p in candidates + opposite for field in ('low', 'high')})
        parts = []
        for low, high in zip(cuts, cuts[1:]):
            middle = (low + high) / 2
            active = [p for p in candidates if p['low'] < middle < p['high']]
            opposing = [p for p in opposite if p['low'] < middle < p['high']]
            if not active:
                continue
            preferred = min(active, key=priority)
            if kind == 'oneway':
                if preferred['source'] == 'OSM' and any(p['source'] == 'JARTIC' for p in opposing):
                    continue
                if preferred.get('direction') is None:
                    inferred = [p for p in active + opposing if p['source'] == 'OSM']
                    if not inferred or {p['id'] for p in inferred} & {p['id'] for p in opposing}:
                        continue
                    preferred = dict(preferred, directionEvidence='OSM')
                elif any(p['source'] == preferred['source'] and p.get('direction') for p in opposing):
                    continue
            if parts and abs(parts[-1]['high'] - low) < 0.05 and parts[-1]['id'] == preferred['id']:
                parts[-1]['high'] = high
            else:
                parts.append(dict(preferred, low=low, high=high))
        result[key] = parts
    for record in records:
        if record['type'] == 'oneway' and record.get('direction') is None and any(
                p['id'] == record['id'] for pool in pools.values() for p in pool) and not any(
                p['id'] == record['id'] for parts in result.values() for p in parts):
            unresolved.append(dict(record, reason='missing-oneway-direction-code'))
    return result


def at_station(parts, station):
    return next((p for p in parts if p['low'] < station < p['high']), None)


def adjacent_interval(matches, network, kind, road, station, sign, outgoing):
    side = 1 if outgoing else -1
    target = station + 0.8 * sign * side
    if 0 < target < network.lengths[road]:
        inside = at_station(matches.get((kind, road, sign), []), target)
        if inside is not None or min(station, network.lengths[road] - station) > 1.6:
            return inside
    _, tangent = network.frame(road, station)
    direction = scale(tangent, sign)
    candidates = []
    for other, end in network.neighbours(road, station):
        other_sign = side if end == 0 else -side
        _, other_tangent = network.frame(other, end)
        similarity = dot(direction, scale(other_tangent, other_sign))
        if similarity > 0.8:
            probe = min(2, network.lengths[other] / 2)
            part = at_station(matches.get((kind, other, other_sign), []), end + probe * other_sign * side)
            candidates.append((similarity, part))
    return max(candidates, key=lambda item: item[0])[1] if candidates else None


def clipped(network, road, station):
    data = network.roads[road]
    return (station < 0.8 and data.get('cutStart')) or (network.lengths[road] - station < 0.8 and data.get('cutEnd'))


def confirmed_edge(record, network, projection, road, station):
    if clipped(network, road, station):
        return False
    location, _ = network.frame(road, station)
    points = record['points']
    if record.get('zone'):
        # A genuine zone edge crosses the source polygon or a declared exclusion.
        paths = [points, *record.get('exclusions', [])]
        for path in paths:
            metric = [projection.xy(p) for p in path]
            for a, b in zip(metric, metric[1:]):
                vector = subtract(b, a)
                length_squared = dot(vector, vector)
                if length_squared:
                    fraction = min(1, max(0, dot(subtract(location, a), vector) / length_squared))
                    if dist(location, add(a, scale(vector, fraction))) < 0.15:
                        return True
        return False
    edges = [points[0], points[-1], *(p for group in record.get('exclusions', []) for p in group)]
    return any(dist(location, projection.xy(point)) < 11 for point in edges)


def relative_arrow(approach, target):
    change = (target - approach + 180) % 360 - 180
    if abs(change) < 35:
        return 'straight'
    return 'right' if change > 0 else 'left'


def add_sign(signs, network, projection, fixtures, record, road, station, direction, kind, event, plate=None, arrows=None):
    origin, _ = network.frame(road, station)
    preferred = network.roads[road]
    sign_width = preferred.get('width') or 6
    sidewalk = preferred.get('left' if direction == 1 else 'right') or 0
    lateral = sign_width / 2 + min(max(sidewalk * 0.35, 0.35), 0.85)
    for move in (0, -1, 1, -2.5, 2.5, -4, 4, -7, 7):
        position = min(max(station + move, 0), network.lengths[road])
        center, tangent = network.frame(road, position)
        travel = scale(tangent, direction)
        candidate = add(center, scale((-travel[1], travel[0]), lateral))
        if any(dist(other, candidate) < 1.1 for other in fixtures):
            continue
        if any(gap < (network.roads[other].get('width') or 6) / 2 + 0.2
               for gap, other, _, _ in network.candidates(candidate)):
            continue
        rotation = round((bearing(travel) + 180) % 360, 2)
        if any(sign['modelId'] == kind and sign.get('plate') == plate
               and sign.get('speed') == record.get('speed')
               and abs((sign['rotation'] - rotation + 180) % 360 - 180) < 25
               and dist(projection.xy((sign['lon'], sign['lat'])), candidate) < 2.5 for sign in signs):
            return
        if any(dist(projection.xy((sign['lon'], sign['lat'])), candidate) < 0.85 for sign in signs):
            continue
        lon, lat = projection.lonlat(candidate)
        anchor_lon, anchor_lat = projection.lonlat(origin)
        identity = f"{record['id']}-{road}-{event}-{direction}-"
        position_index = sum(sign['id'].startswith(identity) for sign in signs)
        sign = {'id': f'{identity}{position_index}',
                'kind': 'sign', 'lon': lon, 'lat': lat, 'height': 2.6, 'rotation': rotation,
                'roadId': road, 'junctionId': None, 'modelId': kind, 'source': record['source'],
                'sourceId': record['id'], 'status': '推定配置', 'event': event,
                'approachBearing': round(bearing(travel), 2), 'regulationPoint': [anchor_lon, anchor_lat],
                'updatedAt': record.get('updatedAt'), 'conditions': record.get('conditions', {})}
        if plate:
            sign['plate'] = plate
        if record.get('speed'):
            sign['speed'] = record['speed']
        if arrows:
            sign['arrows'] = arrows
            sign['arrow'] = ','.join(dict.fromkeys(relative_arrow(sign['approachBearing'], target) for target in arrows))
        if kind == 'oneway':
            sign['allowedBearing'] = arrows[0] if arrows else sign['approachBearing']
            sign['arrow'] = relative_arrow(sign['approachBearing'], sign['allowedBearing'])
            sign['oneWayVariant'] = '326-B' if sign['arrow'] == 'straight' else '326-A'
        signs.append(sign)
        return


def generate_linear(matches, network, projection, signs, fixtures):
    regulations = []
    for (kind, road, sign), parts in sorted(matches.items()):
        for part in parts:
            low, high = part['low'], part['high']
            start, end = (low, high) if sign == 1 else (high, low)
            before = adjacent_interval(matches, network, kind, road, start, sign, outgoing=False)
            after = adjacent_interval(matches, network, kind, road, end, sign, outgoing=True)
            start_real = confirmed_edge(part, network, projection, road, start)
            end_real = confirmed_edge(part, network, projection, road, end)
            points = network.points(road, low, high)
            if sign == -1:
                points.reverse()
            regulation = export_record(part, road, [projection.lonlat(p) for p in points], f'{sign}-{round(low * 10)}')
            regulation.update(direction=sign, start=start_real and before is None, end=end_real and after is None)
            if kind == 'speed':
                one_way = matches.get(('oneway', road, -sign), [])
                blocked = at_station(one_way, (low + high) / 2) is not None
                regulation.update(start=start_real and not same_rule(part, before) and not blocked,
                                  end=end_real and not same_rule(part, after) and not blocked)
                if regulation['start']:
                    add_sign(signs, network, projection, fixtures, part, road, start, sign, kind, 'start',
                             '505-C' if part.get('zone') else '505-B')
                if regulation['end'] and after is None:
                    add_sign(signs, network, projection, fixtures, part, road, end, sign, kind, 'end',
                             '507-D' if part.get('zone') else '507-B')
            else:
                if regulation['start']:
                    add_sign(signs, network, projection, fixtures, part, road, start, sign, kind, 'oneway-entry', '505-B')
                if regulation['end']:
                    add_sign(signs, network, projection, fixtures, part, road, end, -sign, 'noentry', 'oneway-exit')
                if before and not clipped(network, road, start):
                    _, tangent = network.frame(road, start)
                    for branch, branch_end in network.neighbours(road, start):
                        _, branch_tangent = network.frame(branch, branch_end)
                        if abs(dot(tangent, branch_tangent)) > 0.8:
                            continue
                        incoming = -1 if branch_end == 0 else 1
                        add_sign(signs, network, projection, fixtures, part, branch, branch_end, incoming,
                                 kind, 'oneway-junction-entry', arrows=[round(bearing(scale(tangent, sign)), 2)])
                if after and not clipped(network, road, end):
                    _, tangent = network.frame(road, end)
                    branches = [network.frame(branch, branch_end)[1] for branch, branch_end in network.neighbours(road, end)]
                    if any(abs(dot(tangent, branch_tangent)) <= 0.8 for branch_tangent in branches):
                        add_sign(signs, network, projection, fixtures, part, road, end, -sign, 'noentry', 'oneway-junction-exit')
            regulations.append(regulation)
    generate_repeats(matches, network, projection, signs, fixtures)
    return regulations


def generate_repeats(matches, network, projection, signs, fixtures):
    segments = {}
    for (kind, road, direction), parts in matches.items():
        if kind != 'speed':
            continue
        for part in parts:
            low, high = part['low'], part['high']
            if at_station(matches.get(('oneway', road, -direction), []), (low + high) / 2):
                continue
            start, end = (low, high) if direction == 1 else (high, low)
            segments[id(part)] = road, direction, part, start, end
    successors = {}
    predecessors = set()
    for key, (road, direction, part, _, end) in segments.items():
        next_part = adjacent_interval(matches, network, 'speed', road, end, direction, outgoing=True)
        if next_part is not part and id(next_part) in segments and same_rule(part, next_part):
            successors[key] = id(next_part)
            predecessors.add(id(next_part))
    visited = set()
    # Prefer the upstream end. Closed chains use the first stable input segment as an origin.
    for key in sorted(segments, key=predecessors.__contains__):
        chain = []
        while key in segments and key not in visited:
            visited.add(key)
            chain.append(segments[key])
            key = successors.get(key)
        total = sum(abs(end - start) for _, _, _, start, end in chain)
        if total < 150:
            continue
        count = int(total // 150)
        spacing = total / count
        target = spacing / 2
        for road, direction, part, start, end in chain:
            length = abs(end - start)
            while target < length:
                station = start + direction * target
                safer_low = max(min(start, end), 7)
                safer_high = min(max(start, end), network.lengths[road] - 7)
                if safer_low <= safer_high:
                    station = min(safer_high, max(safer_low, station))
                    add_sign(signs, network, projection, fixtures, part, road, station, direction, 'speed',
                             'repeat', '506-2' if part.get('zone') else None)
                target += spacing
            target -= length


def export_record(record, road, coordinates, suffix):
    result = {'id': f"{record['id']}-{road}-{suffix}", 'type': record['type'], 'roadId': road,
              'points': coordinates, 'source': record['source'], 'sourceId': record['id'], 'status': 'データ取得済み'}
    for field in ('sourceKey', 'speed', 'zone', 'perimeter', 'conditions', 'directionCode', 'directionEvidence', 'crossingCount', 'attributes', 'updatedAt'):
        if record.get(field) is not None:
            result[field] = record[field]
    return result


def point_matches(record, network, projection, path_regulations):
    location = projection.xy(record['points'][0])
    kind = record['type']
    approaches = record.get('approaches', [])
    if approaches:
        matches = []
        for approach in approaches:
            approach_xy = projection.xy(approach)
            vector = subtract(location, approach_xy)
            length = dist(location, approach_xy)
            if length < 0.5:
                continue
            heading = scale(vector, 1 / length)
            candidates = network.candidates(add(location, scale(heading, -min(4, length / 2))), heading)
            if candidates:
                _, road, station, direction = candidates[0]
                target = network.candidates(location, heading)
                station = next((p[2] for p in target if p[1] == road), station)
                matches.append((road, station, direction))
        return matches
    if kind == 'crossing' and (record.get('crossingCount') or 1) > 1:
        return []
    candidates = network.candidates(location)
    if not candidates or candidates[0][0] > 6:
        return []
    if len(candidates) > 1 and candidates[1][0] - candidates[0][0] < 1.25:
        return []
    _, road, station, _ = candidates[0]
    if kind == 'crossing':
        return [(road, station, None)]
    if kind == 'stop':
        # A stop-line close to only one junction endpoint indicates the approach.
        count = network.lengths[road]
        near = [end for end in (0, count) if abs(end - station) <= 15 and list(network.neighbours(road, end))]
        if len(near) == 1 and 1.25 < abs(near[0] - station):
            return [(road, station, -1 if near[0] == 0 else 1)]
    if kind == 'noentry':
        for sign in (-1, 1):
            end = 0 if sign == -1 else network.lengths[road]
            if abs(end - station) < 12 and at_station(path_regulations.get(('oneway', road, sign), []), end - sign * 2):
                return [(road, station, -sign)]
    return [(road, station, None)]


def generate_points(records, matches, network, projection, regulations, signs, fixtures, unresolved):
    for record in sorted(records, key=priority):
        location = projection.xy(record['points'][0])
        kind = record['type']
        candidates = point_matches(record, network, projection, matches)
        if not candidates:
            if network.candidates(location):
                unresolved.append(dict(record, reason='ambiguous-road-or-intersection-record'))
            continue
        for road, station, direction in candidates:
            anchor, _ = network.frame(road, station)
            if any(rule['type'] == kind and rule['roadId'] == road and rule.get('direction') == direction
                   and dist(projection.xy(rule['points'][0]), anchor) < 4 for rule in regulations):
                continue
            regulation = export_record(record, road, [projection.lonlat(anchor)], str(direction))
            regulation.update(direction=direction, originalPoint=list(record['points'][0]))
            regulations.append(regulation)
            if kind == 'crossing':
                continue
            if direction is None:
                unresolved.append(dict(record, roadId=road, reason='ambiguous-approach'))
                continue
            arrows = []
            if kind == 'direction':
                if not record.get('allowed') and record.get('prohibited'):
                    junction = 0 if station < network.lengths[road] / 2 else network.lengths[road]
                    blocked = [subtract(projection.xy(p), location) for p in record['prohibited']]
                    blocked = [scale(vector, 1 / math.hypot(*vector)) for vector in blocked if math.hypot(*vector) > 0.5]
                    for other, end in network.neighbours(road, junction):
                        target = network.frame(other, end)[1]
                        target = scale(target, 1 if end == 0 else -1)
                        if all(dot(vector, target) < 0.82 for vector in blocked):
                            arrows.append(round(bearing(target), 2))
                else:
                    arrows = [round(bearing(subtract(projection.xy(p), location)), 2) for p in record.get('allowed', [])
                              if dist(projection.xy(p), location) > 0.5]
                if not arrows:
                    unresolved.append(dict(record, roadId=road, reason='ambiguous-permitted-directions'))
                    continue
            if kind == 'stop':
                station -= direction * min(4, (network.roads[road].get('width') or 6) / 2) if list(network.neighbours(road, station)) else 0
            add_sign(signs, network, projection, fixtures, record, road, station, direction, kind, kind, arrows=arrows)


def import_traffic(roads, jartic, osm, fixtures=(), observations=()):
    boundary = roads['boundary']
    west, south, east, north = bounds(boundary)
    projection = Projection(((west + east) / 2, (south + north) / 2))
    network = Network(roads['roads'], projection)
    fixtures = [projection.xy((item['lon'], item['lat'])) for item in fixtures
                if isinstance(item.get('lon'), (int, float)) and isinstance(item.get('lat'), (int, float))]
    records = [*jartic, *osm]
    lines = [r for r in records if r['type'] in {'oneway', 'speed'}]
    points = [r for r in records if r['type'] not in {'oneway', 'speed'}]
    unresolved = []
    matches = matched_intervals(lines, network, projection, unresolved)
    signs = []
    regulations = generate_linear(matches, network, projection, signs, fixtures)
    generate_points(points, matches, network, projection, regulations, signs, fixtures, unresolved)
    attributes = []
    for source_id, tags, points in observations:
        coordinates = [projection.xy(p) for p in points]
        if len(coordinates) == 1:
            candidates = network.candidates(coordinates[0])
            if candidates:
                _, road, station, _ = candidates[0]
                attributes.append({'sourceId': source_id, 'roadId': road, 'tags': tags,
                                   'points': [projection.lonlat(network.frame(road, station)[0])]})
            continue
        for road, low, high, direction in network.match_line(coordinates):
            attributes.append({'sourceId': source_id, 'roadId': road, 'tags': tags, 'direction': direction,
                               'points': [projection.lonlat(p) for p in network.points(road, low, high)]})
    return {'signs': signs, 'regulations': regulations, 'unresolved': unresolved, 'osmAttributes': attributes}


def main():
    area = Path(__file__).resolve().parents[2] / 'data' / 'areas' / 'takuhoku-7-2'
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--roads', type=Path, default=area / 'roads.json')
    parser.add_argument('--output', type=Path)
    parser.add_argument('--fixtures', type=Path, help='existing equipment JSON to avoid during sign placement')
    parser.add_argument('--cache', type=Path, default=Path(tempfile.gettempdir()) / 'aokan-traffic-cache')
    parser.add_argument('--region', default='R01', help='JARTIC catalog region ID')
    parser.add_argument('--jartic', type=Path, help='local JARTIC ZIP or CP932 CSV')
    parser.add_argument('--osm', type=Path, help='local Overpass JSON or OSM map XML')
    parser.add_argument('--offline', action='store_true', help='do not make network requests')
    parser.add_argument('--refresh', action='store_true', help='refresh the cached catalog and OSM query')
    args = parser.parse_args()
    if args.offline and args.refresh:
        parser.error('--offline and --refresh cannot be combined')
    roads = json.loads(args.roads.read_text(encoding='utf-8-sig'))
    fixtures_file = args.fixtures
    if fixtures_file is None and (args.roads.parent / 'equipment.json').exists():
        fixtures_file = args.roads.parent / 'equipment.json'
    fixtures = json.loads(fixtures_file.read_text(encoding='utf-8-sig')) if fixtures_file else []
    if isinstance(fixtures, dict):
        fixtures = fixtures.get('equipment', fixtures.get('items', []))
    projection = Projection(roads['boundary'][0])
    x0, y0, x1, y1 = bounds([projection.xy(p) for road in roads['roads'] for p in road['points']])
    west, south = projection.lonlat((x0 - 18, y0 - 18))
    east, north = projection.lonlat((x1 + 18, y1 + 18))
    bbox = west, south, east, north
    sources = {
        'JARTIC': {'source': JARTIC_PAGE, 'attribution': '「交通規制情報」（公益財団法人日本道路交通情報センター）を加工して作成',
                   'terms': 'https://www.jartic.or.jp/d/opendata/riyou_kiyaku.pdf', 'status': '未設定'},
        'OSM': {'source': 'https://www.openstreetmap.org/', 'attribution': '© OpenStreetMap contributors',
                'terms': 'https://www.openstreetmap.org/copyright', 'license': 'ODbL 1.0', 'status': '未設定'},
    }
    stats = Counter()
    jartic = []
    osm = []
    observations = []
    try:
        path, metadata = (args.jartic, {'file': args.jartic.name}) if args.jartic else fetch_jartic(args.cache, args.region, args.refresh, args.offline)
        jartic = list(read_jartic(path, bbox, stats))
        sources['JARTIC'].update(metadata, status='データ取得済み', **stats)
    except (OSError, ValueError, StopIteration, csv.Error, zipfile.BadZipFile) as error:
        sources['JARTIC']['error'] = str(error)
    try:
        if args.osm:
            data = osm_xml(args.osm) if args.osm.suffix.lower() in {'.osm', '.xml'} else json.loads(args.osm.read_bytes())
            metadata = {'file': args.osm.name}
        else:
            data, metadata = fetch_osm(args.cache, bbox, args.refresh, args.offline)
        osm = [r for r in osm_records(data) if overlaps(bbox, bounds(r['points']))]
        observations = [r for r in osm_observations(data) if overlaps(bbox, bounds(r[2]))]
        sources['OSM'].update(metadata, status='データ取得済み', boundingBoxRecords=len(osm))
    except (OSError, ValueError, KeyError) as error:
        sources['OSM']['error'] = str(error)
    result = import_traffic(roads, jartic, osm, fixtures, observations)
    output = args.output or args.roads.with_name('traffic.json')
    if output.exists() and all(source['status'] == '未設定' for source in sources.values()):
        parser.exit(1, f'No sources acquired. Existing traffic is retained. {json.dumps(sources, ensure_ascii=False)}\n')
    result.update(sources=sources, schemaVersion=1)
    with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', dir=output.parent, delete=False) as temp:
        json.dump(result, temp, ensure_ascii=False, indent=2)
        temp.write('\n')
    Path(temp.name).replace(output)
    print(json.dumps({'sources': sources, 'regulations': Counter(r['type'] for r in result['regulations']),
                      'signs': Counter(s['modelId'] for s in result['signs']),
                      'unresolved': Counter(r['reason'] for r in result['unresolved'])}, ensure_ascii=False))


if __name__ == '__main__':
    main()
