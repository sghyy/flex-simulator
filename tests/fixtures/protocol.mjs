// Synthetic UI fixture. It never ships in the app or supplies a device motion.
export const source = {
  id: 'panel-regression',
  title: 'Status indicator',
  author: 'Test fixture',
  api: '2.31',
  description: 'UI event and timer checks',
  parameters: [
    { key: 'light', name: 'Light', description: 'Indicator state', default: true },
    { key: 'duration', name: 'Duration', description: 'Virtual seconds', default: 180, min: 1, max: 300 },
  ],
  analyze({ light, duration }) {
    return {
      analysisId: JSON.stringify([light, duration]),
      layout: { C1: 'shaker' },
      steps: [
        { label: 'Indicator', request: { key: 'lamp', commandType: 'setRailLights', params: { on: light } } },
        { label: 'Timer', request: { key: 'clock', commandType: 'waitForDuration', params: { seconds: duration } } },
        { label: 'Continue', request: { key: 'prompt', commandType: 'waitForResume', params: { message: 'Confirm indicator' } } },
      ],
    }
  },
}
