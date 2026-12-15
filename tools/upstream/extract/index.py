"""Build a read-only compatibility catalogue from a pinned Opentrons checkout.

Usage: python tools/upstream/extract/index.py ROOT OUT
No imports from upstream. An edge shows source evidence, never runtime support.
"""

import argparse
import ast
import hashlib
import json
import re
from pathlib import Path

BASE = Path("api/src/opentrons")
API = BASE / "protocol_api"
ENGINE = BASE / "protocol_engine"
COMMANDS = ENGINE / "commands"
CORE = API / "core/engine"
SCHEMAS = Path("shared-data/command/schemas")
LEVELS = BASE / "protocols/api_support/definitions.py"
CSV_PARAMETER = BASE / "protocols/parameters/csv_parameter_interface.py"
FUNCTION = (ast.FunctionDef, ast.AsyncFunctionDef)
CORE_NAMES = {
    "ThermocyclerContext": "ThermocyclerModuleCore",
    "HeaterShakerContext": "HeaterShakerModuleCore",
    "Task": "EngineTaskCore",
    "Well": "WellCore",
    "Labware": "LabwareCore",
}


def read(path):
    return json.loads(path.read_bytes())


def write(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="\n") as f:
        # Stable ordering allows diff reviews even for the large definition table.
        f.write("{\n")
        for i, (key, value) in enumerate(sorted(obj.items())):
            if i:
                f.write(",\n")
            f.write("  " + json.dumps(key) + ": ")
            if isinstance(value, dict):
                f.write("{\n")
                for j, (k, v) in enumerate(sorted(value.items())):
                    if j:
                        f.write(",\n")
                    f.write("    " + json.dumps(k) + ": " + json.dumps(
                        v, ensure_ascii=False, sort_keys=True, separators=(",", ":")
                    ))
                f.write("\n  }")
            else:
                f.write(json.dumps(value, ensure_ascii=False))
        f.write("\n}\n")


def source(path, node):
    return f"{path.as_posix()}#L{node.lineno}"


def fingerprint(node):
    # Exclude comments, formatting and docstrings, preserve literals in live code.
    def shape(n):
        if isinstance(n, list):
            return [shape(item) for item in n]
        if not isinstance(n, ast.AST):
            return n
        fields = {}
        for k, v in ast.iter_fields(n):
            if k == "type_params" and not v:
                continue
            if k == "body" and isinstance(n, (ast.Module, ast.ClassDef, *FUNCTION)):
                if ast.get_docstring(n, clean=False) is not None:
                    v = v[1:]
            fields[k] = shape(v)
        return (type(n).__name__, fields)

    body = json.dumps(shape(node), default=repr, separators=(",", ":"))
    return hashlib.sha256(body.encode()).hexdigest()


def methods(cls):
    for node in cls.body:
        if isinstance(node, FUNCTION):
            yield node


def fields(cls):
    return {n.target.id: n for n in cls.body
            if isinstance(n, ast.AnnAssign) and isinstance(n.target, ast.Name)}


def dotted(expr):
    """Only a static reference: don't guess the owner of dynamically produced objects."""
    if isinstance(expr, ast.Name):
        return expr.id
    if isinstance(expr, ast.Attribute):
        owner = dotted(expr.value)
        return owner + "." + expr.attr if owner else ""
    return ""


def calls(node):
    for n in ast.walk(node):
        if isinstance(n, ast.Call):
            name = dotted(n.func)
            if name:
                yield n, name


def version(expr):
    if isinstance(expr, ast.Call) and len(expr.args) >= 2:
        return ".".join(ast.unparse(x) for x in expr.args[:2])
    return ast.unparse(expr)


