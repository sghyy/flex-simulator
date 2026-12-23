"""Exercise release gates offline without deployment credentials."""
import unittest
from promotion import candidate, previous_desktop, release_notes, verify_site


class Promotion(unittest.TestCase):
    def test_independent_candidates(self):
        sha = 'a'*40
        run = dict(id=1, head_sha=sha, head_branch='develop', status='completed', conclusion='success')
        jobs = []

        def job(name, *steps):
            return dict(name=name, conclusion='success',
                        steps=[dict(name=s, conclusion='success') for s in steps])

        def api(route):
            if route == 'commits/main':
                self.assertNotEqual(channel, 'desktop')
                return {'sha': main}
            if route.endswith('/jobs'):
                return {'jobs': jobs}
            self.assertIn('event=' + event, route)
            return {'workflow_runs': [run]}

        for channel in ('pages', 'cloudbase', 'desktop'):
            desktop = channel == 'desktop'
            event = 'workflow_dispatch' if desktop else 'push'
            path = '.github/workflows/' + ('desktop.yml' if desktop else 'web.yml')
            run.update(event=event, path=path)
            main = 'b'*40 if desktop else sha
            jobs = [job('checks', 'Test desktop update UI')]
            if desktop:
                jobs[0] = job('checks', 'Test desktop update UI', 'Verify desktop baseline and cumulative notes')
                with self.assertRaises(ValueError):
                    candidate(sha, channel, api)
                jobs.append(job('windows', 'Exercise interactive MSI error cancellation',
                                'Check previous releases, blocked upgrade and rollback',
                                'Verify localized wizard controls', 'Install, compare, launch and uninstall'))
            else:
                jobs[0] = job('checks', 'Test desktop update UI', 'Exercise English site',
                              'Exercise Chinese site', 'Record candidate website fingerprints')
            self.assertEqual(candidate(sha, channel, api), 1)
            for key, value in [('event','schedule'), ('head_sha','c'*40), ('head_branch','main'),
                               ('conclusion','failure'), ('path','another.yml')]:
                old = run[key]
                run[key] = value
                with self.assertRaises(ValueError):
                    candidate(sha, channel, api)
                run[key] = old
            jobs[-1]['steps'][-1]['conclusion'] = 'skipped'
            with self.assertRaises(ValueError):
                candidate(sha, channel, api)
            jobs[-1]['steps'][-1]['conclusion'] = 'success'
            if not desktop:
                main = 'c'*40
                with self.assertRaises(ValueError):
                    candidate(sha, channel, api)

    def test_skipping_web_versions(self):
        text = '# Releases\n## 1.1.0\nPlayer\n## 1.0.10\nWeb\n## 1.0.9\nUI\n## 1.0.1\nOld\n'
        self.assertEqual(release_notes(text,'1.1.0','1.0.1'),
                         '## 1.1.0\nPlayer\n## 1.0.10\nWeb\n## 1.0.9\nUI\n\n')
        for current, previous in [('1.1.0','1.1.0'), ('1.1.0','1.0.8'), ('1.0.9','1.0.1')]:
            with self.assertRaises(ValueError):
                release_notes(text, current, previous)
        for bad in ('1.0.10','1.0.11','1.0.09'):
            with self.assertRaises(ValueError):
                release_notes(text.replace('1.0.9',bad),'1.1.0','1.0.1')

    def test_latest_msi(self):
        pins = {v:'a'*64 for v in ('0.32.1','1.0.0','1.0.1')}
        asset = dict(name='Flex-Simulator-1.0.1-windows-x64.msi', state='uploaded', digest='sha256:'+'a'*64)
        release = dict(tag_name='desktop-v1.0.1', draft=False, prerelease=False, assets=[asset])
        self.assertEqual(previous_desktop(release, pins),'1.0.1')
        for change in (dict(tag_name='desktop-v1.0.2'), dict(prerelease=True), dict(draft=True),
                       dict(assets=[]), dict(assets=[dict(asset,digest='sha256:'+'b'*64)])):
            with self.assertRaises(ValueError):
                previous_desktop({**release, **change}, pins)

    def test_live_channels(self):
        release = 'a'*20
        html = '<html lang="zh-CN"> v1.0.0 "entry":"/assets/index-a.js","release":"' + release + '"'
        worker = 'const RELEASE = "' + release + '"\nconst FILES = ["assets/index-a.js"]'
        def fetch(url):
            return worker if 'sw.js?' in url else html
        verify_site('cloudbase','1.0.0',release,fetch)
        for args in [('pages','1.0.0',release),('cloudbase','1.0.1',release),('cloudbase','1.0.0','b'*20)]:
            with self.assertRaises(ValueError):
                verify_site(*args,fetch)
        worker = ''
        with self.assertRaises(ValueError):
            verify_site('cloudbase','1.0.0',release,fetch)


if __name__ == '__main__':
    unittest.main()
