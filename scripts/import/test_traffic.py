import csv
import io
import unittest
from collections import Counter

from import_traffic import import_traffic
from traffic_geometry import Projection, Network
from traffic_sources import jartic_csv, jartic_identity, osm_records


PROJECTION = Projection((141.38, 43.157))


def locations(*points):
    return [PROJECTION.lonlat(point) for point in points]


def road(identifier, *points, **data):
    return {'id': identifier, 'width': 6, 'points': locations(*points), **data}


def district(*roads):
    return {'boundary': locations((-120, -70), (120, -70), (120, 70), (-120, 70)), 'roads': roads}


def record(identifier, kind, *points, **data):
    return {'id': identifier, 'type': kind, 'source': 'JARTIC', 'points': locations(*points), **data}


class TrafficImportTest(unittest.TestCase):
    def test_both_directions_and_perpendicular_roads(self):
        roads = district(road('west', (-100, 0), (0, 0)), road('east', (0, 0), (100, 0)),
                         road('north', (0, 0), (0, 40)), road('south', (0, -40), (0, 0)))
        result = import_traffic(roads, [record('speed', 'speed', (-80, 1), (80, 1), speed=30)], [])
        self.assertEqual({r['roadId'] for r in result['regulations']}, {'west', 'east'})
        self.assertEqual(Counter(s['event'] for s in result['signs']), {'start': 2, 'end': 2, 'repeat': 2})
        self.assertEqual({s['plate'] for s in result['signs'] if s['event'] == 'start'}, {'505-B'})
        self.assertEqual({s['plate'] for s in result['signs'] if s['event'] == 'end'}, {'507-B'})
        self.assertEqual({s['rotation'] for s in result['signs']}, {90, 270})
        self.assertTrue(all(abs(PROJECTION.xy((s['lon'], s['lat']))[1]) > 3 for s in result['signs']))

    def test_zone_exclusion_and_artificial_edges(self):
        roads = district(road('center', (-80, 0), (80, 0), cutStart=True, cutEnd=True))
        area = record('zone', 'speed', (-100, -30), (100, -30), (100, 30), (-100, 30), (-100, -30),
                      zone=True, speed=30, perimeter='2',
                      exclusions=[locations((-10, -10), (10, -10), (10, 10), (-10, 10), (-10, -10))])
        result = import_traffic(roads, [area], [])
        self.assertEqual(len(result['regulations']), 4)
        self.assertEqual(Counter(s['plate'] for s in result['signs']), {'505-C': 2, '507-D': 2})
        self.assertTrue(all(abs(PROJECTION.xy(s['regulationPoint'])[0]) < 11 for s in result['signs']))

    def test_jartic_and_osm_reverse_direction(self):
        points = locations((-40, 0), (40, 0))
        roads = district(road('center', (-60, 0), (60, 0)))
        osm = list(osm_records({'elements': [{'type': 'way', 'id': 42,
                    'geometry': [dict(lon=lon, lat=lat) for lon, lat in points],
                    'tags': {'highway': 'residential', 'oneway': '-1', 'oneway:bicycle': 'no'}}]}))
        result = import_traffic(roads, [], osm)
        self.assertEqual(result['regulations'][0]['direction'], -1)
        self.assertEqual(result['regulations'][0]['conditions']['oneway:bicycle'], 'no')
        self.assertEqual({s['modelId'] for s in result['signs']}, {'oneway', 'noentry'})
        entry = next(s for s in result['signs'] if s['modelId'] == 'oneway')
        self.assertEqual((entry['arrow'], entry['oneWayVariant']), ('straight', '326-B'))
        official = [record('reverse', 'oneway', (-40, 0), (40, 0), direction=1, directionCode='2')]
        result = import_traffic(roads, official, osm)
        self.assertEqual([(r['direction'], r['source']) for r in result['regulations']], [(1, 'JARTIC')])
        official[0].update(direction=None, directionCode=None)
        result = import_traffic(roads, official, osm)
        self.assertEqual([(r['direction'], r['directionEvidence']) for r in result['regulations']], [(-1, 'OSM')])
        self.assertEqual(import_traffic(roads, official, [])['unresolved'][0]['reason'], 'missing-oneway-direction-code')

    def test_source_direction_codes_and_local_cut(self):
        header = [str(i) for i in range(170)]
        for index, field in {11: '共通規制種別コード', 23: '規制場所の経度緯度', 39: '指定・禁止方向の別コード', 137: '速度'}.items():
            header[index] = field
        out = io.StringIO()
        writer = csv.writer(out)
        writer.writerow(header)
        for identifier, code, coordinate in [('a', '1', '141.38 43.157;141.381 43.157'),
                                            ('b', '2', '141.38 43.158;141.381 43.158'),
                                            ('c', '1', '142.38 43.157;142.381 43.157')]:
            row = [''] * 170
            row[0], row[11], row[20], row[23], row[39] = 'k_2.1', '11', identifier, coordinate, code
            writer.writerow(row)
        out.seek(0)
        stats = Counter()
        records = list(jartic_csv(out, (141.37, 43.15, 141.39, 43.16), stats))
        self.assertEqual([r['direction'] for r in records], [-1, 1])
        self.assertEqual(stats, {'rowsRead': 3, 'boundingBoxRecords': 2})

    def test_specified_direction_uses_approach_relative_arrows(self):
        roads = district(road('south', (0, -50), (0, 0)), road('east', (0, 0), (50, 0)),
                         road('north', (0, 0), (0, 50)))
        turn = record('turn', 'direction', (0, 0), approaches=locations((0, -12)), allowed=locations((12, 0), (0, 12)))
        result = import_traffic(roads, [turn], [])
        self.assertEqual(len(result['signs']), 1)
        self.assertEqual(result['signs'][0]['roadId'], 'south')
        self.assertEqual(result['signs'][0]['arrow'], 'right,straight')

    def test_successive_values_and_equipment_collision(self):
        roads = district(road('west', (-100, 0), (0, 0)), road('east', (0, 0), (100, 0)))
        limits = [record('west-speed', 'speed', (-80, 0), (0, 0), speed=40),
                  record('east-speed', 'speed', (0, 0), (80, 0), speed=30)]
        lon, lat = locations((0, 3.35))[0]
        result = import_traffic(roads, limits, [], [{'lon': lon, 'lat': lat}])
        signs = [s for s in result['signs'] if abs(PROJECTION.xy(s['regulationPoint'])[0]) < 1]
        self.assertEqual({(s['event'], s['speed']) for s in signs}, {('start', 30), ('start', 40)})
        self.assertTrue(all(abs(PROJECTION.xy((s['lon'], s['lat']))[0]) > 1 for s in signs if s['rotation'] == 270))

    def test_provisional_keys_remain_stable_across_snapshots(self):
        row = [''] * 170
        row[1] = '1'
        row[20] = '01202610001269000000000000027223'
        identity = jartic_identity(row, 14)
        row[20] = '01202611002812300000000000027223'
        self.assertEqual(jartic_identity(row, 100), identity)
        self.assertEqual(identity, '00000000000027223')

    def test_area_edge_can_include_perimeter(self):
        roads = district(road('edge', (-10, 0), (10, 0)))
        area = record('zone', 'speed', (-20, 0), (20, 0), (20, 10), (-20, 10), (-20, 0), zone=True, speed=30)
        self.assertEqual(import_traffic(roads, [area], [])['regulations'], [])
        area.update(perimeter='1', conditions={'規制内容': '全周道路を含む'})
        self.assertEqual(len(import_traffic(roads, [area], [])['regulations']), 2)

    def test_line_match_checks_source_heading(self):
        roads = district(road('parallel', (-10, 2), (10, 2)), road('cross', (0, -10), (0, 10)))
        result = Network(roads['roads'], PROJECTION).match_line([(-5, 0), (5, 0)])
        self.assertEqual([r[0] for r in result], ['parallel'])


if __name__ == '__main__':
    unittest.main()
