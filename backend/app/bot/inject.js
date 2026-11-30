// Injected into the Google Meet page before it loads.
// 1) Captures every remote audio track (the other participants) and mixes them into 16 kHz PCM.
// 2) Reads Meet's live captions to learn who is speaking.
// Data is handed to the bot process through functions exposed by Playwright
// (window.__mcAudio / window.__mcCaptions), so no network access from the page is needed.
(() => {
  if (window.__mc) return
  const mc = (window.__mc = { ctx: null, mix: null, trackIds: new Set(), pending: [], sinks: [], started: false })

  // --- audio -------------------------------------------------------------------------------
  const addTrack = (track) => {
    if (!track || track.kind !== 'audio' || mc.trackIds.has(track.id)) return
    if (!mc.ctx) { mc.pending.push(track); return }
    mc.trackIds.add(track.id)
    try {
      const stream = new MediaStream([track])
      // Chrome only decodes a remote WebRTC track for Web Audio while a media element plays it. Meet
      // plays the call through its own elements in a normal browser but not always in the server's
      // Chrome, which then captured pure silence. A muted element keeps the bot itself silent.
      const sink = new Audio()
      sink.muted = true
      sink.srcObject = stream
      sink.play().catch(() => {})
      mc.sinks.push(sink)
      mc.ctx.createMediaStreamSource(stream).connect(mc.mix)
    } catch (e) { /* track ended */ }
  }

  const OrigPC = window.RTCPeerConnection
  if (OrigPC) {
    const Wrapped = function (...args) {
      const pc = new OrigPC(...args)
      pc.addEventListener('track', (e) => addTrack(e.track))
      return pc
    }
    Wrapped.prototype = OrigPC.prototype
    Object.setPrototypeOf(Wrapped, OrigPC)
    window.RTCPeerConnection = Wrapped
  }

  const scanMediaElements = () => {
    document.querySelectorAll('audio, video').forEach((el) => {
      const s = el.srcObject
      if (s && typeof s.getAudioTracks === 'function') s.getAudioTracks().forEach(addTrack)
    })
  }

  mc.start = () => {
    if (mc.started) return true
    mc.started = true
    const ctx = new AudioContext({ sampleRate: 16000 })
    mc.ctx = ctx
    mc.mix = ctx.createGain()
    // 2048 samples = 128 ms per chunk: close to the ~100 ms Deepgram suggests for low latency
    const proc = ctx.createScriptProcessor(2048, 1, 1)
    mc.mix.connect(proc)
    proc.connect(ctx.destination)
    proc.onaudioprocess = (e) => {
      const ch = e.inputBuffer.getChannelData(0)
      const bytes = new Uint8Array(ch.length * 2)
      const view = new DataView(bytes.buffer)
      for (let i = 0; i < ch.length; i++) {
        const s = Math.max(-1, Math.min(1, ch[i]))
        view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true)
      }
      e.outputBuffer.getChannelData(0).fill(0) // the bot itself stays silent
      let bin = ''
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000))
      if (window.__mcAudio) window.__mcAudio(btoa(bin))
    }
    ctx.resume()
    mc.pending.splice(0).forEach(addTrack)
    scanMediaElements()
    setInterval(scanMediaElements, 1000)
    return true
  }
  mc.trackCount = () => mc.trackIds.size

  // How many people are in the call, including the bot. Uses two independent signals and
  // returns the larger, so a Meet UI change to one of them doesn't make the bot leave early.
  mc.participantCount = () => {
    const tiles = new Set()
    document.querySelectorAll('[data-participant-id]').forEach((el) => tiles.add(el.getAttribute('data-participant-id')))
    let badge = 0
    document.querySelectorAll('button[aria-label], [role="button"][aria-label]').forEach((b) => {
      const label = b.getAttribute('aria-label') || ''
      if (!/people|participant|everyone|personnes|participants/i.test(label)) return
      const m = ((b.innerText || '') + ' ' + label).match(/\b(\d{1,3})\b/)
      if (m) badge = Math.max(badge, parseInt(m[1], 10))
    })
    return { tiles: tiles.size, badge }
  }

  // --- captions -----------------------------------------------------------------------------
  const captionRegion = () =>
    document.querySelector('[role="region"][aria-label*="aption" i]') ||
    document.querySelector('[aria-label*="aption" i][aria-live]')

  mc.diag = () => {
    const region = captionRegion()
    return {
      tracks: mc.trackIds.size,
      liveTracks: Array.from(document.querySelectorAll('audio, video')).filter((e) => e.srcObject).length,
      captionRegion: !!region,
      captionBlocks: region ? mc.readCaptions().length : 0,
      ctxState: mc.ctx ? mc.ctx.state : 'none',
    }
  }

  mc.readCaptions = () => {
    const region = captionRegion()
    if (!region) return []
    // Each caption block renders as "<speaker name>\n<spoken text>".
    let blocks = Array.from(region.children)
    if (blocks.length === 1 && blocks[0].children.length > 1) blocks = Array.from(blocks[0].children)
    const out = []
    for (const b of blocks) {
      const lines = (b.innerText || '').split('\n').map((l) => l.trim()).filter(Boolean)
      if (lines.length < 2) continue
      const name = lines[0]
      if (name.length > 60) continue
      out.push({ name, text: lines.slice(1).join(' ') })
    }
    return out
  }
  setInterval(() => {
    if (!mc.started || !window.__mcCaptions) return
    const c = mc.readCaptions()
    if (c.length) window.__mcCaptions(JSON.stringify(c))
  }, 700)
})()
