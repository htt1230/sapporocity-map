"""Generate, validate and activate a district using the existing scripts."""

import argparse
from collections import Counter
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile


ROOT = Path(__file__).resolve().parents[1]
AREA = "takuhoku-7-2"
CODE = "01102160702"
NAMES = (AREA, CODE, "拓北7条2丁目", "札幌市北区拓北7条2丁目")
STAGES = ("fetch", "roads", "traffic", "generate", "validate", "publish")
PREREQUISITES = {
    "fetch": (), "roads": (), "traffic": ("roads",),
    "generate": ("fetch", "roads", "traffic"),
    "validate": ("fetch", "roads", "traffic", "generate"),
    "publish": STAGES[:-1],
}
PRODUCTS = ("roads.json", "traffic.json", "fgd.json", "comparison.geojson", "validation.json", "source-provenance.json")
GEOMETRY = (
    "alignment.js", "arterial.js", "north-extension.js", "model.js", "median.js",
    "surface.js", "curb-detail.js", "drain.js", "manhole.js",
    "src/area.js", "src/district-release.js", "src/geo.js", "src/network.js", "src/walk-edits.js",
    "src/legacy-signals.js", "three.module.min.js", "three.core.min.js",
    "junction.json", "north-extension.json", "survey/vector.json",
    "data/areas/takuhoku-7-2/connections.js",
)
CRITICAL = {
    "invalid-walk", "walk-missing", "pole-on-road", "paint-over-walk",
    "paint-outside-road", "meadow-over-walk", "road-self-overlap", "road-axis-invalid",
    "road-width-invalid", "center-exclusion-invalid", "district-pavement-outside", "paint-overlap",
}


