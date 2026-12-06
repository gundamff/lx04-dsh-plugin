import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

function extractTitle(content, fallback) {
  for (const line of String(content || '').split(/\r?\n/)) {
    const stripped = line.trim()
    if (stripped.startsWith('#')) {
      const title = stripped.replace(/^#+\s*/, '').trim()
      if (title) return title
    }
  }
  return fallback
}

export function loadSpeakerSystemPrompt({ includeProactiveSkill = false } = {}) {
  const candidates = [
    join(ROOT, 'prompts', 'system_speaker_zh.md'),
    join(ROOT, 'skills', 'speaker-ux.md'),
  ]
  const sections = []
  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue
    const text = readFileSync(candidate, 'utf8').trim()
    if (text) {
      sections.push(text)
      break
    }
  }
  if (includeProactiveSkill) {
    const proactive = join(ROOT, 'skills', 'proactive-speak.md')
    if (existsSync(proactive)) {
      const text = readFileSync(proactive, 'utf8').trim()
      if (text) sections.push(text)
    }
  }
  return sections.join('\n\n').trim()
}

export function listBuiltinSkills() {
  const skillsDir = join(ROOT, 'skills')
  if (!existsSync(skillsDir)) return []
  return readdirSync(skillsDir)
    .filter((name) => name.endsWith('.md'))
    .sort()
    .map((name) => {
      const full = join(skillsDir, name)
      const content = readFileSync(full, 'utf8').trim()
      const skillId = name.replace(/\.md$/, '')
      return { skillId, title: extractTitle(content, skillId), path: full, content }
    })
    .filter((doc) => doc.content)
}
