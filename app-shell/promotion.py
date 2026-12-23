"""Read-only promotion checks. Never deploy, create a release or mutate a tag."""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess
from urllib.request import Request, urlopen

SITES = {'pages': ('https://sghyy.github.io/flex-simulator/', 'en-US', '/flex-simulator/'),
         'cloudbase': ('https://flex.qpcr.online/', 'zh-CN', '/')}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def github(route):
    return json.loads(subprocess.check_output([
        'gh', 'api', 'repos/' + os.environ['GITHUB_REPOSITORY'] + '/' + route], timeout=30))


def candidate(sha, stable, api=github):
    require(re.fullmatch('[a-f0-9]{40}', sha), 'Invalid commit')
    runs = api('actions/workflows/desktop.yml/runs?branch=develop&event=push&head_sha=' + sha)['workflow_runs']
    require(runs, 'Push this commit to develop for candidate verification first')
    run = runs[0]
    require(run['head_sha'] == sha and run['event'] == 'push' and run['head_branch'] == 'develop'
            and run['status'] == 'completed' and run['conclusion'] == 'success', 'Unverified candidate')
    jobs = api('actions/runs/' + str(run['id']) + '/jobs')['jobs']
    passed = {job['name'] for job in jobs if job['conclusion'] == 'success'}
    require({'checks', 'windows'} <= passed, 'Incomplete desktop candidate')
    if stable:
        require(api('commits/main')['sha'] == sha, 'Production must use the verified main commit')
    return run['id']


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


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('channel', choices=['pages','cloudbase','desktop'])
    args = parser.parse_args()
    sha = os.environ['GITHUB_SHA']
    preview = args.channel == 'desktop' and '-preview.' in os.environ['GITHUB_REF']
    print('Candidate run', candidate(sha, not preview), sha)
    if args.channel == 'desktop' and not preview:
        version = json.loads(Path('package.json').read_bytes())['version']
        for name in SITES:
            verify_site(name, version, os.environ[name.upper() + '_RELEASE'])
            print(name, 'matched candidate')
