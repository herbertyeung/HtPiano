export function centeredScoreTop(paper             , target         , force = false) {
  const area = paper.getBoundingClientRect()
  const height = paper.clientHeight
  if (!height || paper.scrollHeight <= height) return paper.scrollTop
  const offset = target.top + target.height / 2 - area.top - paper.clientTop
  // Allow small changes within the current system without moving the score.
  if (!force && offset >= height * .35 && offset <= height * .60) return paper.scrollTop
  return Math.min(paper.scrollHeight - height, Math.max(0, paper.scrollTop + offset - height / 2))
}

export function followScoreTarget(paper             , target         ) {
  const area = paper.getBoundingClientRect()
  const rect = target.getBoundingClientRect()
  if (!rect.width || !rect.height) return
  // Follow the lead staff of the active system. Bass and metronome hits
  // within that system should not pull the viewport away from the melody.
  const staff = target.closest('.osmd-staffline')
  const system = staff?.id.match(/^(osmd-staffline\d+)-\d+$/)?.[1]
  const lead = system && paper.querySelector('#' + system + '-0')
  const top = centeredScoreTop(paper, lead ? lead.getBoundingClientRect() : rect)
  let left = paper.scrollLeft
  const viewportLeft = area.left + paper.clientLeft
  const viewportRight = viewportLeft + paper.clientWidth
  if (rect.left < viewportLeft) left += rect.left - viewportLeft
  else if (rect.right > viewportRight) left += rect.right - viewportRight
  if (top !== paper.scrollTop || left !== paper.scrollLeft) paper.scrollTo({ top, left, behavior:'instant' })
}
