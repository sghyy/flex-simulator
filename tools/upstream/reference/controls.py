"""Capture eight fixed UI and software-clock calls on the pinned virtual context."""
from __future__ import annotations

import ast
import inspect
from pathlib import Path

COMMIT = 'cb3227a0901b52ef7c737ffb530ec492110332c5'
SOFTWARE = '10.1.0'
LEVEL = '2.31'
METHODS = ('set_rail_lights', 'comment', 'delay', 'create_timer', 'wait_for_tasks')


def signatures(context):
    cls = type(context)
    path = Path(inspect.getsourcefile(cls))
    tree = ast.parse(path.read_text(encoding='utf-8'))
    target = next(n for n in tree.body if isinstance(n, ast.ClassDef) and n.name == cls.__name__)
    result = {}
    for method in target.body:
        if isinstance(method, ast.FunctionDef) and method.name in METHODS:
            result[method.name] = {
                'signature': str(inspect.signature(getattr(cls, method.name))),
                'decorator': next((ast.unparse(d) for d in method.decorator_list
                                   if ast.unparse(d).startswith('requires_version(')), None),
                'line': method.lineno,
            }
    assert result.keys() == set(METHODS)
    return result


def capture(simulate):
    context = simulate.get_protocol_api(LEVEL, robot_type='Flex', extra_labware={},
                                        use_virtual_hardware=True)
    state = context._core._engine_client.state
    if not all((state.config.use_virtual_modules, state.config.use_virtual_pipettes,
                state.config.use_virtual_gripper)):
        raise RuntimeError('The virtual context is required')
    cases = []
    task_ids = {}

    def stable(obj):
        if isinstance(obj, dict):
            return {k: stable(v) for k, v in obj.items()}
        if isinstance(obj, list):
            return [stable(v) for v in obj]
        if isinstance(obj, str):
            return task_ids.get(obj, obj)
        return obj

    def dump(model, by_alias=False):
        return model.model_dump(mode='json', exclude_none=True, by_alias=by_alias)

    def observe(method, **kwargs):
        assert method in METHODS
        before = len(state.commands.get_all())
        if method == 'wait_for_tasks':
            args = {'tasks': [task_ids[task._core._id] for task in kwargs['tasks']]}
        else:
            args = kwargs
        case = dict(method=method, arguments=args, commands=[], error=None)
        cases.append(case)
        value = None
        try:
            value = getattr(context, method)(**kwargs)
        except Exception as exc:
            case['error'] = {'type': type(exc).__name__, 'message': str(exc)}
        if value is not None and method == 'create_timer':
            task_id = value._core._id
            if task_id is None or task_id in task_ids:
                raise RuntimeError('Unexpected timer identifier')
            task_ids[task_id] = 'task-' + str(len(task_ids) + 1)
            case['return'] = {'type': type(value).__name__, 'id': task_ids[task_id]}
        else:
            case['return'] = value
        for command in state.commands.get_all()[before:]:
            record = dict(commandType=command.commandType, status=command.status.value,
                          params=dump(command.params),
                          result=dump(command.result) if command.result is not None else None)
            for field in ('params', 'result'):
                model = getattr(command, field)
                if model is not None and dump(model, by_alias=True) != record[field]:
                    record[field + 'ByAlias'] = dump(model, by_alias=True)
            case['commands'].append(stable(record))
        return value

    observe('set_rail_lights', on=True)
    observe('set_rail_lights', on=False)
    observe('comment', msg='Software clock preview')
    observe('delay', seconds=0.125)
    observe('delay', seconds=0.125, minutes=0.0125, msg='UI delay')
    timers = [observe('create_timer', seconds=seconds) for seconds in (0.25, 0.5)]
    if all(t is not None for t in timers):
        observe('wait_for_tasks', tasks=list(reversed(timers)))
    else:
        cases.append(dict(method='wait_for_tasks', skipped='timer creation failed'))
    return dict(robotSoftware=SOFTWARE, commit=COMMIT, apiLevel=LEVEL,
                source='api/src/opentrons/protocol_api/protocol_context.py',
                signatures=signatures(context), cases=cases)
