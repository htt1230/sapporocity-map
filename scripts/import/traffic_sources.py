"""Cache source snapshots and stream JARTIC k_2.1 into local records."""

import csv
import io
import json
import re
import shutil
import tempfile
import urllib.parse
import urllib.request
import zipfile
from datetime import datetime, timezone

from traffic_geometry import bounds, overlaps

JARTIC_PAGE = 'https://www.jartic.or.jp/service/opendata/'
JARTIC_CATALOG = 'https://www.jartic.or.jp/d/opendata/opendata.json'
OVERPASS = 'https://overpass.kumi.systems/api/interpreter'
OSM_MAP = 'https://api.openstreetmap.org/api/0.6/map'
JARTIC_CODES = {'11': 'oneway', '12': 'direction', '13': 'noentry', '63': 'stop',
                '85': 'crossing', '112': 'speed', '114': 'speed'}
OSM_ROADS = {'motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified',
             'residential', 'living_street', 'service', 'road', 'motorway_link',
             'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link'}


def download(url, destination, refresh=False, offline=False):
    if destination.exists() and not refresh:
        return destination
    if offline:
        raise FileNotFoundError(f'No cached snapshot for {url}')
    destination.parent.mkdir(parents=True, exist_ok=True)
    request = urllib.request.Request(url, headers={'User-Agent': 'aokan-roadmodule/1.0 (regional traffic import)'})
    with urllib.request.urlopen(request, timeout=35) as response:
        with tempfile.NamedTemporaryFile(dir=destination.parent, delete=False) as output:
            temp = destination.parent / output.name
            try:
                shutil.copyfileobj(response, output)
            except BaseException:
                output.close()
                temp.unlink()
                raise
    temp.replace(destination)
    return destination


def fetch_jartic(cache, region, refresh, offline=False):
    catalog_path = download(JARTIC_CATALOG, cache / 'jartic' / 'opendata.json', refresh, offline)
    catalog = json.loads(catalog_path.read_bytes())
    dataset = next(item for item in catalog if item['type'] == 'typeD')
    resource = next(item for item in dataset['targetList'] if item['id'] == region)
    link = resource['link'].lstrip('/')
    if not re.fullmatch(r'\d{12}/typeD_[a-z_]+\.zip', link):
        raise ValueError(f'Unexpected JARTIC resource path {link!r}')
    url = urllib.parse.urljoin(JARTIC_CATALOG, link)
    return download(url, cache / 'jartic' / link, offline=offline), {'url': url, 'month': dataset['targetMonth'],
                                                                  'released': dataset['releaseDay']}


def fetch_osm(cache, bbox, refresh, offline=False):
    west, south, east, north = bbox
    key = ','.join(f'{p:.6f}' for p in (south, west, north, east))
    box = f'({key})'
    query = (f'[out:json][timeout:25];(way[highway]{box};node[highway~"^(crossing|stop|traffic_signals)$"]{box};'
             f'node[traffic_sign]{box};relation[type=restriction][restriction~"^only_"]{box};);'
             'out body geom;')
    link = OVERPASS + '?' + urllib.parse.urlencode({'data': query})
    osm_cache = cache / 'osm'
    xml_path = osm_cache / f'{key}.xml'
    try:
        if xml_path.exists() and not refresh and not (osm_cache / f'{key}.json').exists():
            raise FileNotFoundError('Using the cached OSM map extract')
        path = download(link, osm_cache / f'{key}.json', refresh, offline)
        dataset = json.loads(path.read_bytes())
        if 'remark' in dataset or 'elements' not in dataset:
            raise ValueError(dataset.get('remark', 'OSM elements absent'))
        return dataset, {'url': OVERPASS, 'timestamp': dataset.get('osm3s', {}).get('timestamp_osm_base')}
    except (OSError, ValueError):
        # The OSM map endpoint is an equivalent fallback for a small local bounds query.
        link = OSM_MAP + '?' + urllib.parse.urlencode({'bbox': f'{west},{south},{east},{north}'})
        path = download(link, xml_path, refresh, offline)
        return osm_xml(path), {'url': OSM_MAP,
                               'timestamp': datetime.fromtimestamp(path.stat().st_mtime, timezone.utc).isoformat()}


