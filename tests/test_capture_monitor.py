import json
import tempfile
import time
import unittest
from pathlib import Path

from websockets.sync.client import connect
from tools.pov.capture_monitor import CaptureMonitor


class CaptureMonitorTests(unittest.TestCase):
    def completed(self):
        return [
            dict(type='started', player=0, steamid='76561198185762128',
                 observedSteamid='76561198185762128', mode=2, tick=1300),
            dict(type='finished', player=0, steamid='76561198185762128', reason='round_end', tick=1428),
            dict(type='done'),
        ]

    def test_accepts_only_verified_first_person_identity(self):
        with tempfile.TemporaryDirectory() as root:
            monitor = CaptureMonitor(root)
            monitor.events = self.completed()
            monitor.validate([dict(steamid='76561198185762128')], 1300, 1428)
            for key, wrong in [('mode', 3), ('observedSteamid', 'wrong')]:
                monitor.events = self.completed()
                monitor.events[0][key] = wrong
                with self.assertRaises(RuntimeError):
                    monitor.validate([dict(steamid='76561198185762128')], 1300, 1428)

    def test_refuses_partial_output_and_lost_camera(self):
        with tempfile.TemporaryDirectory() as root:
            monitor = CaptureMonitor(root)
            monitor.events = self.completed()[:-1]
            with self.assertRaisesRegex(RuntimeError, 'completion'):
                monitor.validate([dict(steamid='76561198185762128')], 1300, 1428)
            monitor.events = self.completed() + [dict(type='error', reason='POV changed')]
            with self.assertRaisesRegex(RuntimeError, 'POV changed'):
                monitor.validate([dict(steamid='76561198185762128')], 1300, 1428)

    def test_loopback_transport_writes_provenance(self):
        with tempfile.TemporaryDirectory() as root:
            with CaptureMonitor(root) as monitor:
                with connect(monitor.url) as client:
                    for event in self.completed():
                        client.send(json.dumps(event))
                deadline = time.monotonic() + 2
                while len(monitor.events) < 3 and time.monotonic() < deadline:
                    time.sleep(.01)
                monitor.validate([dict(steamid='76561198185762128')], 1300, 1428)
            lines = (Path(root) / 'capture-events.jsonl').read_text().splitlines()
            self.assertEqual(len(lines), 3)

    def test_individual_death_boundary_requires_verified_camera_and_complete_tail(self):
        with tempfile.TemporaryDirectory() as root:
            monitor = CaptureMonitor(root)
            player = dict(steamid='76561198185762128', deathTick=1350, captureEndTick=1382)
            events = self.completed()
            events[1].update(tick=1382, reason='death')
            events.insert(1, dict(type='death_camera', player=0, steamid=player['steamid'], tick=1350))
            monitor.events = events
            monitor.validate([player], 1300, 1428)
            for bad in [events[:1] + events[2:],
                        [dict(e, tick=1370) if e['type']=='finished' else e for e in events],
                        [dict(e, tick=1340) if e['type']=='death_camera' else e for e in events]]:
                monitor.events = bad
                with self.assertRaisesRegex(RuntimeError, 'interval'):
                    monitor.validate([player], 1300, 1428)

    def test_mixed_short_and_full_clips_validate_against_their_own_end(self):
        with tempfile.TemporaryDirectory() as root:
            monitor = CaptureMonitor(root)
            short = dict(steamid='76561198185762128', deathTick=1350, captureEndTick=1382)
            survivor = dict(steamid='76561198185762129', captureEndTick=1428)
            events = self.completed()
            events[1].update(tick=1382, reason='death')
            events.insert(1, dict(type='death_camera', player=0, steamid=short['steamid'], tick=1350))
            events.extend([dict(type='started', player=1, steamid=survivor['steamid'], observedSteamid=survivor['steamid'], mode=2, tick=1300),
                           dict(type='finished', player=1, steamid=survivor['steamid'], reason='round_end', tick=1428)])
            monitor.events = events
            monitor.validate([short, survivor], 1300, 1428)

    def test_refuses_death_truncation_wrong_end_identity_and_shifted_interval(self):
        with tempfile.TemporaryDirectory() as root:
            monitor = CaptureMonitor(root)
            for event_index, key, wrong in [(1, 'reason', 'death'), (1, 'tick', 1390),
                                             (1, 'steamid', 'wrong'), (0, 'tick', 1320)]:
                monitor.events = self.completed()
                monitor.events[event_index][key] = wrong
                with self.assertRaisesRegex(RuntimeError, 'interval'):
                    monitor.validate([dict(steamid='76561198185762128')], 1300, 1428)


if __name__ == '__main__':
    unittest.main()
