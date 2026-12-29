// BYOK works in the piano's own panel. Only the verified host account can
// supply a preferences capability or change recording and library rights.
export const canUsePianist=panel=>panel?.id==='pianistPanel' &&
  panel.ownerDocument.getElementById('pianistPanel')===panel &&
  panel.ownerDocument.defaultView===window.top
