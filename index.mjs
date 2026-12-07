/**
 * Pure DeepSeek Harness (DSH) companion plugin for 老爱桌面 / LX04.
 *
 * This is NOT a DSH Tavern plugin. It mounts as a normal DSH bundle via
 * cordis.patch.yml and uses documented Cordis services:
 * - ctx.systemPrompt.section(...)
 * - ctx.tools.register(defineTool(...))
 *
 * Speaker APK LAN contract (:8876) matches lx04-onebot / lx04-astrbot-plugin.
 */

import Schema from '@deepseek-ai/schemastery'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { loadSpeakerSystemPrompt, listBuiltinSkills } from './lib/prompts.mjs'
import {
  SpeakerApkClient,
  chunkTtsText,
  emotionHintFromText,
  normalizeSpeakerOrbState,
} from './lib/speaker-apk-client.mjs'

export const name = 'dsh-lx04'
export const inject = ['systemPrompt', 'tools']

export const Config = Schema.object({
  speakerApkBaseUrl: Schema.string().default('http://127.0.0.1:8876').description('老爱桌面 Speaker APK LAN base URL (port 8876).'),
  enableSpeakerSystemPrompt: Schema.boolean().default(true).description('Inject the built-in LX04 speaker system prompt section.'),
  ttsChunkChars: Schema.number().default(80).description('Preview chunk size for lx04_chunk tool.'),
})

function clientFrom(config) {
  return new SpeakerApkClient(config.speakerApkBaseUrl, { source: 'dsh-lx04' })
}

const renderJson = (_args, value) => [{ type: 'text', text: JSON.stringify(value) }]

export function apply(ctx, config) {
  if (config.enableSpeakerSystemPrompt) {
    const text = loadSpeakerSystemPrompt({ includeProactiveSkill: false })
    if (text) {
      ctx.systemPrompt.section({
        name: 'dsh-lx04:speaker-ux',
        order: 150,
        text,
        interpolate: false,
      })
    }
  }

  ctx.tools.register(defineTool({
    name: 'lx04_status',
    description: 'Probe 老爱桌面 Speaker APK :8876/v1/health and list built-in LX04 skills/prompt status.',
    parameters: {},
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          speakerApkBaseUrl: { type: 'string', required: true },
          enableSpeakerSystemPrompt: { type: 'boolean', required: true },
          systemPromptChars: { type: 'number', required: true },
          skills: { type: 'array', items: { type: 'string' }, required: true },
          health: { type: 'json', required: true },
          error: { oneOf: [{ type: 'string' }, { type: 'null' }], required: true },
        },
      },
      render: renderJson,
    },
    async execute() {
      const client = clientFrom(config)
      let health
      let error
      try {
        health = await client.health()
      } catch (err) {
        error = String(err?.message || err)
      }
      const skills = listBuiltinSkills().map((s) => s.title)
      return {
        speakerApkBaseUrl: client.baseUrl,
        enableSpeakerSystemPrompt: Boolean(config.enableSpeakerSystemPrompt),
        systemPromptChars: loadSpeakerSystemPrompt().length,
        skills,
        health: health || null,
        error: error || null,
      }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'lx04_speak',
    description: 'Ask the LX04 speaker APK to speak a short sentence and raise laoai-orb via POST /v1/speak.',
    parameters: {
      text: { type: 'string', required: true, description: 'Short spoken text for the speaker.' },
      subtitle: { type: 'string', description: 'Optional on-screen subtitle.' },
      state: { type: 'string', description: 'Optional orb state: idle|listening|thinking|speaking|error.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          result: { type: 'json', required: true },
        },
      },
      render: renderJson,
    },
    async execute(args) {
      const text = String(args?.text || '').trim()
      if (!text) throw new Error('text is required')
      const client = clientFrom(config)
      const result = await client.speak(text, {
        replyText: text,
        subtitle: args?.subtitle,
        state: args?.state ? normalizeSpeakerOrbState(args.state) : 'speaking',
        userText: 'dsh-lx04',
      })
      return { ok: true, result }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'lx04_show_orb',
    description: 'Raise and keep laoai-orb on the LX04 4-inch screen via POST /v1/show-orb.',
    parameters: {
      state: { type: 'string', description: 'Orb state: idle|listening|thinking|speaking|error. Default thinking.' },
      subtitle: { type: 'string', description: 'Optional subtitle under the orb.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          result: { type: 'json', required: true },
        },
      },
      render: renderJson,
    },
    async execute(args) {
      const client = clientFrom(config)
      const result = await client.showOrb({
        state: args?.state || 'thinking',
        subtitle: args?.subtitle,
        keepOrb: true,
      })
      return { ok: true, result }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'lx04_stop',
    description: 'Stop the current speaker proactive playback and release keep_orb via POST /v1/stop.',
    parameters: {},
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          result: { type: 'json', required: true },
        },
      },
      render: renderJson,
    },
    async execute() {
      const client = clientFrom(config)
      const result = await client.stop()
      return { ok: true, result }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'lx04_chunk',
    description: 'Preview emotion hint and sentence-aware TTS chunks for a reply destined to the speaker.',
    parameters: {
      text: { type: 'string', required: true, description: 'Reply text to preview.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          emotion: { type: 'string', required: true },
          orbState: { type: 'string', required: true },
          chunks: { type: 'array', items: { type: 'string' }, required: true },
        },
      },
      render: renderJson,
    },
    async execute(args) {
      const text = String(args?.text || '')
      return {
        emotion: emotionHintFromText(text),
        orbState: normalizeSpeakerOrbState(emotionHintFromText(text)),
        chunks: chunkTtsText(text, config.ttsChunkChars),
      }
    },
  }))
}