def signature(fn, path):
    args = fn.args
    positional = [*args.posonlyargs, *args.args]
    defaults = [None] * (len(positional) - len(args.defaults)) + args.defaults
    params = []

    def add(arg, kind, default=None):
        if arg is None or arg.arg in ("self", "cls"):
            return
        info = {"name": arg.arg, "kind": kind}
        if arg.annotation:
            info["type"] = ast.unparse(arg.annotation)
        if default is not None:
            info["default"] = ast.unparse(default)
        params.append(info)

    for arg, default in zip(positional, defaults):
        add(arg, "positionalOnly" if arg in args.posonlyargs else "argument", default)
    add(args.vararg, "varargs")
    for arg, default in zip(args.kwonlyargs, args.kw_defaults):
        add(arg, "keywordOnly", default)
    add(args.kwarg, "kwargs")
    info = {"source": source(path, fn), "params": params,
            "returns": ast.unparse(fn.returns) if fn.returns else None}
    decorators = [ast.unparse(d) for d in fn.decorator_list]
    info["kind"] = ("property" if "property" in decorators else
                    "setter" if any(d.endswith(".setter") for d in decorators) else "method")
    for d in fn.decorator_list:
        if isinstance(d, ast.Call) and dotted(d.func).endswith("requires_version"):
            info["requires"] = version(d)
    # A removal note may apply to one argument only. It must not disable a method.
    notes = re.findall(r"\b(Deprecated|Removed|Changed|New) in version (\d+\.\d+)",
                       ast.get_docstring(fn) or "", re.I)
    if notes:
        info["versionNotes"] = sorted({f"{a.lower()} {b}" for a, b in notes})
    if guards := {version(n) for n, name in calls(fn) if name == "APIVersion"}:
        info["versionChecks"] = sorted(guards)
    return info


def api_index(trees):
    versions = {n.targets[0].id: version(n.value) for n in trees[LEVELS].body
                if isinstance(n, ast.Assign) and isinstance(n.targets[0], ast.Name)}
    exports = next(ast.literal_eval(n.value) for n in trees[API / "__init__.py"].body
                   if isinstance(n, ast.Assign) and dotted(n.targets[0]) == "__all__")
    index = {"minFlex": versions["MIN_SUPPORTED_VERSION_FOR_FLEX"],
             "max": versions["MAX_SUPPORTED_VERSION"],
             "exports": sorted(exports), "classes": {}}
    for path, tree in trees.items():
        if path.parent != API and path != CSV_PARAMETER:
            continue
        for cls in tree.body:
            if not isinstance(cls, ast.ClassDef) or cls.name.startswith("_"):
                continue
            name = cls.name
            members = {}
            annotations = {k: ast.unparse(n.annotation) for k, n in fields(cls).items()
                           if not k.startswith("_")}
            for fn in methods(cls):
                if fn.name.startswith("_") and fn.name not in ("__getitem__", "__iter__", "__len__"):
                    continue
                sig = signature(fn, path)
                key = fn.name + (".setter" if sig["kind"] == "setter" else "")
                if any(dotted(d).endswith("overload") for d in fn.decorator_list):
                    members.setdefault(key, {}).setdefault("overloads", []).append(sig)
                else:
                    members.setdefault(key, {}).update(sig, implementationHash=fingerprint(fn))
            if name not in exports and not (members or annotations):
                continue
            if name in index["classes"]:
                raise ValueError(f"Ambiguous class {name} at {path}")
            index["classes"][name] = {
                "source": source(path, cls), "exported": name in exports,
                "bases": [ast.unparse(b) for b in cls.bases], "fields": annotations, "members": members,
            }
    ceiling = tuple(map(int, index["max"].split(".")))
    # An exported class may exist before its methods are usable. Capture direct
    # gates separately; inherited/query/guard behaviour still needs review.
    index["aboveMax"] = sorted(
        owner + "." + name for owner, cls in index["classes"].items()
        for name, sig in cls["members"].items()
        if re.fullmatch(r"\d+\.\d+", sig.get("requires", ""))
        and tuple(map(int, sig["requires"].split("."))) > ceiling
    )
    return index


def constraint_schema(value):
    if isinstance(value, dict):
        return {k: constraint_schema(v) for k, v in value.items()
                if not (k in ("description", "title", "examples") and isinstance(v, (str, list)))}
    if isinstance(value, list):
        return [constraint_schema(x) for x in value]
    return value


