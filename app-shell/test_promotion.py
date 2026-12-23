"""Exercise release gates offline without any deployment credentials."""
import unittest
from promotion import candidate, verify_site


class Promotion(unittest.TestCase):
    def test_same_revision(self):
        sha = 'a'*40
        run = dict(id=1, head_sha=sha, head_branch='develop', event='push', status='completed', conclusion='success')
        jobs = [dict(name=name,conclusion='success') for name in ['windows','checks']]
        def api(route):
            if route == 'commits/main':
                return {'sha': 'b'*40}
            if route.endswith('/jobs'):
                return {'jobs':jobs}
            return {'workflow_runs':[run]}
        self.assertEqual(candidate(sha, False, api), 1)
        with self.assertRaises(ValueError):
            candidate(sha, True, api)
        for key, value in [('event','workflow_dispatch'),('head_sha','c'*40),('conclusion','failure')]:
            old = run[key]
            run[key] = value
            with self.assertRaises(ValueError):
                candidate(sha, False, api)
            run[key] = old
        jobs.pop()
        with self.assertRaises(ValueError):
            candidate(sha, False, api)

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
