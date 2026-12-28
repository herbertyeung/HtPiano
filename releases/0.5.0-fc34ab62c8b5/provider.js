export function isSolChat(base,model) {
  return base?.replace(/\/$/,'')==='https://api.openai.com/v1' &&
    /^gpt-5\.6(?:-sol)?(?:-\d{4}-\d{2}-\d{2})?$/.test(model)
}

// Sol's default effort can conflict with function tools in Chat Completions.
// Apply the same wire format to the settings check and live tool turns.
export function chatBody(base,body) {
  if(isSolChat(base,body.model) && body.tools?.some(t=>t.type==='function'))
    body.reasoning_effort??='none'
  return JSON.stringify(body)
}

// Learn capabilities only from actual calls. Never replay a failed turn.
export function providerSession(base) {
  const features={
    tools:'unknown',vision:'unknown',streamSupport:'unknown',lastTransport:'unknown',
    // Preserve the existing settings label without using it for negotiation.
    get stream(){
      if(this.streamSupport==='unsupported')return 'unsupported'
      return this.lastTransport==='json'?'buffered':this.lastTransport==='sse'?'observed':'unknown'
    },
  }
  async function send(fetchModel,options) {
    const body=JSON.parse(options.body)
    const image=body.messages.some(m=>Array.isArray(m.content)&&m.content.some(p=>p.type==='image_url'))
    if (image && features.vision==='unsupported') throw Error('This provider cannot read images. Use imported notation.')
    if (features.tools==='unsupported' && body.tools?.length) {
      delete body.tools
      delete body.tool_choice
      if (body.messages[0]?.role==='system') body.messages[0].content=
        'You are a text-only piano tutor. Explain in the visitor’s language. No app tools are available. Never claim playback or access to files, results or credentials.'
    }
    if (features.streamSupport==='unsupported') body.stream=false
    const response=await fetchModel({...options,body:chatBody(base,body)})
    if (!response.ok) {
      if ([400,415,422].includes(response.status)) {
        const error=(await response.clone().text()).slice(0,1500)
        if (/unsupported|not support|not available|unknown parameter/i.test(error)) {
          if (image && /image|vision/i.test(error)) features.vision='unsupported'
          else if (body.tools?.length && /tools?|function.call/i.test(error) && !/reasoning_effort/i.test(error)) features.tools='unsupported'
          else if (body.stream && /stream/i.test(error)) features.streamSupport='unsupported'
        }
      }
      return response
    }
    const type=response.headers.get('content-type')||''
    if (type.includes('text/event-stream')) {
      features.lastTransport='sse'
      if (body.stream && features.streamSupport!=='unsupported') features.streamSupport='supported'
      return response
    }
    if (!type.includes('application/json')) throw Error('Expected a chat completion or event stream.')
    const data=await response.json(),choice=data?.choices?.[0],message=choice?.message
    if (!message || (typeof message.content!=='string' && !Array.isArray(message.tool_calls)))
      throw Error('Invalid chat completion.')
    if (message.tool_calls && (!Array.isArray(message.tool_calls)||message.tool_calls.some(t=>
        !t?.id || typeof t.function?.name!=='string'||typeof t.function.arguments!=='string')))
      throw Error('Invalid tool call.')
    features.lastTransport='json'
    const chunk={model:data.model,usage:data.usage,choices:[{index:0,delta:message,finish_reason:choice.finish_reason}]}
    return new Response('data: '+JSON.stringify(chunk)+'\n\ndata: [DONE]\n\n',{headers:{'Content-Type':'text/event-stream'}})
  }
  return {features,send}
}

export function boundHistory(history) {
  let chars=0,start=history.length
  // Keep complete user/assistant pairs. Tool results from the current turn
  // belong to the runner, not to the persistent conversation.
  while (start>=2 && history.length-start<10) {
    const user=history[start-2],reply=history[start-1]
    if (user.role!=='user'||reply.role!=='assistant'||typeof user.content!=='string'||typeof reply.content!=='string') break
    chars+=user.content.length+reply.content.length
    if (chars>6000) break
    start-=2
  }
  if (start) history.splice(0,start)
}
