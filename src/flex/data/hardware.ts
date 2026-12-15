import mounts from '../../../data/kinematics/anchors.json' with { type: 'json' }
import layout from '../../../data/assembly/fixtures.json' with { type: 'json' }
import legacy from './hardware.json' with { type: 'json' }
import baseline from '../baseline.json' with { type: 'json' }

// Only the original rack catalogue is still interpreted by the 0.6 loader.
// Its mounts and fixtures remain independent reference values in migration tests.
export default {
  robotSoftware: baseline.robotSoftwareVersion,
  mounts: mounts.mounts,
  fixtures: layout.fixtures,
  adapterMm: legacy.adapterMm,
  lidMm: legacy.lidMm,
  overAdapterMm: legacy.overAdapterMm,
  seatsMm: legacy.seatsMm,
  variants: legacy.variants,
}
