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
  const anchor = lead ? lead.getBoundingClientRect() : rect
  const sheet = paper.firstElementChild                      
  if (lead && sheet?.style && paper.scrollHeight > paper.clientHeight) {
    // Give the final system enough room to reach the same reading line.
    // The space belongs to this sheet and disappears when it is replaced.
    const desired = paper.scrollTop + anchor.top + anchor.height / 2 - area.top - paper.clientTop - paper.clientHeight / 2
    const extra = Math.ceil(desired - (paper.scrollHeight - paper.clientHeight))
    if (extra > 0) {
      const zoom = sheet.offsetWidth ? sheet.getBoundingClientRect().width / sheet.offsetWidth : 1
      sheet.style.marginBottom = (Number.parseFloat(sheet.style.marginBottom || '0') + Math.ceil(extra / zoom)) + 'px'
    }
  }
  const top = centeredScoreTop(paper,anchor)
  let left = paper.scrollLeft
  const viewportLeft = area.left + paper.clientLeft
  const viewportRight = viewportLeft + paper.clientWidth
  if (rect.left < viewportLeft) left += rect.left - viewportLeft
  else if (rect.right > viewportRight) left += rect.right - viewportRight
  if (top !== paper.scrollTop || left !== paper.scrollLeft) paper.scrollTo({ top, left, behavior:'instant' })
}
