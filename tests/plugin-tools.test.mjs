import test from 'node:test'
import assert from 'node:assert/strict'
import { register } from 'node:module'

const loaderSource = `
export async function resolve(specifier, context, nextResolve) {
  if (specifier === '@deepseek-ai/schemastery' || specifier === '@deepseek-ai/dsh-tools') {
    return { url: 'mock:' + specifier, shortCircuit: true }
  }
  return nextResolve(specifier, context)
}

export async function load(url, context, nextLoad) {
  if (url === 'mock:@deepseek-ai/schemastery') {
    return {
      format: 'module',
      shortCircuit: true,
      source: \`
        const field = () => {
          const api = { default: () => api, description: () => api }
          return api
        }
        export default {
          object: (shape) => shape,
          string: field,
          boolean: field,
          number: field,
        }
      \`,
    }
  }
  if (url === 'mock:@deepseek-ai/dsh-tools') {
    return {
      format: 'module',
      shortCircuit: true,
      source: \`
        export function defineTool(options) {
          if (!options?.output || typeof options.output !== 'object' || typeof options.output.render !== 'function') {
            throw new TypeError(\\\`tool "\\\${options?.name}" must declare output { schema, render, presentationMeta? }\\\`)
          }
          if (!options.output.schema || typeof options.output.schema !== 'object') {
            throw new TypeError(\\\`tool "\\\${options?.name}" must declare output.schema\\\`)
          }
          return options
        }
      \`,
    }
  }
  return nextLoad(url, context)
}
`

register(`data:text/javascript;base64,${Buffer.from(loaderSource).toString('base64')}`)

const { apply } = await import('../index.mjs')

const VALID_TYPES = new Set(['string', 'number', 'integer', 'boolean', 'null', 'array', 'object', 'json'])

function assertValidValueSchema(schema, path = 'schema') {
  assert.ok(schema && typeof schema === 'object' && !Array.isArray(schema), `${path} must be an object`)
  if ('oneOf' in schema) {
    assert.ok(!('type' in schema), `${path} cannot declare both type and oneOf`)
    assert.ok(Array.isArray(schema.oneOf) && schema.oneOf.length >= 2, `${path}.oneOf must have at least 2 branches`)
    schema.oneOf.forEach((branch, i) => assertValidValueSchema(branch, `${path}.oneOf[${i}]`))
    return
  }
  assert.ok(VALID_TYPES.has(schema.type), `${path}.type "${schema.type}" is not a valid ValueSchemaSpec type`)
  if (schema.type === 'object') {
    assert.equal(typeof schema.additionalProperties, 'boolean', `${path}.additionalProperties must be a boolean`)
    if (schema.properties) {
      for (const [key, prop] of Object.entries(schema.properties)) {
        assertValidValueSchema(prop, `${path}.properties.${key}`)
      }
    }
  } else if (schema.type === 'array' && schema.items) {
    assertValidValueSchema(schema.items, `${path}.items`)
  }
}

function matchesValueSchema(schema, value) {
  if ('oneOf' in schema) {
    return schema.oneOf.filter((branch) => matchesValueSchema(branch, value)).length === 1
  }
  switch (schema.type) {
    case 'json':
      return value !== undefined
    case 'string':
      return typeof value === 'string'
    case 'number':
      return typeof value === 'number' && Number.isFinite(value)
    case 'integer':
      return typeof value === 'number' && Number.isInteger(value)
    case 'boolean':
      return typeof value === 'boolean'
    case 'null':
      return value === null
    case 'array':
      return Array.isArray(value) && (!schema.items || value.every((item) => matchesValueSchema(schema.items, item)))
    case 'object': {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return false
      const props = schema.properties || {}
      for (const [key, propSchema] of Object.entries(props)) {
        if (propSchema.required && (!Object.hasOwn(value, key) || value[key] === undefined)) return false
        if (Object.hasOwn(value, key) && value[key] !== undefined && !matchesValueSchema(propSchema, value[key])) {
          return false
        }
      }
      if (schema.additionalProperties === false) {
        for (const key of Object.keys(value)) {
          if (!Object.hasOwn(props, key)) return false
        }
      }
      return true
    }
    default:
      return false
  }
}

function registerPluginTools(config = {}) {
  const registered = new Map()
  const sections = []
  const ctx = {
    systemPrompt: {
      section(def) {
        sections.push(def)
      },
    },
    tools: {
      register(def) {
        if (!def?.output || typeof def.output !== 'object' || typeof def.output.render !== 'function') {
          throw new TypeError(`tool "${def?.name}" must declare output { schema, render, presentationMeta? }`)
        }
        registered.set(def.name, def)
      },
    },
  }
  apply(ctx, {
    speakerApkBaseUrl: 'http://127.0.0.1:8876',
    enableSpeakerSystemPrompt: true,
    ttsChunkChars: 80,
    ...config,
  })
  return { registered, sections }
}

test('all five tools declare valid output.schema and output.render', () => {
  const { registered } = registerPluginTools()
  const expectedNames = ['lx04_status', 'lx04_speak', 'lx04_show_orb', 'lx04_stop', 'lx04_chunk']
  assert.deepEqual([...registered.keys()], expectedNames)

  for (const name of expectedNames) {
    const tool = registered.get(name)
    assert.ok(tool.output && typeof tool.output === 'object', `${name} missing output`)
    assertValidValueSchema(tool.output.schema, `${name}.output.schema`)
    assert.equal(typeof tool.output.render, 'function', `${name} missing output.render`)
  }
})

test('all five tools return Promises matching output.schema and render ContentBlock[]', async () => {
  const { registered } = registerPluginTools()
  const originalFetch = globalThis.fetch

  try {
    globalThis.fetch = async (url) => ({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ ok: true, endpoint: new URL(url).pathname }),
    })

    const cases = [
      ['lx04_status', {}],
      ['lx04_speak', { text: '你好，测试语音。', subtitle: '测试' }],
      ['lx04_show_orb', { state: 'thinking', subtitle: '思考中' }],
      ['lx04_stop', {}],
      ['lx04_chunk', { text: '太好了！第一句。第二句。' }],
    ]

    for (const [name, args] of cases) {
      const tool = registered.get(name)
      const pending = tool.execute(args)
      assert.equal(typeof pending?.then, 'function', `${name}.execute must return a Promise`)
      const value = await pending
      assert.ok(matchesValueSchema(tool.output.schema, value), `${name} output does not match declared schema`)
      const blocks = tool.output.render(args, value)
      assert.ok(Array.isArray(blocks) && blocks.length > 0, `${name}.output.render must return non-empty ContentBlock[]`)
      assert.equal(blocks[0].type, 'text')
      assert.equal(typeof blocks[0].text, 'string')
      assert.deepEqual(JSON.parse(blocks[0].text), value)
    }

    // Also verify lx04_status when the speaker APK is unreachable (health: null, error: string)
    globalThis.fetch = async () => {
      throw new Error('connect ECONNREFUSED')
    }
    const statusTool = registered.get('lx04_status')
    const offlineValue = await statusTool.execute({})
    assert.equal(offlineValue.health, null)
    assert.equal(typeof offlineValue.error, 'string')
    assert.ok(matchesValueSchema(statusTool.output.schema, offlineValue))
    const offlineBlocks = statusTool.output.render({}, offlineValue)
    assert.equal(offlineBlocks[0].type, 'text')
    assert.deepEqual(JSON.parse(offlineBlocks[0].text), offlineValue)
  } finally {
    globalThis.fetch = originalFetch
  }
})
