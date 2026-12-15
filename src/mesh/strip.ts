/**
 * A triangle strip as a list: `ExpandTristrip` (`Deformable2`, `0x65f7d70`) and `ConvertStripToList`
 * (`RendComp`, `0x6c29090`) alike. What has no area goes.
 */
export const expandStrip = (indices: ArrayLike<number>): number[] => {
  const out: number[] = []

  for (let at = 0; at + 2 < indices.length; at++) {
    const [a, b, c] = [indices[at]!, indices[at + 1]!, indices[at + 2]!]
    if (a === b || b === c || a === c) continue

    // A strip's winding alternates, so odd triangles swap their last two to stay one way.
    if (at % 2 === 0) out.push(a, b, c)
    else out.push(a, c, b)
  }

  return out
}
