/** Pure helpers + LAN client for 老爱桌面 Speaker APK (:8876). No DSH imports. */

export const DEFAULT_SPEAKER_APK_PORT = 8876
export const DEFAULT_SPEAKER_APK_BASE_URL = 'http://127.0.0.1:8876'

const SPEAKER_ORB_STATES = new Set(['idle', 'listening', 'thinking', 'speaking', 'error'])

const EMOTION_RULES = [
  ['happy', ['哈哈', '太好了', '开心', '棒', '好的']],
  ['sad', ['抱歉', '难过', '可惜', '失败']],
  ['thinking', ['思考', '让我想想', '分析', '正在']],
  ['listening', ['请问', '你说', '我在听']],
]

export function normalizeSpeakerApkUrl(speakerUrl, { defaultPort = DEFAULT_SPEAKER_APK_PORT } = {}) {
  let raw = String(speakerUrl || '').trim()
  if (!raw) throw new Error('speakerUrl is required (e.g. http://192.168.1.80:8876)')
  if (!raw.startsWith('http://') && !raw.startsWith('https://')) raw = `http://${raw}`
  const trimmed = raw.replace(/\/+$/, '')
  const schemeSep = trimmed.indexOf('://')
  let authority = trimmed.slice(schemeSep + 3)
  if (authority.includes('/')) authority = authority.split('/', 1)[0]
  if (!authority.includes(':')) return `${trimmed.slice(0, schemeSep + 3)}${authority}:${defaultPort}`
  return `${trimmed.slice(0, schemeSep + 3)}${authority}`
}

export function normalizeSpeakerOrbState(hint) {
  const cleaned = String(hint || '').trim().toLowerCase()
  if (SPEAKER_ORB_STATES.has(cleaned)) return cleaned
  if (cleaned === 'happy') return 'speaking'
  if (cleaned === 'sad') return 'error'
  return 'idle'
}

export function emotionHintFromText(text) {
  const cleaned = String(text || '').trim()
  if (!cleaned) return 'idle'
  for (const [mood, keywords] of EMOTION_RULES) {
    for (const word of keywords) {
      if (cleaned.includes(word)) return mood
    }
  }
  return 'speaking'
}

export function chunkTtsText(text, maxChars = 80) {
  const cleaned = String(text || '').trim()
  if (!cleaned) return []
  const limit = Math.max(16, Number(maxChars) || 80)
  const chunks = []
  let buf = ''
  for (const ch of cleaned) {
    buf += ch
    if (buf.length >= limit && '。！？；\n.!?;'.includes(ch)) {
      chunks.push(buf.trim())
      buf = ''
    }
  }
  if (buf.trim()) chunks.push(buf.trim())
  return chunks
}

export class SpeakerApkClient {
  constructor(speakerUrl = DEFAULT_SPEAKER_APK_BASE_URL, { timeoutMs = 30000, fetchImpl = globalThis.fetch, source = 'dsh-lx04' } = {}) {
    this.baseUrl = normalizeSpeakerApkUrl(speakerUrl)
    this.timeoutMs = timeoutMs
    this.fetchImpl = fetchImpl
    this.source = source
  }

  async _requestJson(method, path, payload) {
    const url = `${this.baseUrl}${path}`
    const headers = {}
    const init = { method, headers }
    if (payload !== undefined) {
      headers['Content-Type'] = 'application/json; charset=utf-8'
      init.body = JSON.stringify(payload)
    }
    if (typeof AbortSignal !== 'undefined' && AbortSignal.timeout) {
      init.signal = AbortSignal.timeout(this.timeoutMs)
    }
    let resp
    try {
      resp = await this.fetchImpl(url, init)
    } catch (err) {
      const reason = err?.cause || err
      throw new Error(`Speaker APK unreachable at ${this.baseUrl}: ${reason}`)
    }
    const raw = (await resp.text()).trim()
    let parsed = {}
    if (raw) {
      try { parsed = JSON.parse(raw) } catch { parsed = { raw } }
    }
    if (!resp.ok) {
      const detail = (parsed && (parsed.detail || parsed.error)) || raw || resp.statusText
      throw new Error(`Speaker APK HTTP ${resp.status} on ${method} ${path}: ${detail}`)
    }
    return parsed && typeof parsed === 'object' ? parsed : { ok: true, data: parsed }
  }

  health() {
    return this._requestJson('GET', '/v1/health')
  }

  showOrb({
    state = 'thinking',
    subtitle,
    userText,
    thinkingDetail,
    keepOrb = true,
    source,
    hostOrigin,
  } = {}) {
    const payload = {
      state: normalizeSpeakerOrbState(state),
      keep_orb: Boolean(keepOrb),
      source: source || this.source,
    }
    if (subtitle != null) payload.subtitle = subtitle
    if (userText != null) payload.user_text = userText
    if (thinkingDetail != null) payload.thinking_detail = thinkingDetail
    if (hostOrigin) payload.host_origin = hostOrigin
    return this._requestJson('POST', '/v1/show-orb', payload)
  }

  speak(text = '', {
    audioUrl,
    replyText,
    userText,
    subtitle,
    keepOrb = true,
    state,
    source,
    thinkingDetail,
    hostOrigin,
  } = {}) {
    if (!String(text || '').trim() && !String(audioUrl || '').trim()) {
      throw new Error('Either text or audioUrl must be provided')
    }
    const payload = {
      keep_orb: Boolean(keepOrb),
      source: source || this.source,
    }
    if (text) payload.text = text
    if (audioUrl) payload.audio_url = audioUrl
    if (replyText != null) payload.reply_text = replyText
    if (subtitle != null) payload.subtitle = subtitle
    if (userText != null) payload.user_text = userText
    if (state) payload.state = normalizeSpeakerOrbState(state)
    if (thinkingDetail != null) payload.thinking_detail = thinkingDetail
    if (hostOrigin) payload.host_origin = hostOrigin
    return this._requestJson('POST', '/v1/speak', payload)
  }

  stop() {
    return this._requestJson('POST', '/v1/stop', {})
  }
}
