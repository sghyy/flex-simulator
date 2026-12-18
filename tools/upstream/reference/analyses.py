"""Analyze only these source literals on the pinned offline CLI. No file input."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
import re
import tempfile
from textwrap import dedent
from uuid import NAMESPACE_URL, uuid5


_HEADER = 'requirements = {"robotType": "Flex", "apiLevel": "2.31"}\n\n'
_CASES = {
    'display': '''
        def run(ctx):
            ctx.comment("Display check")
            ctx.set_rail_lights(on=False)
            ctx.delay(seconds=0.75, msg="Pause")
            ctx.set_rail_lights(on=True)
    ''',
    'lid': '''
        def run(ctx):
            cover = ctx.load_module("thermocyclerModuleV2", "B1")
            cover.close_lid()
            cover.open_lid()
    ''',
    'timer': '''
        def run(ctx):
            first = ctx.create_timer(seconds=0.25)
            second = ctx.create_timer(seconds=0.5)
            ctx.wait_for_tasks(tasks=[second, first])
    ''',
    'pair': '''
        def run(ctx):
            first = ctx.load_module("heaterShakerModuleV1", "B1")
            second = ctx.load_module("heaterShakerModuleV1", "D1")
            first.close_labware_latch()
            second.close_labware_latch()
            first.open_labware_latch()
    ''',
    'pause': '''
        def run(ctx):
            ctx.pause("Confirm preview")
            ctx.comment("Preview confirmed")
    ''',
    'rejected': '''
        def run(ctx):
            ctx.comment("Expected analysis failure")
            raise ValueError("Reference rejected")
    ''',
    'missing': '''
        def add_parameters(parameters):
            parameters.add_csv_file("Notes", "notes")

        def run(ctx):
            ctx.params.notes.parse_as_csv()
    ''',
    'csv': '''
        def run(ctx):
            notes = ctx.create_csv(filename="Notes", title_row=["Name", "Note"])
            notes.write_row(["Preview", 'Text, "quoted"'])
            notes.write_row(["Short"])
    ''',
    'wares': '''
        def run(ctx):
            ctx.load_labware("corning_6_wellplate_16.8ml_flat", "A1")
            ctx.load_labware("corning_6_wellplate_16.8ml_flat", "A2")
            ctx.load_labware("opentrons_tough_12_reservoir_22ml", "A3",
                             adapter="opentrons_12_well_aluminumblock_tough_22ml")
    ''',
    'covered': '''
        def run(ctx):
            ctx.load_labware("corning_96_wellplate_360ul_flat", "B1",
                             lid="corning_96_wellplate_360ul_lid")
    ''',
    'stacker': '''
        def run(ctx):
            ctx.load_module("flexStackerModuleV1", "A4")
    ''',
}
EXPECTED_ERRORS = {'rejected': 'not-ok', 'missing': 'parameter-value-required'}
STATIC = {
    'wares': ['home', 'loadLabware', 'loadLabware', 'loadLabware', 'loadLabware'],
    'covered': ['home', 'loadLabware', 'loadLid'],
}


def sources() -> dict[str, bytes]:
    return {name: (_HEADER + dedent(body).strip() + '\n').encode('utf-8')
            for name, body in _CASES.items()}


_UUID = re.compile(r'(?i)\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b')
_OMIT = {'createdAt', 'startedAt', 'completedAt', 'traceback'}


def normalize(name: str, analysis: dict) -> dict:
    """Preserve every command, source key and edge in the original ID graph."""
    ids: dict[str, str] = {}

    def substitute(match: re.Match[str]) -> str:
        token = match.group()
        if token not in ids:
            ids[token] = str(uuid5(NAMESPACE_URL, f'flex-reference/{name}/{len(ids)}'))
        return ids[token]

    def visit(value):
        if isinstance(value, list):
            return [visit(item) for item in value]
        if isinstance(value, dict):
            return {key: visit(item) for key, item in value.items() if key not in _OMIT}
        if isinstance(value, str):
            return _UUID.sub(substitute, value)
        return value

    return visit(analysis)


def capture(version: str, commit: str) -> dict:
    """Use the CLI's simulating orchestrator, without supplying parameter files."""
    from click.testing import CliRunner
    from opentrons.cli.analyze import analyze

    cases = []
    with tempfile.TemporaryDirectory(prefix='flex-reference-') as td:
        for name, content in sources().items():
            file = Path(td, name + '.py')
            output = file.with_suffix('.json')
            file.write_bytes(content)
            cli = CliRunner().invoke(analyze, ['--check', '--json-output', str(output), str(file)])
            expected = EXPECTED_ERRORS.get(name, 'ok')
            if cli.exit_code != (0 if expected == 'ok' else -1) or not output.is_file():
                raise RuntimeError(f'Analyzer failed for {name}: {cli.output}') from cli.exception
            raw = json.loads(output.read_bytes())
            if raw['result'] != expected or bool(raw['errors']) != (expected != 'ok'):
                raise RuntimeError(f'Unexpected verdict for {name}: {raw["result"]}')
            if (raw['robotType'] != 'OT-3 Standard' or raw['config']['apiVersion'] != [2, 31]
                    or raw['pipettes'] or raw['liquids'] or raw['liquidClasses']):
                raise RuntimeError(f'Unexpected hardware or version for {name}')
            if name in STATIC:
                if (raw['modules'] or len(raw['labware']) != len(STATIC[name]) - 1
                        or [c['commandType'] for c in raw['commands']] != STATIC[name]):
                    raise RuntimeError(f'Unexpected object or command in static case {name}')
            elif raw['labware']:
                raise RuntimeError(f'Unexpected objects for {name}')
            if name == 'stacker' and (len(raw['modules']) != 1
                    or [c['commandType'] for c in raw['commands']] != ['home', 'loadModule']):
                raise RuntimeError('Unexpected object or command in the stacker binding')
            cases.append(dict(name=name, sourceSha256=hashlib.sha256(content).hexdigest(),
                              analysis=normalize(name, raw)))
    return dict(software=version, commit=commit, cases=cases)
