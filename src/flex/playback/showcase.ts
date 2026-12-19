// A small exhibition recording, created for this application. The prop is a
// solid display panel without wells. This file never interfaces with a robot.
export const showcase = {
  id: 'showcase',
  filename: 'Flex-Showcase.json',
  source: {
    robotType: 'Flex',
    metadata: {
      protocolName: 'Flex · Motion Showcase',
      author: 'Flex Simulator',
      description: 'Light and motion study · 灯光与空件展示',
    },
    commands: [
      {
        commandType: 'loadLabware',
        params: { loadName: 'display-panel', location: { slotName: 'D2' } },
        result: { labwareId: 'panel', definition: {
          metadata: { displayName: 'Display panel · 展示件' },
          dimensions: { xDimension: 124, yDimension: 82, zDimension: 12 },
        } },
      },
      { commandType: 'setRailLights', params: { on: false } },
      { commandType: 'waitForDuration', params: { seconds: 0.8 } },
      { commandType: 'setRailLights', params: { on: true } },
      { commandType: 'waitForResume', params: { message: 'Showcase · 展示' } },
      { commandType: 'moveLabware', params: {
        strategy: 'usingGripper', labwareId: 'panel', newLocation: { slotName: 'B2' },
      } },
      { commandType: 'waitForDuration', params: { seconds: 1.5 } },
    ].map((command, i) => ({ id: 'showcase-' + i, status: 'succeeded', result: {}, ...command })),
  },
}
