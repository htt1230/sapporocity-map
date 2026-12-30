"""Group candidate facades by camera. No network or promotion to observations."""
import math
from shapely import STRtree
from shapely.geometry import Polygon, LineString
from housing_shots import ROOT, local, bearing, fraction, read_json, save


def offset(a, b):
    return (a - b + 180) % 360 - 180


def visible(camera, entries, blockers):
    origin = local(camera['lon'], camera['lat'])
    hits = []
    for no, row in entries.items():
        for wall, data in row['walls'].items():
            a, b = data['edge']
            mid = fraction(a, b, .5)
            d = math.dist(origin, mid)
            if not 3 <= d <= 32 or math.dist(a, b) < .8:
                continue
            angle = bearing(origin, mid)
            facing = bearing((0, 0), (a[1]-b[1], b[0]-a[0]))
            if abs(offset(facing, angle)) > 60:
                continue
            delta = offset(angle, camera['heading'])
            samples = [fraction(a, b, t) for t in (.05, .5, .95)]
            if any(abs(offset(bearing(origin, q), camera['heading'])) > camera['horizontalFov']/2
                   for q in samples):
                continue
            if any(len(blockers.query(LineString([origin, fraction(q, origin, .015)]),
                                      predicate='intersects')) for q in samples):
                continue
            hits.append(dict(no=no, wall=wall, horizontalOffset=round(delta, 1), distance=round(d, 1)))
    return sorted(hits, key=lambda x: x['horizontalOffset'])


def build(area):
    base = ROOT/'data/areas'/area
    resume = read_json(base/'housing-resume.json')
    shots = read_json(base/'housing-shots.json')
    progress = read_json(base/'housing-progress.json')['entries']
    survey = read_json(base/'housing-survey.json')
    release = resume['release']
    assert release == shots['release'] == read_json(base/'current.json')['release']
    entries = {}
    houses = {}
    cameras = []
    for index, route in enumerate(shots['routes'], 1):
        road = f'{index:02d}'
        for house in route['group']:
            no, bid = house['no'], house['id']
            rec = resume['buildings'][no]
            assert rec['id'] == bid and no not in houses
            assert any(r['no'] == no for r in resume['streetQueue'][route['street']])
            entries[no] = progress[bid]
            primary = survey['buildings'].get(bid, {}).get('primaryView')
            houses[no] = dict(id=bid, route=road, street=route['street'], missing=rec['missing'],
                              primary=primary, candidates=[])
            for wall, point in house['walls'].items():
                if 'lat' in point:
                    cameras.append(dict(origin=no, route=road, wall=wall,
                                        lat=point['lat'], lon=point['lon'],
                                        heading=point['heading'], horizontalFov=100))
    assert set(houses) == {n for n, b in resume['buildings'].items() if b['missing'] and not b['verified']}
    parts = read_json(base/'releases'/release/'fgd.json')['buildings']
    blockers = STRtree([Polygon(p[0], p[1:]) for p in parts] +
                       [Polygon(rec['outline']) for rec in entries.values()])
    views = {}
    # Historical model cameras are separate from sidewalk locations.
    for name, ref in survey['views'].items():
        if not ref.get('coordinates'):
            continue
        lat, lon = ref['coordinates']
        # Match the actual perspective projection in facade-live.mjs at zoom 1.
        fov = 2 * math.degrees(math.atan(math.tan(math.radians(ref['modelFov']/2)) * 1180/576))
        cam = dict(lat=lat, lon=lon, heading=ref['heading'], horizontalFov=round(fov, 2))
        views[name] = dict(camera=cam, candidates=visible(cam, entries, blockers))
    groups = {}
    for cam in cameras:
        hits = visible(cam, entries, blockers)
        if not any(h['no'] == cam['origin'] and h['wall'] == cam['wall'] for h in hits):
            continue
        key = cam['origin'] + '-' + cam['wall']
        groups[key] = dict(camera=cam, candidates=hits)
        for n in {h['no'] for h in hits}:
            houses[n]['candidates'].append(key)
    # Prioritize multi-house frames within each route. Keep other wall choices for follow-up.
    pending = set(houses)
    schedule = []
    for no in sorted(houses, key=lambda n: (n != '001', houses[n]['route'], n)):
        if no not in pending or not houses[no]['candidates']:
            continue
        def targets(k):
            return {h['no'] for h in groups[k]['candidates']} & pending
        def score(k):
            group = groups[k]
            own = [h for h in group['candidates'] if h['no'] == no]
            return (len(targets(k)), -min(abs(h['horizontalOffset']) for h in own))
        key = max(houses[no]['candidates'], key=score)
        selected = targets(key)
        schedule.append(dict(route=houses[no]['route'], camera=key, houses=sorted(selected)))
        pending -= selected
    assert sum(len(s['houses']) for s in schedule) + len(pending) == len(houses)
    counts = dict(routes=len(shots['routes']), houses=len(houses), cameras=len(groups),
                  initialShots=len(schedule), shared=sum(len(s['houses']) > 1 for s in schedule),
                  housesWithCandidate=len(houses)-len(pending), needsLocation=len(pending))
    return dict(release=release, status='candidates-only', counts=counts, modelViews=views,
                schedule=schedule, needsLocation=sorted(pending), houses=houses, cameras=groups)


if __name__ == '__main__':
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('area')
    args = parser.parse_args()
    result = build(args.area)
    save(ROOT/'data/areas'/args.area/'housing-visual-queue.json', result)
    print(result['counts'])
