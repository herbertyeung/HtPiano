const params = new URLSearchParams(location.search)
const demoTitle = params.get('demo')
const filenames = new Map([['resplendent-bloom', 'Blossoming with Passion - Full Sing-Along']])
const filename = filenames.get(demoTitle)

if (filename) showSharedDemo(filename)

function showSharedDemo(filename) {
  const t = (zh,en) => params.get('lang')?.toLowerCase() === 'cn' ? zh : en
  const panel = document.createElement('aside')
  panel.id = 'sharedDemo'
  panel.setAttribute('aria-label', t('共享演奏','Shared performance'))
  panel.style.cssText = 'position:fixed;z-index:15;top:max(84px,13dvh);left:50%;transform:translateX(-50%);width:min(92vw,420px);padding:16px;box-sizing:border-box;border:1px solid #3b5368;border-radius:14px;text-align:center;color:#eef7ff;background:#101c2f;box-shadow:0 8px 28px #0006'

  const play = document.createElement('button')
  play.type = 'button'
  play.style.cssText = 'padding:10px 14px;border-radius:8px;font-size:1rem;color:#08191d;background:#77e1cb'
  play.textContent = t('播放《热烈盛开》','Play Blossoming with Passion')
  play.disabled = true

  const status = document.createElement('p')
  status.setAttribute('role', 'status')
  status.style.margin = '8px 0 0'
  status.textContent = t('正在准备演奏和曲谱…','Loading the performance and score…')
  panel.append(play, status)
  document.body.append(panel)

  const pianoReady = document.getElementById('try')
  const input = document.getElementById('file')
  const errors = document.getElementById('error')
  const state = new MutationObserver(update)
  state.observe(pianoReady, { attributes: true, attributeFilter: ['disabled'] })
  state.observe(errors, { attributes: true, attributeFilter: ['hidden'] })
  let files

  function update() {
    if (!errors.hidden) {
      play.disabled = true
      status.textContent = t('钢琴启动失败，请使用页面上的重试按钮。','Could not start the piano. Use the Retry button.')
      state.disconnect()
    } else if (files && !pianoReady.disabled) {
      play.disabled = false
      status.textContent = t('52 拍慢练 · 四拍预备 · 同时打开曲谱','52 BPM · Four-beat count-in · Includes sheet music')
      state.disconnect()
    }
  }

  async function load(extension, type) {
    const name = filename + extension
    const response = await fetch('/demos/' + encodeURIComponent(name), { signal: AbortSignal.timeout(15000) })
    if (!response.ok) throw Error('Demo resource unavailable')
    return new File([await response.blob()], name, { type })
  }

  play.onclick = () => {
    const transfer = new DataTransfer()
    for (const file of files) transfer.items.add(file)
    // Reuse the ordinary paired upload entry point and its format validation.
    input.files = transfer.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
    panel.remove()
  }

  Promise.all([load('.htkeys', 'application/octet-stream'), load('.musicxml', 'application/xml')])
    .then(pair => { files = pair; update() })
    .catch(() => {
      status.textContent = t('演奏或曲谱加载失败，请刷新重试。','Could not load the performance or score. Reload to try again.')
      state.disconnect()
    })
}
