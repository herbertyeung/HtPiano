const button=document.getElementById('pianistOpen')
const panel=document.getElementById('pianistPanel')
function toggle(open) {
  if (open && !panel.hasAttribute('src')) panel.src='/pianist.html'
  panel.hidden=!open
  button.setAttribute('aria-expanded',String(open))
  if (open) panel.focus()
  else button.focus({preventScroll:true})
}
button.onclick=()=>toggle(panel.hidden)
panel.addEventListener('pianist-close',()=>toggle(false))
if (location.hash==='#pianist') toggle(true)
