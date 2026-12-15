// Animation tuning in metres per footfall. Accumulate fractions of a step
// so pressing Shift does not jump to a different point in the gait.
export const stepMetres = (fast: boolean) => fast ? 0.69 : 0.615