def command_models(trees):
    """Match through the actual commandType literal, including namespaced collisions."""
    models = {}
    for path, tree in trees.items():
        if not path.is_relative_to(COMMANDS):
            continue
        classes = {n.name: n for n in tree.body if isinstance(n, ast.ClassDef)}
        for name, cls in classes.items():
            if not name.endswith("Create"):
                continue
            create = fields(cls)
            discriminator = getattr(create.get("commandType"), "value", None)
            if not isinstance(discriminator, ast.Constant):
                continue
            key = discriminator.value
            model = classes[dotted(create["_CommandCls"].value)]
            params, result, error = (ast.unparse(n) for n in model.bases[0].slice.elts)
            impl = classes[dotted(fields(model)["_ImplementationCls"].value)]
            execute = next(n for n in methods(impl) if n.name == "execute")
            effects = sorted({name for _, name in calls(execute)
                              if name.startswith(("state_update.", "self._movement.",
                                                  "self._labware_movement."))
                              or "raise_if_" in name or "validate_" in name})
            entry = {
                "source": source(path, cls), "execute": source(path, execute),
                "implementationHash": fingerprint(tree), "paramsType": params,
                "resultType": result, "errorType": error, "effects": effects,
                "raises": sorted({dotted(n.exc.func) for n in ast.walk(execute)
                                  if isinstance(n, ast.Raise) and isinstance(n.exc, ast.Call)
                                  and dotted(n.exc.func)}),
            }
            if result in classes:
                entry["resultFields"] = {k: ast.unparse(v.annotation)
                                         for k, v in fields(classes[result]).items()
                                         if not k.startswith("_")}
                entry["resultSource"] = source(path, classes[result])
            if key in models:
                raise ValueError(f"Duplicate command type {key}")
            models[key] = entry
    return models


def command_index(root, trees):
    path = max((root / SCHEMAS).glob("*.json"), key=lambda p: int(p.stem))
    document = read(path)
    refs = document["discriminator"]["mapping"]
    if set(refs.values()) != {v["$ref"] for v in document["oneOf"]}:
        raise ValueError("Command schema discriminator does not cover all requests")
    aliases = {}
    commands = {}
    source_models = command_models(trees)
    for name, ref in refs.items():
        model = ref.rsplit("/", 1)[1]
        key = document["$defs"][model]["properties"]["commandType"].get("default", name)
        aliases[name] = key
        if key not in commands:
            spec = source_models.pop(key)
            spec["request"] = model
            spec["family"] = key.split("/")[0] if "/" in key else "engine"
            spec["status"] = ("internal" if key.startswith("unsafe/") else
                              "excluded" if key.startswith("magneticModule/") else "indexed")
            commands[key] = spec
        elif commands[key]["request"] != model:
            raise ValueError(f"Ambiguous schema for {key}")
    # The schema may lag the Python registry. Do not promote a candidate in
    # this case, or mistake an unregistered Create class for public support.
    registry = trees[COMMANDS / "command_unions.py"]
    union = next(n.value for n in registry.body
                 if isinstance(n, ast.Assign) and dotted(n.targets[0]) == "CommandCreate")
    registered = {ast.unparse(n) for n in union.slice.elts[0].slice.elts}
    requests = {qualified(entry, entry["request"].split("__")[-1]) for entry in commands.values()}
    if registered != requests or len(commands) != len(document["oneOf"]):
        raise ValueError(f"CommandCreate and schema disagree: {sorted(registered ^ requests)}")
    return {
        "version": int(path.stem), "schema": path.relative_to(root).as_posix(),
        "aliases": aliases, "commands": commands,
        "sourceOnly": {key: v["source"] for key, v in source_models.items()},
    }, constraint_schema(document["$defs"])


def qualified(entry, name):
    module = Path(entry["source"].split("#")[0]).relative_to(COMMANDS)
    return ".".join((*module.parts[:-1], name))