def osm_xml(path):
    import xml.etree.ElementTree as ET

    root = ET.parse(path).getroot()
    nodes = {node.attrib['id']: node.attrib for node in root.findall('node')}
    elements = []
    for item in root:
        if item.tag not in {'node', 'way', 'relation'}:
            continue
        tags = {tag.attrib['k']: tag.attrib['v'] for tag in item.findall('tag')}
        element = {'type': item.tag, 'id': int(item.attrib['id']), 'tags': tags}
        if item.tag == 'node':
            element.update(lon=float(item.attrib['lon']), lat=float(item.attrib['lat']))
        elif item.tag == 'way':
            refs = [child.attrib['ref'] for child in item.findall('nd')]
            if not all(ref in nodes for ref in refs):
                continue
            element['nodes'] = list(map(int, refs))
            element['geometry'] = [{'lon': float(nodes[ref]['lon']), 'lat': float(nodes[ref]['lat'])} for ref in refs]
        else:
            element['members'] = [dict(child.attrib, ref=int(child.attrib['ref'])) for child in item.findall('member')]
        elements.append(element)
    return {'elements': elements}


def coordinate_groups(value):
    groups = []
    for group in value.split('/'):
        points = []
        for pair in group.split(';'):
            if not pair.strip():
                continue
            try:
                lon, lat = map(float, pair.split())
            except ValueError:
                points = []
                break
            if not 122 <= lon <= 154 or not 20 <= lat <= 46:
                points = []
                break
            points.append((lon, lat))
        if points:
            groups.append(points)
    return groups


def speed_value(text):
    match = re.fullmatch(r'(\d{1,3})(?:\s*(?:km/h|kph))?', text.strip())
    return int(match[1]) if match and int(match[1]) > 0 else None


def jartic_identity(row, line):
    key = row[20].strip()
    # Note-version exports prefix the original identifier with a month and row sequence.
    provisional = re.fullmatch(r'(\d\d)20\d\d(?:0[1-9]|1[0-2])\d{7}([a-zA-Z0-9]{17})', key)
    if provisional and provisional[1] == row[1].zfill(2) and int(provisional[2], 36) != 0:
        return provisional[2]
    if key:
        return key
    return '-'.join((row[21], row[22])) if row[21] else f'row-{line}'


def jartic_csv(file, bbox, stats):
    csv.field_size_limit(16_000_000)
    reader = csv.reader(file)
    header = next(reader, [])
    expected = {11: '共通規制種別コード', 23: '規制場所の経度緯度', 39: '指定・禁止方向の別コード', 137: '速度'}
    if len(header) < 158 or any(header[i].strip() != label for i, label in expected.items()):
        raise ValueError('JARTIC k_2.1 CSV header does not match the expected format')
    for row in reader:
        stats['rowsRead'] += 1
        if len(row) < 158 or row[0] != 'k_2.1' or row[11] not in JARTIC_CODES:
            continue
        code = row[11]
        locations = coordinate_groups(row[23])
        for index, points in enumerate(locations):
            if not overlaps(bbox, bounds(points)):
                continue
            stats['boundingBoxRecords'] += 1
            # Keep all populated time, date, vehicle and exemption columns by their source labels.
            conditions = {name: value.strip() for name, value in zip(header[40:132], row[40:132]) if value.strip()}
            if row[28]:
                conditions['除外区間及び区域'] = row[28]
            exclusions = coordinate_groups(row[29])
            direction = {'1': -1, '2': 1}.get(row[39]) if code == '11' else None
            identity = jartic_identity(row, reader.line_num)
            yield {'id': f'jartic-{row[1]}-{row[2]}-{code}-{identity}-{index}',
                   'sourceKey': row[20] or None,
                   'source': 'JARTIC', 'type': JARTIC_CODES[code], 'points': points,
                   'conditions': conditions, 'exclusions': exclusions, 'direction': direction,
                   'directionCode': row[39] or None, 'shapeCode': row[12],
                   'approaches': [p for group in coordinate_groups(row[34]) for p in group],
                   'prohibited': [p for group in coordinate_groups(row[36]) for p in group],
                   'allowed': [p for group in coordinate_groups(row[38]) for p in group],
                   'zone': code == '114', 'perimeter': row[30] or None,
                   'speed': speed_value(row[137]), 'updatedAt': row[18] or None,
                   'crossingCount': int(row[154]) if row[154].isdigit() else None}


def read_jartic(path, bbox, stats):
    if path.suffix.lower() == '.zip':
        with zipfile.ZipFile(path) as archive:
            files = [entry for entry in archive.infolist() if entry.filename.lower().endswith('.csv')]
            if not files:
                raise ValueError('JARTIC ZIP contains no CSV')
            for entry in files:
                with io.TextIOWrapper(archive.open(entry), encoding='cp932', newline='') as source:
                    yield from jartic_csv(source, bbox, stats)
    else:
        with path.open(encoding='cp932', newline='') as source:
            yield from jartic_csv(source, bbox, stats)


