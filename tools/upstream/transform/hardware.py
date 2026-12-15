"""Derive Flex hardware definitions and the small simulator geometry index.

Run with a verified Opentrons source tree (no imports of upstream code).
The input is pinned by the caller. The paths on records refer to its source
lock, not to any developer machine. Only the two geometry projections are
needed by the Web runtime.
"""
from __future__ import annotations

import argparse
import ast
import json
import math
import re
from pathlib import Path

ROBOT = "shared-data/robot/definitions/1/ot3.json"
DECK = "shared-data/deck/definitions/5/ot3_standard.json"
TYPES = "shared-data/python/opentrons_shared_data/pipette/types.py"
PIPETTE = Path("shared-data/pipette/definitions/2")
VERSION = 2

# Aliases are part of flex-static/1. Never derive them from localized labels.
STANDARD = ("singleLeftSlot", "singleCenterSlot", "singleRightSlot")
REAR = "thermocyclerModuleV2Rear"
MODELS = {
    "temperature": "temperatureModuleV2",
    "magnetic": "magneticBlockV1",
    "shaker": "heaterShakerModuleV1",
    "reader": "absorbanceReaderV1",
    "stacker": "flexStackerModuleV1",
    "cycler": "thermocyclerModuleV2",
    "vacuum": "vacuumModuleV1",
}
FIXTURES = {
    "staging": "stagingAreaRightSlot",
    "trash": "trashBinAdapter",
    "chute": "wasteChuteRightAdapterNoCover",
    "chuteCovered": "wasteChuteRightAdapterCovered",
    "chuteStaging": "stagingAreaSlotWithWasteChuteRightAdapterNoCover",
    "chuteStagingCovered": "stagingAreaSlotWithWasteChuteRightAdapterCovered",
    "stackerChute": "flexStackerModuleV1WithWasteChuteRightAdapterNoCover",
    "stackerChuteCovered": "flexStackerModuleV1WithWasteChuteRightAdapterCovered",
    "stackerMagnetic": "flexStackerModuleV1WithMagneticBlockV1",
    "stagingMagnetic": "stagingAreaSlotWithMagneticBlockV1",
    **MODELS, "cycler": "thermocyclerModuleV2Front",
}
VACUUM_ALIASES = ("vacuumShort", "vacuumTall", "vacuumSpacerShort", "vacuumSpacerTall")
TOOL_MODELS = {
    "single50": "flex_1channel_50", "single1000": "flex_1channel_1000",
    "eight50": "flex_8channel_50", "eight1000": "flex_8channel_1000",
    "head200": "flex_96channel_200", "head1000": "flex_96channel_1000",
}
GRIP = "gripperV1.3"  # matches the probe animation and its 60..92 mm opening
PIPETTE_REVISION = "3_0"  # reviewed simulator assets, not the newest revision
FAMILIES = {"single_channel": 1, "eight_channel": 8, "eight_channel_em": 8, "ninety_six_channel": 96}


def check(condition, message):
    if not condition:
        raise ValueError(message)


def load(path):
    return json.loads(path.read_bytes())