def command_links(trees, commands):
    # Two classes can have the same *Params or *Result name. Keep their package.
    parameters = {}
    results = {}
    for key, info in commands.items():
        parameters["cmd." + qualified(info, info["paramsType"])] = key
        results[qualified(info, info["resultType"])] = key
    # Some commands return a typed result, while others write to a shared
    # StateUpdate. Follow assignments into the state handlers for both paths.
    updates = {}
    state_path = ENGINE / "state/update_types.py"
    for cls in trees[state_path].body:
        if isinstance(cls, ast.ClassDef) and cls.name == "StateUpdate":
            for fn in methods(cls):
                attrs = {n.attr for n in ast.walk(fn) if isinstance(n, ast.Attribute)
                         and isinstance(n.ctx, ast.Store) and dotted(n.value) == "self"}
                updates["state_update." + fn.name] = (source(state_path, fn), attrs)
    handlers = {}
    for path, tree in trees.items():
        if not path.is_relative_to(ENGINE / "state"):
            continue
        for n in ast.walk(tree):
            if isinstance(n, (ast.Name, ast.Attribute)) and (key := results.get(dotted(n))):
                commands[key].setdefault("stateReferences", []).append(source(path, n))
            if isinstance(n, ast.Attribute) and dotted(n.value) == "state_update":
                handlers.setdefault(n.attr, set()).add(source(path, n))
    for info in commands.values():
        refs = set(info.get("stateReferences", []))
        for effect in info["effects"]:
            if effect in updates:
                location, attrs = updates[effect]
                refs.add(location)
                for attr in attrs:
                    refs.update(handlers.get(attr, ()))
        info["stateReferences"] = sorted(refs)
    return parameters


def implementation_map(trees, api, parameters):
    classes = {}
    for path, tree in trees.items():
        if path.parent not in (CORE, API) and path != CSV_PARAMETER:
            continue
        for cls in tree.body:
            if isinstance(cls, ast.ClassDef):
                classes[cls.name] = (path, cls)

    def lookup(name, member, seen):
        if name not in classes or name in seen:
            return None
        seen.add(name)
        path, cls = classes[name]
        for fn in methods(cls):
            setter = ".setter" if any(dotted(d).endswith(".setter") for d in fn.decorator_list) else ""
            if fn.name + setter == member and not any(dotted(d).endswith("overload") for d in fn.decorator_list):
                return name, path, fn
        for base in cls.bases:
            if resolved := lookup(dotted(base), member, seen):
                return resolved
        return None

    def edges(owner, method):
        pending = [(owner, method)]
        visited = set()
        linked = {}
        command_names = set()
        ambiguous = False
        while pending:
            name, key = pending.pop()
            if (name, key) in visited:
                continue
            visited.add((name, key))
            resolved = lookup(name, key, set())
            if not resolved:
                ambiguous = True
                continue
            actual, path, fn = resolved
            if path.parent == CORE:
                linked[actual + "." + fn.name] = source(path, fn)
            for _, call in calls(fn):
                if call in parameters:
                    command_names.add(parameters[call])
                elif call.startswith("cmd.") and call.endswith("Params"):
                    ambiguous = True
                elif call.startswith("self._core.") or call.startswith("self._protocol_core."):
                    core = ("ProtocolCore" if call.startswith("self._protocol_core.") else
                            CORE_NAMES.get(name, name.removesuffix("Context") + "Core"))
                    pending.append((core, call.split(".")[2]))
                elif call.startswith("self.") and call.count(".") == 1:
                    pending.append((name, call.split(".")[1]))
            if any(isinstance(n, (ast.If, ast.IfExp, ast.Match, ast.For, ast.While, ast.Try))
                   for n in ast.walk(fn)):
                ambiguous = True
        kind = api["classes"][owner]["members"][method].get("kind")
        if len(command_names) == 1 and not ambiguous:
            status = "direct"
        elif not command_names and kind == "property" and not ambiguous:
            status = "query"
        else:
            status = "review"
        return {"core": linked, "commands": sorted(command_names), "status": status}

    mapping = {}
    for name, cls in api["classes"].items():
        for member in cls["members"]:
            mapping[name + "." + member] = edges(name, member)
    return mapping


def python_sources(root):
    paths = {LEVELS, CSV_PARAMETER}
    for path in (API, COMMANDS, ENGINE / "state", ENGINE / "execution", ENGINE / "clients"):
        paths.update(p.relative_to(root) for p in (root / path).rglob("*.py"))
    paths.update(p.relative_to(root) for p in (root / ENGINE).glob("*.py"))
    return {path: ast.parse((root / path).read_bytes(), filename=str(path))
            for path in sorted(paths, key=lambda p: p.as_posix())}


