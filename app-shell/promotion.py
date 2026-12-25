"""Check one release channel at a time. No deployment or tag creation."""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess

from urllib.request import Request, urlopen

SITES = {'pages': ('https://sghyy.github.io/flex-simulator/', 'en-US', '/flex-simulator/'),
         'cloudbase': ('https://flex.qpcr.online/', 'zh-CN', '/')}
ROOT = Path(__file__).resolve().parents[1]


def require(condition, message):
    if not condition:
        raise ValueError(message)


def github(route):
    return json.loads(subprocess.check_output([
        'gh', 'api', 'repos/' + os.environ['GITHUB_REPOSITORY'] + '/' + route], timeout=30))


def candidate(sha, channel, api=github):
    require(re.fullmatch('[a-f0-9]{40}', sha), 'Invalid commit')
    desktop = channel == 'desktop'
    event = 'workflow_dispatch' if desktop else 'push'
    path = '.github/workflows/' + ('desktop.yml' if desktop else 'web.yml')
    route = f'actions/runs?branch=develop&event={event}&head_sha={sha}&per_page=100'
    runs = [r for r in api(route)['workflow_runs'] if r['path'] == path]
    require(runs, 'No candidate for ' + path)
    run = runs[0]
    require(run['head_sha'] == sha and run['event'] == event and run['head_branch'] == 'develop'
            and run['status'] == 'completed' and run['conclusion'] == 'success', 'Unverified candidate')
    jobs = api('actions/runs/' + str(run['id']) + '/jobs')['jobs']
    def verified_steps(name, required):
        matched = [job for job in jobs if job['name'] == name]
        require(len(matched) == 1 and matched[0]['conclusion'] == 'success', 'Unverified job ' + name)
        passed = {s['name'] for s in matched[0]['steps'] if s['conclusion'] == 'success'}
        require(required <= passed, 'Missing checks in ' + name + ' ' + str(sorted(required - passed)))

    common = {'Run npm test', 'Run python3 -B app-shell/check_release.py',
              'Run python3 -B app-shell/test_distribution.py', 'Run python3 -B app-shell/test_promotion.py',
              'Test desktop update UI'}
    if desktop:
        verified_steps('checks', common | {'Verify desktop baseline and cumulative notes'})
        verified_steps('windows', {
            'Run npm run build:desktop', 'Verify packaged versions, API ceiling and local attachments',
            'Test the staged Windows app', 'Verify staged desktop files and licenses',
            'Build the per-user MSI with WiX', 'Verify localized wizard controls',
            'Exercise interactive MSI error cancellation', 'Check previous releases, blocked upgrade and rollback',
            'Install, compare, launch and uninstall'})
        require(all(j['conclusion'] == 'skipped' for j in jobs if j['name'] == 'publish'),
                'Manual validation cannot publish')
    else:
        require(channel in ('pages', 'cloudbase'), 'Unknown channel')
        verified_steps('web-candidate', common | {
            'Check replay coverage and controls', 'Run npm run build:pages', 'Run npm run build:cloudbase',
            'Exercise English site', 'Exercise Chinese site', 'Record candidate website fingerprints'})
        require(not any(j['name'] in ('windows', 'publish') for j in jobs), 'Unexpected release job')
        require(api('commits/main')['sha'] == sha, 'Web deployment must use the verified main commit')
    return run['id']


def number(value):
    require(re.fullmatch(r'(?:0|[1-9][0-9]*)(?:\.(?:0|[1-9][0-9]*)){2}', value), 'Invalid version ' + value)
    return tuple(map(int, value.split('.')))


def release_notes(text, current, previous):
    """Include all intervening versions, excluding the previous stable desktop section."""
    require(number(current) > number(previous), 'Desktop version must increase')
    sections = list(re.finditer(r'^## (.+)$', text, re.M))
    versions = [s[1] for s in sections]
    require(versions and versions[0] == current and previous in versions, 'Missing changelog range')
    stop = versions.index(previous)
    for index in range(stop):
        a, b = sections[index:index+2]
        require(number(a[1]) > number(b[1]) and text[a.end():b.start()].strip(), 'Empty or unordered changelog')
    return text[sections[0].start():sections[stop].start()].rstrip() + '\n\n'


def previous_desktop(release, pins):
    tag = release['tag_name']
    require(not release['draft'] and not release['prerelease'] and tag.startswith('desktop-v'),
            'Expected a stable desktop release')
    previous = tag.removeprefix('desktop-v')
    require({'0.32.1','1.0.0'} <= pins.keys() and max(pins, key=number) == previous,
            'Pin the latest stable MSI and retain upgrade fixtures')
    name = f'Flex-Simulator-{previous}-windows-x64.msi'
    require(all(re.fullmatch('[a-f0-9]{64}', value) for value in pins.values()), 'Invalid pinned checksum')
    require(any(item['name'] == name and item['state'] == 'uploaded' and
                item['digest'] == 'sha256:' + pins[previous] for item in release['assets']),
            'Latest published MSI does not match the upgrade test')
    return previous


def read(url):
    request = Request(url, headers={'Cache-Control': 'no-cache'})
    with urlopen(request, timeout=20) as response:
        return response.read(512 * 1024).decode()


def verify_site(target, version, release, fetch=read):
    url, lang, base = SITES[target]
    require(re.fullmatch('[a-f0-9]{20}', release), 'Invalid release ID')
    html = fetch(url)
    require(f'<html lang="{lang}">' in html and 'v' + version in html.split(), target+' language/version mismatch')
    require(f'"release":"{release}"' in html, target+' fingerprint mismatch')
    entry = re.search(r'"entry":"' + re.escape(base) + r'(assets/[A-Za-z0-9_-]+\.js)"', html)
    require(entry, target+' path mismatch')
    worker = fetch(url + 'sw.js?v=' + release)
    require(f'const RELEASE = "{release}"' in worker and f'"{entry[1]}"' in worker, target+' stale worker')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('channel', choices=['pages', 'cloudbase', 'desktop'])
    options = parser.add_mutually_exclusive_group()
    options.add_argument('--notes', type=Path)
    options.add_argument('--verify-site', metavar='RELEASE')
    args = parser.parse_args()
    if args.verify_site:
        require(args.channel in SITES, 'Select a web channel')
        version = json.loads((ROOT / 'package.json').read_bytes())['version']
        verify_site(args.channel, version, args.verify_site)
        print(args.channel, 'matched', args.verify_site)
        return
    sha = os.environ['GITHUB_SHA']
    if args.channel != 'desktop':
        print('Web candidate', candidate(sha, args.channel), sha)
        return
    ref = os.environ['GITHUB_REF']
    version = json.loads((ROOT / 'package.json').read_bytes())['version']
    if os.environ['GITHUB_EVENT_NAME'] == 'workflow_dispatch':
        require(ref == 'refs/heads/develop' and not args.notes, 'Run desktop validation on develop')
    else:
        require(re.fullmatch('refs/tags/desktop-v' + re.escape(version) + r'(?:-preview\.[1-9][0-9]*)?', ref),
                'Desktop tag must match the source version')
        print('Desktop candidate', candidate(sha, 'desktop'), sha)
    pins = json.loads((ROOT / 'app-shell/upgrade-baselines.json').read_bytes())
    previous = previous_desktop(github('releases/latest'), pins)
    notes = release_notes((ROOT / 'CHANGELOG.md').read_text(encoding='utf-8'), version, previous)
    print('Upgrade baseline', previous, '->', version)
    if args.notes:
        args.notes.write_text(notes, encoding='utf-8')


if __name__ == '__main__':
    main()
