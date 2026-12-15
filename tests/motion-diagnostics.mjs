// Optional capture in the dev viewer. Track actual solved bones, not IK requests.
export function motionDiagnostics(hands, previous, ms) {
  const frame = hands.clearance
  if (!frame || !hands.pose) return
  // Use the simulation clock. Readbacks can lag by several RAF intervals.
  ms = frame.time ?? ms
  const degrees = 180 / Math.PI
  const dt = previous ? ms - previous.ms : 0
  const arms = hands.arms.map(({ shoulder, elbow, wrist, rotation }, i) => {
    const upper = elbow.clone().sub(shoulder)
    const lower = wrist.clone().sub(elbow)
    const palm = wrist.clone().set(0, 0, -1).applyQuaternion(rotation)
    const lengthError = Math.max(Math.abs(upper.length() - 0.3 * hands.pose.scale),
      Math.abs(lower.length() - 0.26 * hands.pose.scale))
    const turn = previous?.arms[i] && dt > 0 && dt <= 100
      ? rotation.angleTo(rotation.clone().fromArray(previous.arms[i].orientation)) * degrees : 0
    return {
      ...frame.arms[i],
      orientation: rotation.toArray(),
      elbowFlexDeg: upper.angleTo(lower) * degrees,
      wristBendDeg: lower.angleTo(palm) * degrees,
      boneErrorMm: lengthError * 1000,
      deltaDeg: turn,
    }
  })
  return { frame: frame.frame, ms, dt, arms }
}
