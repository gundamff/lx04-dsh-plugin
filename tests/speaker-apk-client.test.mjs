import test from 'node:test'
import assert from 'node:assert/strict'
import {
  SpeakerApkClient,
  chunkTtsText,
  emotionHintFromText,
  normalizeSpeakerApkUrl,
  normalizeSpeakerOrbState,
} from '../lib/speaker-apk-client.mjs'
import { loadSpeakerSystemPrompt, listBuiltinSkills } from '../lib/prompts.mjs'

test('normalizeSpeakerApkUrl adds default port', () => {
  assert.equal(normalizeSpeakerApkUrl('http://192.168.1.80'), 'http://192.168.1.80:8876')
  assert.equal(normalizeSpeakerApkUrl('192.168.1.80:8876'), 'http://192.168.1.80:8876')
})

test('normalizeSpeakerOrbState maps moods', () => {
  assert.equal(normalizeSpeakerOrbState('thinking'), 'thinking')
  assert.equal(normalizeSpeakerOrbState('happy'), 'speaking')
  assert.equal(normalizeSpeakerOrbState('sad'), 'error')
})

test('chunkTtsText splits on sentence boundaries', () => {
  const chunks = chunkTtsText('第一句。第二句比较长一点用于分段。第三句。', 16)
  assert.ok(chunks.length >= 2)
  assert.ok(chunks.every((c) => c.length > 0))
})

test('emotionHintFromText finds keywords', () => {
  assert.equal(emotionHintFromText('让我想想'), 'thinking')
  assert.equal(emotionHintFromText('太好了'), 'happy')
})

test('loadSpeakerSystemPrompt and skills exist', () => {
  const prompt = loadSpeakerSystemPrompt()
  assert.ok(prompt.includes('LX04'))
  const skills = listBuiltinSkills()
  assert.ok(skills.some((s) => s.skillId === 'speaker-ux'))
  assert.ok(skills.some((s) => s.skillId === 'proactive-speak'))
})

test('SpeakerApkClient.health uses GET /v1/health', async () => {
  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push({ url, method: init.method })
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ ok: true, speaking: false, orb_state: 'idle' }),
    }
  }
  const client = new SpeakerApkClient('http://127.0.0.1:8876', { fetchImpl })
  const health = await client.health()
  assert.equal(health.orb_state, 'idle')
  assert.equal(calls[0].url, 'http://127.0.0.1:8876/v1/health')
  assert.equal(calls[0].method, 'GET')
})

test('SpeakerApkClient.speak posts JSON body', async () => {
  let body
  const fetchImpl = async (url, init) => {
    body = JSON.parse(init.body)
    return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true }) }
  }
  const client = new SpeakerApkClient('http://127.0.0.1:8876', { fetchImpl })
  await client.speak('你好', { keepOrb: true })
  assert.equal(body.text, '你好')
  assert.equal(body.keep_orb, true)
  assert.equal(body.source, 'dsh-lx04')
})