def emit(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(data, ensure_ascii=False, allow_nan=False, sort_keys=True, indent=2)
    path.write_bytes((text + "\n").encode("utf8"))


def slug(name):
    return re.sub(r"(?<!^)([A-Z])", r"-\1", name).lower()


def xyz(obj):
    return [obj[k] for k in "xyz"]


def add(a, b):
    return [round(x + y, 8) for x, y in zip(a, b, strict=True)]


def slot(name):
    check(re.fullmatch("cutout[A-D][123]", name), f"Unknown cutout {name}")
    return name[6:]


def unique(target, key, value):
    check(key not in target, f"Duplicate entry {key}")
    target[key] = value


def record(id, kind, model, revision, label, sources, status="active", **fields):
    return dict(id=id, kind=kind, model=model, hardwareRevision=revision,
                displayName=label, sources=sources, status=status, **fields)


def project_fixtures(areas, by_id):
    """Project the 17 legacy aliases. Trash depends on the actual left/right slot."""
    result = {}
    for part, name in FIXTURES.items():
        fixture = by_id[name]
        seats = [[areas[a]["positionMm"] for a in keys] for keys in fixture["areasBySlot"].values()]
        if part != "trash":
            check(all(v == seats[0] for v in seats), f"{name} requires a per-slot projection")
        result[part] = {"id": name, "slots": fixture["slots"], "areas": [] if part == "trash" else seats[0]}
    return result


def deck_projection(deck):
    locations = deck["locations"]
    cutouts, areas, by_id = {}, {}, {}
    for cutout in locations["cutouts"]:
        unique(cutouts, slot(cutout["id"]), cutout["position"])
    for a in locations["addressableAreas"]:
        unique(areas, a["id"], {
            "type": a["areaType"], "orientation": a.get("orientation"),
            "positionMm": a["offsetFromCutoutFixture"],
            "sizeMm": [a["boundingBox"][k + "Dimension"] for k in "xyz"],
            **{k: a[k] for k in ("ableToDropLabware", "ableToDropTips", "matingSurfaceUnitVector",
                                   "compatibleModuleTypes", "features") if k in a},
        })
    for f in deck["cutoutFixtures"]:
        name = f["id"]
        unique(by_id, name, {
            "displayName": f["displayName"], "heightMm": f["height"],
            "slots": list(map(slot, f["mayMountTo"])),
            "expectsSerialNumber": f["expectOpentronsModuleSerialNumber"],
            "areasBySlot": {slot(k): v for k, v in f["providesAddressableAreas"].items()},
            "groupsBySlot": {
                slot(k): [{slot(c): fixture for c, fixture in pair.items()} for pair in pairs]
                for k, pairs in f["fixtureGroup"].items()
            },
        })
    check(set(by_id) == {*STANDARD, REAR, *FIXTURES.values()}, "Review new or removed Flex fixtures")
    return {
        "contractVersion": VERSION, "deckId": deck["otId"], "cutouts": cutouts,
        "areas": areas, "byId": by_id, "fixtures": project_fixtures(areas, by_id),
        "defaultBySlot": {s: n for n in STANDARD for s in by_id[n]["slots"]},
    }


def modules(root):
    for path in sorted((root / "shared-data/module/definitions/3").glob("*.json")):
        obj = load(path)
        model = obj["model"]
        check(path.stem == model, f"Module ID mismatch in {path}")
        excluded = "ot3_standard" in obj["incompatibleWithDecks"]
        check(excluded == (model not in MODELS.values()), f"Review Flex compatibility of {model}")
        # Keep the raw module registration separate from the cutout seat.
        # On Flex the latter already contains the slot transform.
        fields = {"moduleType": obj["moduleType"], "incompatibleWithDecks": obj["incompatibleWithDecks"]}
        if not excluded:
            total = obj["extents"]["total"]
            fields.update(
                dimensionsMm=obj["dimensions"], calibrationPointMm=xyz(obj["calibrationPoint"]),
                boundsMm={k: xyz(total[k]) for k in ("backLeftBottom", "frontRightTop")},
                upstreamLabwareOffsetMm=xyz(obj["labwareOffset"]),
                cornerOffsetMm=xyz(obj["cornerOffsetFromSlot"]),
                upstreamSlotTransforms=obj["slotTransforms"].get("ot3_standard", {}),
                orientation={k: v for k, v in obj["orientation"].items() if re.fullmatch("[A-D][1-4]", k)},
            )
        yield record("flex.module." + slug(model), "module", model, None, obj["displayName"],
                     [path.relative_to(root).as_posix()], "excluded" if excluded else "active", **fields)


def grippers(root):
    for path in sorted((root / "shared-data/gripper/definitions/1").glob("*.json")):
        obj = load(path)
        model = obj["model"]
        check(model == path.stem and model.startswith("gripperV"), f"Invalid gripper model {model}")
        revision = model.removeprefix("gripperV")
        id = "flex.gripper" + ("" if revision == "1" else ".v" + revision)
        geo = obj["geometry"]
        base = geo["baseOffsetFromMount"]
        anchors = {name: add(base, geo[name + "OffsetFromBase"]) for name in ("jawCenter", "pinOne", "pinTwo")}
        yield record(id, "gripper", model, revision, obj["displayName"],
                     [path.relative_to(root).as_posix()], "active" if model == GRIP else "catalog",
                     anchorsMm={"base": base, **anchors},
                     jawWidthMm=[geo["jawWidth"]["min"], geo["jawWidth"]["max"]])


def pipettes(root):
    official_names = {
        n.value for n in ast.walk(ast.parse((root / TYPES).read_text(encoding="utf8")))
        if isinstance(n, ast.Constant) and isinstance(n.value, str) and n.value.startswith("flex_")
    }
    base = root / PIPETTE
    paths = {path.relative_to(base / "general") for path in (base / "general").glob("*/*/3_*.json")}
    geometry = {path.relative_to(base / "geometry") for path in (base / "geometry").glob("*/*/3_*.json")}
    check(paths == geometry, "Unmatched Flex general/geometry hardware revision")
    for rel in sorted(paths):
        family, size, filename = rel.parts
        channels = FAMILIES[family]
        version = rel.stem
        src = [PIPETTE / "general" / rel, PIPETTE / "geometry" / rel,
               PIPETTE / "liquid" / family / size / "default" / filename]
        gen, geo, spec = (load(root / p) for p in src)
        volume = int(size.removeprefix("p"))
        check(gen["channels"] == channels and gen["model"] == size and volume == spec["maxVolume"],
              f"Model, channel or volume mismatch {rel}")
        em = family == "eight_channel_em"
        name = f"flex_{channels}channel_{volume}" + ("_em" if em else "")
        check(name in official_names, f"Unregistered Flex load name {name}")
        id = f"flex.pipette.{channels}ch.{volume}ul" + (".em" if em else "")
        if version != PIPETTE_REVISION:
            id += ".r" + version
        check(geo["nozzleOffset"] == geo["nozzleMap"]["A1"], f"A1 reference mismatch {id}")
        yield record(
            id, "pipette", name, version, gen["displayName"], [p.as_posix() for p in src] + [TYPES],
            "active" if version == PIPETTE_REVISION and name in TOOL_MODELS.values() else "catalog",
            channels=channels, nominalCapacityUl=volume, compatibleTipRackUris=spec["defaultTipracks"],
            nozzlePositionsMm=geo["nozzleMap"], nozzleLayouts=gen["validNozzleMaps"]["maps"],
            nozzleRows=geo["orderedRows"], nozzleColumns=geo["orderedColumns"],
            boundsMm=geo["pipetteBoundingBoxOffsets"],
            **({"fullTipRackConnectDistanceMm":
                gen["pickUpTipConfigurations"]["camAction"]["connectTiprackDistanceMM"]} if channels == 96 else {}),
        )


def catalog(root, deck, layout):
    robot = load(root / ROBOT)
    check(robot["robotType"] == deck["robot"]["model"] and deck["otId"] == "ot3_standard",
          "Robot and deck mismatch")
    records = [
        record("flex.standard", "robot", robot["robotType"], None, robot["displayName"], [ROBOT],
               extentsMm=robot["extents"], mountOffsetsMm=robot["mountOffsets"]),
        record("flex.deck", "deck", deck["otId"], None, deck["metadata"]["displayName"], [DECK],
               dimensionsMm=deck["dimensions"], cornerOffsetMm=deck["cornerOffsetFromOrigin"]),
        record("flex.local.hepa", "local", "hepa", None, "HEPA / UV", [], "local"),
        *modules(root), *grippers(root), *pipettes(root),
    ]
    for path in sorted((root / "shared-data/peripheral/definitions/1").glob("*.json")):
        obj = load(path)
        records.append(record("flex.peripheral." + slug(obj["model"]), "peripheral", obj["model"], None,
                              obj["displayName"], [path.relative_to(root).as_posix()], "catalog",
                              peripheralType=obj["peripheralType"]))
    for name, info in layout["byId"].items():
        records.append(record("flex.fixture." + slug(name), "fixture", name, None, info["displayName"], [DECK]))
    definitions = {}
    for rec in records:
        unique(definitions, rec["id"], rec)
    return {"contractVersion": VERSION, "definitions": definitions, "legacy": legacy_ids()}


def legacy_ids():
    # Contract 1 grouped the three slot variants. Keep its historical V1
    # gripper distinct from the currently registered V1.3 model.
    ids = ["flex.standard", "flex.gripper"]
    ids += ["flex.module." + slug(x) for x in MODELS.values()]
    ids += ["flex.fixture." + slug(FIXTURES[k]) for k in
            ("staging", "trash", "chute", "chuteCovered", "chuteStaging", "chuteStagingCovered")]
    for model in TOOL_MODELS.values():
        _, label, volume = model.split("_")
        ids.append(f"flex.pipette.{label.removesuffix('channel')}ch.{volume}ul")
    return {**{k: [k] for k in ids}, "flex.deck.standard": ["flex.fixture." + slug(k) for k in STANDARD]}


def joint(kind, **fields):
    return dict(kind=kind, **fields)


def part(definition, anchors, joints=None):
    return {**{k: definition[k] for k in ("id", "kind", "model", "hardwareRevision")},
            "anchors": anchors, "joints": joints or {}}


def projection(definitions, layout):
    # The robot extents locate the authored carriage origin, not a motion
    # limit. Z and camera registration belong to the local R6.21 asset.
    robot = definitions["flex.standard"]
    x, y, _ = robot["extentsMm"]
    tools = robot["mountOffsetsMm"]
    gantry = [0, y, 0]
    carriage = [x, 0, 253.475]
    mounts = {**layout["cutouts"], "gantry": gantry, "carriage": carriage,
              "left": tools["left"], "right": tools["right"], "extension": tools["gripper"]}
    frames = {
        "device": {"parent": None, "positionMm": [0, 0, 0]},
        "gantry": {"parent": "device", "positionMm": gantry},
        "carriage": {"parent": "gantry", "positionMm": carriage},
        "deckCamera": {"parent": "device", "positionMm": [-153.373, -17.729, 618.746],
                       "rotationXyzw": [0.150175289, -0.269857545, 0.042651669, 0.950160578]},
    }
    home = add(gantry, carriage)
    robot_anchors = {**layout["cutouts"], "gantry": gantry, "carriage": home,
                     "deckCamera": frames["deckCamera"]["positionMm"]}
    for mount in ("left", "right", "extension"):
        frames[mount] = {"parent": "carriage", "positionMm": mounts[mount]}
        robot_anchors[mount] = add(home, mounts[mount])
    parts = {"robot": part(robot, robot_anchors, {
        "gantry": joint("linear", axis="Y"), "carriage": joint("linear", axis="X"),
        "left": joint("linear", axis="Z"), "right": joint("linear", axis="Z"),
        "door": joint("linked", axis="X"),
    }), "hepa": part(definitions["flex.local.hepa"], {"seat": [232.21, 276.31, 701]})}
    active = {d["model"]: d for d in definitions.values()
              if d["status"] == "active" and d["kind"] in ("pipette", "gripper", "module")}
    for key, name in TOOL_MODELS.items():
        d = active[name]
        points = d["nozzlePositionsMm"].copy()
        joints = {"ejector": joint("linear", axis="Z")}
        if d["channels"] == 96:
            # Four-pin transfer frame registered on the simulator's 96-channel head.
            center = [13.62, -56.88, -248.28]
            points["liftReceiverCenter"] = center
            for side, dx in (("Left", -73.35), ("Right", 73.35)):
                for row, dy in (("Front", -30.7), ("Rear", 30.7)):
                    points["lift" + row + side] = add(center, [dx, dy, 0])
            joints["racks"] = joint("linked")
        parts[key] = part(d, points, joints)
    grip = active[GRIP]
    parts["grip"] = part(grip, grip["anchorsMm"], {
        "jaws": joint("linked", axis="Y", rangeMm=grip["jawWidthMm"]), "zLift": joint("linear", axis="Z")
    })
    # Addressable area offsets are in the cutout frame. No second module
    # offset, slot transform or model origin adjustment belongs in this path.
    moves = {
        "cycler": {"lid": joint("track", clips=["R10_TC_Lid_Open", "R10_TC_Lid_Close"])},
        "shaker": {"latch": joint("track", clips=["R10_HS_Latch_Open", "R10_HS_Latch_Close"]),
                   "orbit": joint("track", clips=["R10_HS_Orbit"])},
        "reader": {"lid": joint("transfer")},
        "stacker": {"shuttle": joint("track", clips=["Shuttle_transfer"]),
                    "door": joint("track", clips=["Hopper_door", "R10_Stacker_Close_Hopper_Door"])},
    }
    for key, name in FIXTURES.items():
        fixture = layout["fixtures"][key]
        seats = fixture["areas"]
        if key in MODELS:
            points = {"labwareSeat": seats[0]}
            if key in ("reader", "vacuum"):
                points["lidDock" if key == "reader" else "manifoldDock"] = seats[1]
            if key == "stacker":
                points["deckSeat"] = seats[1]
            parts[key] = part(active[MODELS[key]], points, moves.get(key))
        else:
            # Trash offsets differ by slot and are queried from byId.
            points = {f"area{i}": seat for i, seat in enumerate(seats)}
            parts[key] = part(definitions["flex.fixture." + slug(name)], points)
    for alias in VACUUM_ALIASES:
        parts[alias] = parts["vacuum"]

    return {
        "contractVersion": VERSION, "units": "mm", "up": "Z", "frames": frames, "mounts": mounts,
        "parts": parts,
        "registration": {
            "robot": "Flex R6.21 carriage height and fixed camera frame. Front door follows R12.",
            "hepa": "Local roof mesh origin from visual/modules.ts in device space.",
            "head": "S03-01 four-pin receiver frame for the two 96-channel assets.",
            "grip": "V1.3 registration for the calibration view. Pins and jaw center are mount-relative.",
            "joints": "Simulation geometry only. Clip names refer to the installed GLB assets.",
        },
    }


def check_layout(layout):
    cutouts, areas, by_id = layout["cutouts"], layout["areas"], layout["byId"]
    check(layout["deckId"] == "ot3_standard", "Unexpected deck")
    check(set(cutouts) == {f"{row}{col}" for row in "ABCD" for col in (1, 2, 3)}, "Invalid cutouts")
    check(set(by_id) == {*STANDARD, REAR, *FIXTURES.values()}, "Fixture set mismatch")
    defaults = {s: n for n in STANDARD for s in by_id[n]["slots"]}
    check(layout["defaultBySlot"] == defaults and cutouts.keys() == defaults.keys(), "Default fixtures")
    referenced = set()
    for name, f in by_id.items():
        keys = set(f["slots"])
        check(keys == f["areasBySlot"].keys() and keys <= cutouts.keys(), f"Invalid slot: {name}")
        for name_list in f["areasBySlot"].values():
            check(set(name_list) <= areas.keys(), f"Unknown addressable area: {name}")
            referenced.update(name_list)
        for pos, groups in f["groupsBySlot"].items():
            for group in groups:
                check(group.get(pos) == name, f"Missing self in fixture group: {name}")
                for other, member in group.items():
                    check(other in by_id.get(member, {}).get("slots", []), f"Invalid fixture group: {member}")
                    check(group in by_id[member]["groupsBySlot"].get(other, []), f"Asymmetric pair: {name}")
    check(referenced == areas.keys(), "Unreferenced deck areas")
    check(layout["fixtures"] == project_fixtures(areas, by_id), "Incorrect fixture projection")


def check_definitions(catalogue, layout):
    defs = catalogue["definitions"]
    check(catalogue["legacy"] == legacy_ids(), "Historical definition ID mismatch")
    for old, refs in catalogue["legacy"].items():
        check(set(refs) <= defs.keys(), f"Missing legacy definition: {old}")
    models = {}
    for id, data in defs.items():
        check(id == data["id"], f"Incorrect ID: {id}")
        kind, model = data["kind"], data["model"]
        unique(models, (kind, model, data["hardwareRevision"]), id)
        check(bool(data["sources"]) == (data["status"] != "local"), f"Invalid source: {id}")
        if kind == "fixture":
            check(model in layout["byId"], f"Unknown fixture: {model}")
        elif kind == "pipette":
            nozzles = data["nozzlePositionsMm"].keys()
            check(len(nozzles) == data["channels"] and "A1" in nozzles, f"Nozzle count: {id}")
            for axis in ("nozzleRows", "nozzleColumns"):
                values = [v for group in data[axis] for v in group["orderedNozzles"]]
                check(sorted(values) == sorted(nozzles), f"{axis} nozzle mismatch: {id}")
            for label, selection in data["nozzleLayouts"].items():
                check(set(selection) <= nozzles, f"Unknown nozzle: {id}/{label}")
            check((data["status"] == "active") ==
                  (data["hardwareRevision"] == PIPETTE_REVISION and model in TOOL_MODELS.values()),
                  f"Unapproved hardware revision: {id}")
        elif kind == "gripper":
            low, high = data["jawWidthMm"]
            check(0 < low < high, f"Invalid jaw range: {id}")
            check((data["status"] == "active") == (model == GRIP), f"Gripper binding: {id}")
        elif kind == "module":
            excluded = layout["deckId"] in data["incompatibleWithDecks"]
            check(excluded == (data["status"] == "excluded") == (model not in MODELS.values()),
                  f"Invalid compatibility: {id}")
            if excluded:
                continue
            key = next(key for key, value in MODELS.items() if value == model)
            mount = layout["fixtures"][key]
            for pos, trs in data["upstreamSlotTransforms"].items():
                check(pos in mount["slots"], f"Unexpected module slot: {model}/{pos}")
                # The two independent source paths must agree. The renderer
                # consumes the deck seat only, never the sum of both paths.
                transform = trs["labwareOffset"]
                origin = [*data["upstreamLabwareOffsetMm"], 1]
                result = [sum(a * b for a, b in zip(row, origin, strict=True)) for row in transform]
                check(math.dist(result, mount["areas"][0] + [1]) < 1e-6, f"Module seat: {model}/{pos}")
    check({d["model"] for d in defs.values() if d["kind"] == "fixture"} == layout["byId"].keys(),
          "Missing fixture definition")


def check_geometry(catalogue, layout, geometry):
    check(all(obj["contractVersion"] == VERSION for obj in (catalogue, layout, geometry)), "Contract version")
    check(geometry["units"] == "mm" and geometry["up"] == "Z", "Wrong device coordinate system")
    check_layout(layout)
    check_definitions(catalogue, layout)
    frames = geometry["frames"]
    for name in frames:
        visited = set()
        while name is not None:
            check(name in frames and name not in visited, f"Missing or cyclic frame: {name}")
            visited.add(name)
            name = frames[name]["parent"]
        check("device" in visited, "Frame not attached to device")
    check(geometry == projection(catalogue["definitions"], layout), "Stale or modified runtime projection")


def validate(out: Path):
    catalogue = load(out / "definitions/hardware.json")
    layout = load(out / "assembly/fixtures.json")
    geometry = load(out / "kinematics/anchors.json")
    check_geometry(catalogue, layout, geometry)
    if (out / "upstream.lock.json").is_file():
        inputs = load(out / "upstream.lock.json")["inputs"]
        for data in catalogue["definitions"].values():
            check(set(data["sources"]) <= inputs.keys(), f"Source not locked: {data['id']}")


def transform(root: Path, out: Path):
    deck = load(root / DECK)
    layout = deck_projection(deck)
    catalogue = catalog(root, deck, layout)
    geometry = projection(catalogue["definitions"], layout)
    check_geometry(catalogue, layout, geometry)
    emit(out / "definitions/hardware.json", catalogue)
    emit(out / "assembly/fixtures.json", layout)
    emit(out / "kinematics/anchors.json", geometry)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("out", type=Path)
    args = parser.parse_args()
    transform(args.root, args.out)
    validate(args.out)
