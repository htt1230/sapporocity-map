// The T junction record confirms vehicle signals and overhead lines.
// Mast coordinates, signal type, timing and the continuation of the pole line
// on either side of the junction are modeled estimates.
export const junctionSignals = [
  { mast: [15.2, -323.45], approach: 'west', span: 5.95, phase: 1 },
  { mast: [-13.6, -303.25], approach: 'east', span: 5.2, phase: 1 },
  { mast: [-5.1, -323.5], approach: 'south', span: 3.0, phase: 0 },
]

// [distance from the corresponding junction cut, inset from back of sidewalk,
// transformer side(s)]. These individually modeled nodes anchor the continuation.
export const vergePoles = {
  west: [[25.8, 0.55, []], [61.4, 0.68, [-1]], [99.1, 0.49, []]],
  east: [[27.4, 0.61, [1]], [65.8, 0.46, []], [103.2, 0.62, []]],
}

// Unsurveyed portions use representative spans and no assumed transformers.
// Distances follow the same centerline as the road model. The west bridge
// exclusion covers the approximate bridge and its approaches, where the
// roadside route of the overhead lines is unknown.
export const vergeContinuation = {
  west: { span: 39, sidewalkInset: 0.55, vergeSetback: 1.6, endClearance: 7, gaps: [[1765, 1885]] },
  east: { span: 36, sidewalkInset: 0.55, vergeSetback: 1.6, endClearance: 7, gaps: [] },
}

export function planVergePoles({ length, branches, missing }, side) {
  const { span, sidewalkInset, vergeSetback, endClearance, gaps } = vergeContinuation[side]
  const existing = vergePoles[side].filter(([s]) => s < length)
  const anchor = existing.at(-1)?.[0] ?? 0
  const finish = length - endClearance
  const breaks = [
    ...gaps,
    ...branches.filter(({ side }) => side === 0).map(({ a, b }) => [a - 5, b + 5]),
    ...missing.flatMap(([a, b]) => [[a - 2, a + 2], [b - 2, b + 2]]),
  ].sort(([a], [b]) => a - b)

  const poles = existing.map(([s, inset, transformers]) => ({ s, inset, transformers, connect: true }))
  let start = anchor
  function fillUntil(end, connectToPrevious) {
    const distance = end - start
    if (distance < 8) return
    const count = Math.max(1, Math.round(distance / span))
    for (let i = connectToPrevious ? 1 : 0; i <= count; i++) {
      const s = start + distance * i / count
      const noSidewalk = missing.some(([a, b]) => s > a && s < b)
      poles.push({ s, inset: noSidewalk ? -vergeSetback : sidewalkInset, transformers: [],
        connect: connectToPrevious || i > 0 })
    }
  }
  for (const [a, b] of breaks) {
    if (b <= start) continue
    fillUntil(Math.min(a, finish), start === anchor)
    start = b
    if (start >= finish) break
  }
  fillUntil(finish, start === anchor)
  return poles
}
