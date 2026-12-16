const icon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 18H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-8l-5 4zM8 9h8M8 13h5"/></svg>'
const endpoint=document.querySelector('meta[name="feedback-url"]')?.content
const dialog = document.createElement('dialog')
dialog.id='feedbackDialog'
dialog.setAttribute('aria-labelledby','feedbackTitle')
dialog.innerHTML=`<form>
  <h2><span id="feedbackTitle"></span><button type="button" class="dismiss">×</button></h2>
  <fieldset>
    <div class="rating">
      <div class="ratingTitle"><span id="ratingLabel"></span><output aria-live="polite"></output><button type="button" class="clearRating" hidden>×</button></div>
      <div class="stars" role="radiogroup" aria-labelledby="ratingLabel"></div>
    </div>
    <div class="categoryLabel"></div>
    <div class="kinds">
      <label><input type="radio" name="category" value="bug" checked><span></span></label>
      <label><input type="radio" name="category" value="feature"><span></span></label>
      <label><input type="radio" name="category" value="other"><span></span></label>
    </div>
    <label><span></span><textarea name="message" required maxlength="2000" rows="5" autofocus></textarea></label>
    <label><span></span><input name="email" type="email" autocomplete="email" maxlength="254" placeholder="you@example.com"></label>
    <small></small>
    <button class="send" type="submit"></button>
  </fieldset>
  <p role="status" hidden></p>
</form>`
document.body.append(dialog)
const form=dialog.querySelector('form')
const fields=form.querySelector('fieldset')
const status=form.querySelector('p')
const categories=[...form.querySelectorAll('.kinds span')]
const english=()=>document.documentElement.lang==='en'
const text=(zh,en)=>english()?en:zh
const stars=form.querySelector('.stars')
const clearRating=form.querySelector('.clearRating')
const inputs=Array.from({length:5},(_,i)=>{
  const label=document.createElement('label')
  label.innerHTML='<input type="radio" name="rating" value="'+(i+1)+'"><svg viewBox="0 0 36 36" aria-hidden="true"><path d="M18 3 Q19 3 19.6 4.5L23 12 31.5 13Q34 13.4 32 15.6L26 22 27.5 30Q28 33 25.5 31.7L18 27.7 10.5 31.7Q8 33 8.5 30L10 22 4 15.6Q2 13.4 4.5 13L13 12 16.4 4.5Q17 3 18 3Z"/><path class="facet" d="M18 5L18 19 6 14.5 14.4 13.5Z"/></svg>'
  stars.append(label)
  const input=label.firstElementChild
  label.onpointerenter=e=>{
    if (e.pointerType!=='mouse' || fields.disabled) return
    paint(i+1)
    celebrate(i+1,true)
  }
  input.onclick=()=>{paint(i+1);celebrate(i+1)}
  return input
})
function paint(score=Number(form.elements.rating.value)) {
  inputs.forEach((input,i)=>input.parentElement.classList.toggle('lit',i<score))
  form.querySelector('output').textContent=score ? score+' / 5' : ''
  clearRating.hidden=!form.elements.rating.value
}
function stopStars() {
  for (const star of inputs) star.nextElementSibling.getAnimations().forEach(a=>a.cancel())
  stars.querySelectorAll('.mote').forEach(el=>el.remove())
}
function celebrate(score,preview=false) {
  stopStars()
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  for(let i=0;i<score;i++){
    // Start at the pointer for hover, then ripple back across the lit stars.
    const delay=preview ? (score-1-i)*48 : i*58
    const label=inputs[i].parentElement
    label.lastElementChild.animate([
      {transform:'scale(.74) rotate(-14deg)'},
      {transform:'translateY(-4px) scale(1.24) rotate(6deg)',offset:.4},
      {transform:'scale(1)'}
    ],{delay,duration:380,easing:'ease-out'})
    const count=score===5?8:score
    for(let j=0;j<count;j++){
      const spark=document.createElement('span')
      spark.className='mote'
      spark.ariaHidden='true'
      spark.textContent=score>=3 && j===0 ? (i%2?'♫':'♪') : j%2?'✧':'✦'
      const a=(j/count)*Math.PI*2+i*.6
      const radius=18+score*4+(j%3)*3
      label.append(spark)
      const burst=spark.animate([
        {transform:'scale(.25)',opacity:0},
        {opacity:1,offset:.22},
        {transform:'translate('+Math.sin(a)*radius+'px,'+(-Math.cos(a)*radius-9)+'px) scale(.8) rotate(24deg)',opacity:0}
      ],{delay:delay+60,duration:350+score*80,easing:'cubic-bezier(.2,.6,.3,1)'})
      burst.onfinish=()=>spark.remove()
    }
  }
  if (score===5) {
    const wave=document.createElement('span')
    wave.className='mote wave'
    wave.ariaHidden='true'
    stars.append(wave)
    wave.animate([{opacity:.9,transform:'scale(.25)'},{opacity:0,transform:'scale(1.08)'}],
      {delay:160,duration:750,easing:'ease-out'}).onfinish=()=>wave.remove()
  }
}
stars.onpointerleave=e=>{
  if (e.pointerType!=='mouse') return
  if (stars.querySelectorAll('.lit').length!==Number(form.elements.rating.value)) stopStars()
  paint()
}
clearRating.onclick=()=>{
  stopStars()
  inputs.forEach(input=>input.checked=false)
  paint()
  inputs[0].focus()
}
const openers=[]
function localize() {
  for (const button of openers) button.lastElementChild.textContent=text('反馈','Feedback')
  form.querySelector('h2 span').textContent=text('反馈与建议','Feedback')
  form.querySelector('.dismiss').ariaLabel=text('关闭','Close')
  form.querySelector('#ratingLabel').textContent=text('给 HtPiano 评分（选填）','Rate HtPiano (optional)')
  inputs.forEach((input,i)=>input.ariaLabel=text((i+1)+' 星',(i+1)+(i?' stars':' star')))
  clearRating.ariaLabel=text('清除评分','Clear rating')
  form.querySelector('.categoryLabel').textContent=text('分类','Category')
  const names=english()?['Bug','Feature request','Other']:['Bug','功能需求','其它']
  categories.forEach((label,i)=>label.textContent=names[i])
  const labels=form.querySelectorAll('fieldset > label span')
  labels[0].textContent=text('反馈内容','Message')
  labels[1].textContent=text('联系邮箱（选填）','Email (optional)')
  form.elements.message.placeholder=text('遇到了什么问题，或希望增加什么功能？','What happened, or what would you like to see?')
  form.querySelector('small').textContent=endpoint
    ? text('反馈将私下发送给开发者。邮箱仅用于回复。请勿填写密码或其他敏感信息。','Your feedback goes privately to the developer. Email is optional and only used for replies. Please leave out sensitive information.')
    : text('反馈保存在本机。邮箱仅用于回复，不会加入 Issue 草稿。','Feedback stays on this computer. Email is only used for replies.')
  form.querySelector('.send').textContent=text('提交反馈','Send feedback')
}
function addButton(parent,before) {
  const button=document.createElement('button')
  button.className='feedbackOpen'
  button.innerHTML=icon+'<span></span>'
  button.setAttribute('aria-haspopup','dialog')
  button.onclick=()=>{
    if (document.body.classList.contains('touch')) document.querySelector('#touchMenu [data-close]').click()
    dialog.showModal()
    if (!fields.disabled) form.querySelector('.dismiss').focus({preventScroll:true})
  }
  parent.insertBefore(button,before)
  openers.push(button)
}
addButton(document.querySelector('footer'),null)
const heading=document.querySelector('#touchMenu h2')
addButton(heading,heading.lastElementChild)
localize()
new MutationObserver(localize).observe(document.documentElement,{attributes:true,attributeFilter:['lang']})
dialog.onkeydown=e=>e.stopPropagation()
form.querySelector('.dismiss').onclick=()=>dialog.close()
dialog.oncancel=e=>{ if (fields.disabled) e.preventDefault() }
form.elements.message.oninput=()=>form.elements.message.setCustomValidity('')
form.onsubmit=async e=>{
  e.preventDefault()
  const data=Object.fromEntries(new FormData(form))
  if (data.rating) data.rating=Number(data.rating)
  if (!data.message.trim()) {
    form.elements.message.setCustomValidity(text('请填写反馈内容','Enter a message'))
    return form.reportValidity()
  }
  status.hidden=true
  fields.disabled=true
  const close=form.querySelector('.dismiss')
  close.disabled=true
  try {
    const headers={'Content-Type':'application/json'}
    if (endpoint) headers.apikey=document.querySelector('meta[name="feedback-key"]').content
    const result=await fetch(endpoint||'/api/feedback',{method:'POST',headers,body:JSON.stringify(data),
      credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15000)})
    if (result.status===429) {
      status.textContent=text('提交过于频繁，请稍后再试。','Too many submissions. Please try again later.')
      return
    }
    if (!result.ok || (endpoint && await result.json()!==true)) throw Error()
    status.textContent=endpoint ? text('收到反馈，谢谢你！','Thanks for your feedback!') : text('谢谢！反馈已保存到本机。','Thank you! Feedback saved locally.')
    form.reset()
    stopStars()
    paint()
    fields.hidden=true
  } catch {
    status.textContent=text('保存失败，请检查内容并重试。','Could not save. Check your message and retry.')
  } finally {
    status.hidden=false
    fields.disabled=false
    close.disabled=false
    if (fields.hidden) close.focus()
  }
}
dialog.onclose=()=>{stopStars();paint();status.hidden=true;fields.hidden=false}