def extract(root: Path, out: Path) -> dict:
    """Write reproducible metadata. Only sources with known syntax are accepted."""
    root, dest = Path(root), Path(out) / "compatibility"
    trees = python_sources(root)
    api = api_index(trees)
    engine, schemas = command_index(root, trees)
    commands = engine["commands"]
    parameters = command_links(trees, commands)
    methods_index = implementation_map(trees, api, parameters)
    sources = {path.as_posix(): fingerprint(tree) for path, tree in trees.items()}
    write(dest / "api/index.json", api)
    write(dest / "commands/index.json", engine)
    write(dest / "commands/constraints.json", {"$defs": schemas})
    write(dest / "mappings/index.json", {"methods": methods_index, "sourceHashes": sources})
    return {
        "minFlex": api["minFlex"], "max": api["max"], "commandSchema": engine["version"],
        "classes": len(api["classes"]), "members": len(methods_index),
        "commands": len(commands), "names": len(engine["aliases"]),
        "direct": sum(m["status"] == "direct" for m in methods_index.values()),
        "review": sum(m["status"] == "review" for m in methods_index.values()),
    }


def compare(a, b):
    return {
        "added": sorted(b.keys() - a.keys()),
        "removed": sorted(a.keys() - b.keys()),
        "changed": sorted(k for k in a.keys() & b.keys() if a[k] != b[k]),
    }


def stable(value):
    # Inserted lines can shift hundreds of coordinates with no semantic impact.
    if isinstance(value, list):
        return [stable(item) for item in value]
    if isinstance(value, dict):
        return {k: stable(v) for k, v in value.items()}
    if isinstance(value, str):
        return re.sub(r"\.py#L\d+$", ".py", value)
    return value


def members(api):
    return {cls + "." + key: attrs for cls, obj in api["classes"].items()
            for key, attrs in obj["members"].items()}


def diff(old: Path, new: Path) -> dict:
    """Compare two independently generated index sets, separating interface from behaviour."""
    def pair(name):
        return [stable(read(Path(root) / "compatibility" / (name + ".json"))) for root in (old, new)]
    before, after = pair("api/index")
    a, b = pair("commands/index")
    x, y = pair("mappings/index")
    definitions = pair("commands/constraints")
    def without(data, keys):
        return {name: {k: v for k, v in obj.items() if k not in keys}
                for name, obj in data.items()}

    def hashes(data):
        return {k: v.get("implementationHash") for k, v in data.items()}

    ma, mb = members(before), members(after)
    ca, cb = a["commands"], b["commands"]
    member_signatures = compare(without(ma, {"implementationHash"}), without(mb, {"implementationHash"}))
    commands = compare(without(ca, {"implementationHash"}), without(cb, {"implementationHash"}))
    return {
        "api": {
            "max": [before["max"], after["max"]],
            "minFlex": [before["minFlex"], after["minFlex"]],
            "aboveMax": [before["aboveMax"], after["aboveMax"]],
            "classes": compare(without(before["classes"], {"members"}), without(after["classes"], {"members"})),
            "exports": compare(dict.fromkeys(before["exports"]), dict.fromkeys(after["exports"])),
            "members": member_signatures,
            "implementationOnly": sorted(set(compare(hashes(ma), hashes(mb))["changed"])
                                         - set(member_signatures["changed"])),
        },
        "commands": {
            "version": [a["version"], b["version"]],
            "requests": commands, "aliases": compare(a["aliases"], b["aliases"]),
            "definitions": compare(*(s["$defs"] for s in definitions)),
            "sourceOnly": compare(a["sourceOnly"], b["sourceOnly"]),
            "implementationOnly": sorted(set(compare(hashes(ca), hashes(cb))["changed"])
                                         - set(commands["changed"])),
        },
        "mappings": {
            "methods": compare(x["methods"], y["methods"]),
            "reviewSources": compare(x["sourceHashes"], y["sourceHashes"]),
        },
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("out", type=Path)
    args = parser.parse_args()
    print(json.dumps(extract(args.root, args.out), ensure_ascii=False))