def osm_observations(dataset):
    keys = {'highway', 'width', 'lanes', 'maxspeed', 'maxspeed:forward', 'maxspeed:backward',
            'oneway', 'traffic_sign', 'traffic_signals:direction', 'sidewalk', 'surface'}
    for element in dataset['elements']:
        tags = element.get('tags', {})
        attributes = {name: value for name, value in tags.items() if name in keys or name.startswith('sidewalk:')}
        if element['type'] == 'way' and tags.get('highway') in OSM_ROADS and element.get('geometry'):
            yield f"osm-way-{element['id']}", attributes, [(p['lon'], p['lat']) for p in element['geometry']]
        if element['type'] == 'node' and (tags.get('highway') == 'traffic_signals' or 'traffic_sign' in tags):
            yield f"osm-node-{element['id']}", attributes, [(element['lon'], element['lat'])]


def osm_records(dataset):
    elements = dataset['elements']
    ways = {el['id']: el for el in elements if el['type'] == 'way'
            and el.get('tags', {}).get('highway') in OSM_ROADS}
    for way in ways.values():
        tags = way['tags']
        points = [(p['lon'], p['lat']) for p in way.get('geometry', [])]
        if len(points) < 2:
            continue
        conditions = {k: v for k, v in tags.items() if ':conditional' in k or k.startswith('oneway:') or k in {'except', 'vehicle', 'motor_vehicle', 'access'}}
        common = {'id': f"osm-way-{way['id']}", 'source': 'OSM', 'points': points,
                  'conditions': conditions, 'attributes': tags}
        direction = {'yes': 1, 'true': 1, '1': 1, '-1': -1}.get(tags.get('oneway'))
        if direction:
            yield dict(common, type='oneway', direction=direction)
        normal_speed = speed_value(tags.get('maxspeed', ''))
        forward = speed_value(tags.get('maxspeed:forward', '')) or normal_speed
        backward = speed_value(tags.get('maxspeed:backward', '')) or normal_speed
        if forward and forward == backward:
            yield dict(common, type='speed', speed=forward, direction=None)
        else:
            for sign_value, speed in ((1, forward), (-1, backward)):
                if speed:
                    yield dict(common, type='speed', speed=speed, direction=sign_value)
    nodes = {el['id']: el for el in elements if el['type'] == 'node'}
    way_nodes = {}
    for way in ways.values():
        refs = way.get('nodes', [])
        geometry = way.get('geometry', [])
        for index, (ref, point) in enumerate(zip(refs, geometry)):
            way_nodes.setdefault(ref, []).append((index, geometry, point))
    for node in nodes.values():
        tags = node.get('tags', {})
        signs = re.split(r'[;,]', tags.get('traffic_sign', ''))
        if tags.get('highway') == 'crossing' and tags.get('crossing') not in {'no', 'unmarked'}:
            kind = 'crossing'
        elif tags.get('highway') == 'stop' or 'JP:330' in signs:
            kind = 'stop'
        elif 'JP:303' in signs:
            kind = 'noentry'
        else:
            continue
        approaches = []
        positions = way_nodes.get(node['id'], [])
        step = {'forward': -1, 'backward': 1}.get(tags.get('direction'))
        if step and len(positions) == 1:
            index, geometry, _ = positions[0]
            if 0 <= index + step < len(geometry):
                point = geometry[index + step]
                approaches.append((point['lon'], point['lat']))
        yield {'id': f"osm-node-{node['id']}", 'type': kind, 'source': 'OSM',
               'points': [(node['lon'], node['lat'])], 'attributes': tags, 'approaches': approaches}
    for relation in elements:
        tags = relation.get('tags', {})
        if tags.get('type') != 'restriction' or not tags.get('restriction', '').startswith('only_'):
            continue
        members = {m['role']: m for m in relation.get('members', [])}
        via = members.get('via', {})
        if via.get('type') != 'node':
            continue
        location = nodes.get(via['ref']) or next((point for _, _, point in way_nodes.get(via['ref'], [])), None)
        if location is None:
            continue
        approaches = []
        allowed = []
        for role, target in (('from', approaches), ('to', allowed)):
            way = ways.get(members.get(role, {}).get('ref'), {})
            refs = way.get('nodes', [])
            if via['ref'] in refs and len(refs) >= 2:
                index = 1 if refs[0] == via['ref'] else len(refs) - 2 if refs[-1] == via['ref'] else None
                if index is not None and way.get('geometry'):
                    point = way['geometry'][index]
                    target.append((point['lon'], point['lat']))
        if approaches and allowed:
            yield {'id': f"osm-relation-{relation['id']}", 'type': 'direction', 'source': 'OSM',
                   'points': [(location['lon'], location['lat'])], 'approaches': approaches,
                   'allowed': allowed, 'conditions': tags}