def read(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def write(path, obj):
    path.write_text(json.dumps(obj, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def digest(obj):
    return hashlib.sha256(json.dumps(obj, sort_keys=True).encode()).hexdigest()


def file_hash(path):
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def boundary_ring(path, original):
    if path is None:
        return original
    obj = read(path)
    if obj.get("type") == "FeatureCollection":
        candidates = [f for f in obj["features"] if (f.get("properties") or {}).get("role") == "boundary"]
        if not candidates and len(obj["features"]) == 1:
            candidates = obj["features"]
        if len(candidates) != 1:
            raise ValueError("FeatureCollection must identify one boundary")
        obj = candidates[0]
    if obj.get("type") == "Feature":
        obj = obj["geometry"]
    if obj.get("type") == "Polygon" and len(obj["coordinates"]) == 1:
        ring = obj["coordinates"][0]
    elif "boundary" in obj:
        ring = obj["boundary"]
    else:
        raise ValueError("Expected a single-ring WGS84 Polygon")
    from shapely.geometry import Polygon
    import math

    if len(ring) < 3 or any(len(p) != 2 or not all(isinstance(v, (int, float)) and math.isfinite(v) for v in p)
                            or abs(p[0]) > 180 or abs(p[1]) > 90 for p in ring):
        raise ValueError("Boundary coordinates must be finite [longitude, latitude] pairs")
    polygon = Polygon(ring)
    if not polygon.is_valid or not Polygon(original).buffer(1e-8).covers(polygon):
        raise ValueError("Boundary must be valid and inside the registered Takuhoku district")
    return original if polygon.equals(Polygon(original)) else ring


def anchor_issue(issue):
    return [issue["code"], issue.get("id"), issue.get("roadId"), issue.get("x"), issue.get("z")]


class Pipeline:
    def __init__(self, args):
        self.args = args
        self.base = ROOT / "data" / "areas" / AREA
        self.cache = args.cache.resolve()
        self.sources = ROOT / "scraping"
        self.roads = read(self.base / "roads.json")
        self.boundary = boundary_ring(args.boundary, self.roads["boundary"])
        self.patch = args.patch or self.base / "walk-edits.geojson"
        self.fixtures = args.fixtures or self.base / "equipment.json"
        self.artifacts = {}
        self.completed = []
        self.fingerprints = {}
        self.rebuild_roads = self.boundary != self.roads["boundary"] or args.rebuild_roads
        self.refresh_geojson = args.refresh_sources and args.stage in (None, "fetch")
        self.refresh_traffic = args.refresh_sources and args.stage in (None, "traffic")
        self.rebuild_traffic = (self.rebuild_roads or args.jartic or args.osm or self.fixtures.is_file()
                                or self.refresh_traffic or any(p.is_file() for p in (self.cache / "traffic").rglob("*")))
        self.logs = self.cache / "logs"
        self.failure_report = None

    def hashes(self, paths):
        for p in paths:
            if p not in self.fingerprints:
                if p == ROOT / "junction.json":
                    geometry = read(p)
                    geometry.get("drains",{}).pop("finish",None)
                    self.fingerprints[p] = digest(geometry)
                else:
                    self.fingerprints[p] = file_hash(p) if p.is_file() else None
        return [self.fingerprints[p] for p in paths]

    def recipe(self, name):
        deps = {
            "fetch": ["scraping/fetch_geojson.py"],
            "roads": ["scripts/generate/district.py", f"scripts/generate/{CODE}.json"],
            "traffic": ["scripts/import/import_traffic.py", "scripts/import/traffic_sources.py",
                        "scripts/import/traffic_geometry.py"],
            "generate": ["scripts/generate/fgd.py", "scripts/generate/walk_faces.py",
                         "scripts/generate/verify_fgd.py", "scripts/validate/fgd.mjs", *GEOMETRY],
            "validate": ["scripts/validate/district.mjs", "scripts/validate/check_connections.py",
                         "scripts/validate/report.cjs", *GEOMETRY],
        }
        files = [ROOT / name for name in deps[name]]
        state = {"stage": name, "version": 2, "area": AREA}
        if name == "fetch":
            files += [self.sources / "fgd_boundaries.geojson", self.sources / "kita_ward_merged.geojson"]
            state["boundary"] = self.boundary
        elif name == "roads":
            files += [self.base / "roads.json"]
            if self.rebuild_roads:
                cfg = read(ROOT / f"scripts/generate/{CODE}.json")
                files += [ROOT / "survey" / cfg["file"], ROOT / cfg["northProfile"]]
                files += sorted((self.cache / "pbf").glob("*.pbf"))
            state.update(boundary=self.boundary, regenerate=self.rebuild_roads)
        elif name == "traffic":
            files += [self.artifacts["roads"] / "roads.json", self.base / "traffic.json", self.fixtures]
            files += [p for p in (self.args.jartic, self.args.osm) if p]
            if self.rebuild_traffic:
                files += sorted(p for p in (self.cache / "traffic").rglob("*") if p.is_file())
            state["regenerate"] = bool(self.rebuild_traffic)
        elif name == "generate":
            files += [self.artifacts["roads"] / "roads.json", self.artifacts["traffic"] / "traffic.json",
                      self.artifacts["fetch"] / "kita_ward_merged.geojson",
                      self.artifacts["fetch"] / "kita_ward_merged.sources.json",
                      self.sources / "fgd_boundaries.geojson", self.patch]
            files += sorted((ROOT / "src/generators").glob("*.js"))
            files += sorted((ROOT / "survey/sapporo/kita-ku").glob("*/*-sections.json"))
        elif name == "validate":
            files += [self.artifacts["generate"] / p for p in PRODUCTS]
            files += [self.base / "roads.json", self.base / "validation.json"]
            files += sorted((ROOT / "src/generators").glob("*.js"))
            state["blockingTypes"] = sorted(CRITICAL)
        state["inputs"] = dict(zip((str(p) for p in files), self.hashes(files)))
        return state

    def run_command(self, label, command, **env):
        self.logs.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile(prefix=label+"-", suffix=".log", dir=self.logs, delete=False) as log:
            result = subprocess.run(command, cwd=ROOT, stdout=log, stderr=subprocess.STDOUT,
                                    env={**os.environ, **env})
        if result.returncode:
            raise RuntimeError(f"{label} exited {result.returncode}; log: {log.name}")

    def python(self, label, script, *args, **env):
        self.run_command(label, [sys.executable, script, *map(str,args)], **env)

    def fetch(self, out):
        raw = self.sources / "fgd_boundaries.geojson"
        snapshot = self.sources / "kita_ward_merged.geojson"
        if not raw.is_file() or not snapshot.is_file():
            raise FileNotFoundError("Established FGD and merged GeoJSON snapshots are required")
        target = out / snapshot.name
        if self.refresh_geojson:
            # Degree padding covers at least 22 m in both axes at this latitude.
            x, y = zip(*self.boundary)
            bbox = [min(x)-.00035, min(y)-.00025, max(x)+.00035, max(y)+.00025]
            try:
                self.python("fetch", "scraping/fetch_geojson.py", "--bbox", *bbox, "--layers", "rdcl", "rdED",
                            "--cache", self.cache / "geojson-tiles", "--output", target, "--refresh")
                manifest = read(target.with_suffix(".sources.json"))
                if any(not tile["available"] for tile in manifest["tiles"] if tile["layer"] == "rdcl"):
                    raise ValueError("incomplete rdcl tile coverage")
            except (RuntimeError, ValueError):
                if target.exists():
                    target.unlink()
                self.completed.append({"stage": "fetch", "status": "saved-snapshot-fallback"})
        if not target.is_file():
            shutil.copyfile(snapshot, target)
            write(target.with_suffix(".sources.json"), {
                "type": "saved-gsi-geojson", "source": str(snapshot.relative_to(ROOT)),
                "fgdSource": str(raw.relative_to(ROOT)), "sha256": self.hashes([snapshot])[0],
                "fgdSha256": self.hashes([raw])[0], "retrievalTime": None,
                "snapshotModifiedTime": snapshot.stat().st_mtime,
                "coverage": "FGD boundaries are authoritative; rdcl is used for comparison",
            })

    def roads_stage(self, out):
        target = out / "roads.json"
        if not self.rebuild_roads:
            shutil.copyfile(self.base / "roads.json", target)
            return
        boundary = out / "boundary-input.json"
        write(boundary, {"boundary": self.boundary})
        offline = [] if self.args.online else ["--offline"]
        self.python("roads", "scripts/generate/district.py", "--code", CODE, "--cache", self.cache / "pbf",
                    "--boundary", boundary, "--output", target, *offline)
        current = read(target)
        # Transfer additional district and lane metadata only to matching IDs.
        for key,value in self.roads.items():
            current.setdefault(key,value)
        previous = {r["id"]:r for r in self.roads["roads"]}
        for road in current["roads"]:
            for key,value in previous.get(road["id"],{}).items():
                if key not in ("connector","junction","centerLine","phase","driveways"):
                    road.setdefault(key,value)
        current["sources"].pop("generated", None)
        write(target,current)

    def traffic(self, out):
        roads = self.artifacts["roads"] / "roads.json"
        target = out / "traffic.json"
        if not self.rebuild_traffic:
            shutil.copyfile(self.base / "traffic.json", target)
            return
        flags = ([] if self.args.online else ["--offline"]) + (["--refresh"] if self.refresh_traffic else [])
        for name,p in [("--jartic",self.args.jartic),("--osm",self.args.osm),("--fixtures",self.fixtures)]:
            if p and p.is_file():
                flags += [name, p]
        self.python("traffic", "scripts/import/import_traffic.py", "--roads", roads,
                    "--output", target, "--cache", self.cache / "traffic", *flags)
        if not any(source["status"] == "データ取得済み" for source in read(target)["sources"].values()):
            raise RuntimeError("No traffic sources acquired; provide existing JARTIC/OSM files or cache")

    def generate(self, out):
        for stage in ("roads","traffic"):
            name = stage + ".json"
            shutil.copyfile(self.artifacts[stage] / name, out / name)
        inputs = out.parent / "geojson"
        inputs.mkdir()
        (inputs / "fgd_boundaries.geojson").symlink_to(self.sources / "fgd_boundaries.geojson")
        (inputs / "kita_ward_merged.geojson").symlink_to(self.artifacts["fetch"] / "kita_ward_merged.geojson")
        patch = ["--patch", self.patch] if self.patch.is_file() else []
        self.python("generate", "scripts/generate/fgd.py", "--area", out, "--source", inputs, *patch)
        provenance = read(self.artifacts["fetch"] / "kita_ward_merged.sources.json")
        write(out / "source-provenance.json", {
            "geojson": provenance, "fgdSha256": self.hashes([self.sources / "fgd_boundaries.geojson"])[0],
            "patchSha256": self.hashes([self.patch])[0], "sources": read(out / "roads.json")["sources"],
        })
        if not all((out / product).is_file() for product in PRODUCTS):
            raise RuntimeError("Generation did not produce every required district artifact")

    def validate(self, out):
        staged = self.artifacts["generate"]
        reports = out / "reports"
        reports.mkdir()
        env = {"VALIDATION_AREA_DIR": str(staged), "VALIDATION_REPORT_DIR": str(reports)}
        for label, command in [
            ("district", ["node", "scripts/validate/district.mjs"]),
            ("connections", [sys.executable, "scripts/validate/check_connections.py"]),
        ]:
            try:
                self.run_command(label, command, **env)
            except RuntimeError:
                report = reports / (AREA + (".district.json" if label == "district" else ".check_connections.json"))
                if report.is_file():
                    self.failure_report = report
                    checks = read(report)
                    raise RuntimeError(f"{label}: {checks['errors']} error(s); details: {report}") from None
                raise
        # A new dataset must keep the IDs used by existing browser edits.
        version = read(staged / "roads.json")
        lost = set(r["id"] for r in self.roads["roads"]) - set(r["id"] for r in version["roads"])
        findings = read(staged / "validation.json")
        approved = read(self.base / "validation.json")
        approved = {tuple(anchor_issue(issue)): issue.get("area",0) for issue in approved
                    if issue["code"] == "walk-missing"}
        issues = []
        for finding in findings:
            kind = finding["code"]
            known = tuple(anchor_issue(finding)) in approved and finding.get("area",0) <= approved[tuple(anchor_issue(finding))]
            issues.append({"severity": "error" if kind in CRITICAL and not known else "warning",
                           "type": kind, "details": finding})
        for road_id in sorted(lost):
            issues.append({"severity": "error", "type": "road-id-removed", "details": {"roadId": road_id}})
        by_type = {level: Counter() for level in ("error","warning")}
        indices = Counter()
        for issue in issues:
            level = issue["severity"]
            indices[level] += 1
            issue["id"] = f"{level}-{indices[level]:03}"
            by_type[level][issue["type"]] += 1
        fgd = read(staged / "fgd.json")
        generated = {"roads":len(version["roads"]), "sidewalks":len(fgd.get("sidewalks",[])),
                     "buildings":len(fgd["buildings"])}
        # The existing district validator produces the reproducible facility count.
        generated["facilities"] = read(reports / (AREA+".district.json"))["generated"]["facilities"]
        summary = {"area": AREA, "generated": generated, "checksPassed": 3,
                   "errors": indices["error"], "warnings": indices["warning"], "byType": by_type}
        report = out / "report.json"
        write(report, {**summary, "issues": issues})
        if summary["errors"]:
            self.failure_report = report
            raise RuntimeError(f"{summary['errors']} blocking issue(s); details: {report}")

    def execute_stage(self, name, run):
        refresh = {"fetch": self.refresh_geojson, "traffic": self.refresh_traffic}.get(name, False)
        recipe = self.recipe(name)
        # Refresh an explicitly rebuilt source at its normal cache key.
        stages = self.cache / "stages" / name
        cached = stages / digest(recipe)
        receipt = cached / "receipt.json"
        if receipt.is_file() and not (run and (refresh or self.args.force)):
            record = read(receipt)
            out = cached / AREA
            if all((out/item).is_file() and self.hashes([out/item])[0]==saved
                   for item,saved in record["outputs"].items()):
                self.completed.append({"stage":name,"status":"reused"})
                return out
        if not run:
            raise RuntimeError(f"{name} is not cached for these inputs; run that stage or run the full pipeline")
        stages.mkdir(parents=True, exist_ok=True)
        work = Path(tempfile.mkdtemp(prefix="work-", dir=stages))
        out = work / AREA
        out.mkdir()
        print(f"{AREA} {name}: running", file=sys.stderr, flush=True)
        operation = self.roads_stage if name == "roads" else getattr(self,name)
        operation(out)
        # Upstream fetchers may have acquired missing raw snapshots.
        self.fingerprints.clear()
        updated = self.recipe(name)
        mutable = self.cache / ("pbf" if name == "roads" else "traffic")
        for path,before in recipe["inputs"].items():
            if name in ("roads","traffic") and Path(path).is_relative_to(mutable):
                continue
            if updated["inputs"].get(path) != before:
                raise RuntimeError(f"Input changed while running {name}; run the stage again")
        cached = stages / digest(updated)
        preview = cached / "receipt.json"
        names = sorted(str(p.relative_to(out)) for p in out.rglob("*") if p.is_file())
        # Store relative output hashes so the receipt survives an atomic move.
        hashes = {item:file_hash(out / item) for item in names}
        write(work / "receipt.json", {"files": names, "outputs": hashes})
        ready = cached / AREA
        if preview.is_file() and read(preview).get("outputs") == hashes and all(
                (ready/item).is_file() and file_hash(ready/item)==h for item,h in hashes.items()):
            shutil.rmtree(work)
        else:
            if cached.exists():
                shutil.rmtree(cached)
            work.rename(cached)
        self.completed.append({"stage":name,"status":"completed"})
        return ready

    def publish(self):
        generated = self.artifacts["generate"]
        # Always re-check the browser output on the actual staged bytes.
        # A cached pre-polygon validation report cannot activate a release.
        subprocess.run([sys.executable, "scripts/validate/surface_gate.py",str(generated.resolve())],
                       cwd=ROOT,check=True)
        signature = digest({p:file_hash(generated / p) for p in PRODUCTS})
        releases = self.base / "releases"
        releases.mkdir(exist_ok=True)
        target = releases / signature
        if not target.exists():
            with tempfile.TemporaryDirectory(prefix=".publish-", dir=releases) as temporary:
                staging = Path(temporary) / "release"
                staging.mkdir()
                for product in PRODUCTS:
                    shutil.copyfile(generated / product, staging / product)
                shutil.copyfile(self.artifacts["validate"] / "report.json", staging / "report.json")
                staging.rename(target)
        if any(not (target/product).is_file() or file_hash(target/product)!=file_hash(generated/product)
               for product in PRODUCTS):
            raise RuntimeError("Published bundle is incomplete or was edited; active version retained")
        manifest = self.base / "current.json"
        if not manifest.exists() or read(manifest).get("release") != signature:
            with tempfile.NamedTemporaryFile(dir=self.base, delete=False) as file:
                previous = Path(file.name)
            write(previous, {"release":signature})
            previous.replace(manifest)
        register_area(self.base)
        self.completed.append({"stage":"publish","status":"active","release":signature})
        return str(manifest)


def register_area(base):
    """Register only published districts. Keep road and equipment data in the release."""
    release = read(base / "current.json")["release"]
    roads = read(base / "releases" / release / "roads.json")
    catalog = base.parent / "index.json"
    records = read(catalog) if catalog.exists() else []
    key = roads["code"]
    coords = roads["boundary"]
    x, y = zip(*coords)
    entry = {"id":key,"name":roads.get("name") or base.name,"directory":base.name,
             "fgd":(base / "releases" / release / "fgd.json").exists(),
             "bounds":[min(x),min(y),max(x),max(y)]}
    for existing in records:
        if existing["id"] == key and existing["directory"] != base.name:
            raise ValueError("Duplicate district ID " + key)
    records = [r for r in records if r["id"] != key] + [entry]
    with tempfile.NamedTemporaryFile(dir=base.parent, delete=False) as file:
        temporary = Path(file.name)
    write(temporary, sorted(records, key=lambda r:r["id"]))
    temporary.replace(catalog)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--area", choices=NAMES)
    parser.add_argument("--boundary", type=lambda s: Path(s).resolve())
    parser.add_argument("--stage", choices=STAGES)
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--no-publish", action="store_true")
    parser.add_argument("--cache", type=Path, default=Path(tempfile.gettempdir()) /
                        ("sapporocity-map-pipeline-" + digest(str(ROOT))[:12]))
    parser.add_argument("--force", action="store_true", help="ignore stage receipts and rerun")
    parser.add_argument("--resume", action="store_true", help="reuse validated stage receipts (default)")
    parser.add_argument("--online", action="store_true", help="permit downloads when source caches are missing")
    parser.add_argument("--refresh-sources", action="store_true", help="explicitly refresh GeoJSON and traffic sources")
    parser.add_argument("--rebuild-roads", action="store_true", help="rebuild from PBF rather than reuse roads.json")
    for option in ("patch","fixtures","jartic","osm"):
        parser.add_argument("--"+option, type=lambda s: Path(s).resolve())
    parser.add_argument("--inspect-error", metavar="ID")
    args = parser.parse_args(argv)
    if not (args.area or args.boundary or args.inspect_error):
        parser.error("specify --area or --boundary")
    if args.refresh_sources and not args.online:
        parser.error("--refresh-sources requires --online")
    if args.force and args.resume:
        parser.error("--force and --resume are alternatives")
    if args.no_publish and args.stage == "publish":
        parser.error("--stage publish cannot be combined with --no-publish")
    if args.refresh_sources and args.stage not in (None,"fetch","traffic"):
        parser.error("--refresh-sources applies to fetch or traffic")
    for option in ("boundary","patch","fixtures","jartic","osm"):
        path = getattr(args,option)
        if path and not path.is_file():
            parser.error(f"--{option} file does not exist: {path}")
    if args.dry_run:
        try:
            pipeline = Pipeline(args)
        except (OSError, ValueError) as error:
            parser.exit(1, f"Dry run: {error}\n")
        planned = [args.stage] if args.stage else STAGES[:-1] if args.no_publish else STAGES
        print(json.dumps({"area":AREA,"dryRun":True,"stages":planned,"cache":str(pipeline.cache),
                          "network":args.online,"rebuildRoads":pipeline.rebuild_roads}, ensure_ascii=False))
        return 0
    args.cache = args.cache.resolve()
    if args.inspect_error:
        index = args.cache / "latest-report.json"
        try:
            if index.is_file():
                report = Path(read(index)["report"])
            else:
                base = ROOT / "data" / "areas" / AREA
                release = read(base / "current.json")["release"]
                if len(release) != 64 or any(c not in "0123456789abcdef" for c in release):
                    raise ValueError("invalid release ID")
                report = base / "releases" / release / "report.json"
            matches = [issue for issue in read(report)["issues"] if issue["id"] == args.inspect_error
                       or issue["details"].get("roadId") == args.inspect_error]
            if not matches:
                raise ValueError("issue or road ID not found")
            if len(matches) > 1:
                print(json.dumps({"area":AREA,"issueIds":[i["id"] for i in matches]},ensure_ascii=False))
            else:
                print(json.dumps(matches[0],ensure_ascii=False,indent=2))
            return 0
        except (OSError, ValueError, KeyError) as error:
            parser.exit(1, f"Cannot inspect: {error}\n")
    pipeline = None
    try:
        pipeline = Pipeline(args)
        planned = STAGES[:-1] if args.stage is None else (*PREREQUISITES[args.stage],args.stage)
        for name in planned:
            if name != "publish":
                pipeline.artifacts[name]=pipeline.execute_stage(name,args.stage in (None,name))
        if "validate" in pipeline.artifacts:
            report = pipeline.artifacts["validate"] / "report.json"
            args.cache.mkdir(parents=True, exist_ok=True)
            write(args.cache / "latest-report.json", {"report":str(report)})
            summary = {k:v for k,v in read(report).items() if k!="issues"}
            summary["report"] = str(report)
        else:
            summary = {"area":AREA}
        if args.stage == "publish" or (args.stage is None and not args.no_publish):
            summary["active"] = pipeline.publish()
        summary["stages"] = pipeline.completed
        print(json.dumps(summary,ensure_ascii=False))
        return 0
    except (OSError, ValueError, RuntimeError) as error:
        summary = {"area":AREA, "errors":1, "warnings":0, "message":str(error),
                   "stages":pipeline.completed if pipeline else []}
        try:
            args.cache.mkdir(parents=True,exist_ok=True)
            report = pipeline.failure_report if pipeline else None
            if report:
                details = read(report)
                summary.update({k:v for k,v in details.items() if k not in ("issues","metrics","report")})
            else:
                with tempfile.NamedTemporaryFile(prefix="failure-",suffix=".json",dir=args.cache,delete=False) as file:
                    report=Path(file.name)
                issue={"id":"error-001","severity":"error","type":"execution",
                       "details":{"message":str(error)}}
                summary["byType"]={"error":{"execution":1},"warning":{}}
                write(report,{**summary,"issues":[issue]})
            write(args.cache / "latest-report.json", {"report":str(report)})
            summary["report"]=str(report)
        except OSError:
            pass
        print(json.dumps(summary,ensure_ascii=False))
        return 1


if __name__ == "__main__":
    sys.exit(main())

