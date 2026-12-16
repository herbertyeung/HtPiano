const icon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 18H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-8l-5 4zM8 9h8M8 13h5"/></svg>'
const endpoint=document.querySelector('meta[name="feedback-url"]')?.content
const dialog = document.createElement('dialog')
dialog.id='feedbackDialog'
dialog.setAttribute('aria-labelledby','feedbackTitle')
dialog.innerHTML=`<form>
  <h2><span id="feedbackTitle"></span><button type="button" class="dismiss">×</button></h2>
  <fieldset>
    <legend></legend>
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
const openers=[]
function localize() {
  for (const button of openers) button.lastElementChild.textContent=text('反馈','Feedback')
  form.querySelector('h2 span').textContent=text('反馈与建议','Feedback')
  form.querySelector('.dismiss').ariaLabel=text('关闭','Close')
  form.querySelector('legend').textContent=text('分类','Category')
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
    if (!fields.disabled) form.elements.message.focus()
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
dialog.onclose=()=>{status.hidden=true;fields.hidden=false}
