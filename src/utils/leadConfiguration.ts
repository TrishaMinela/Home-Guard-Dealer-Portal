import type { Lead } from '../types/lead'

export type UnknownRecord = Record<string, unknown>

export const configurationTypeLabels: Record<string, string> = {
  single: 'Single Door',
  french: 'French Door',
  savannah: 'Savannah Door',
}

export const lockOptionLabels: Record<string, string> = {
  DDLLBO: 'Locks on Both Doors',
  DDLLAC: 'Lock on Main Door Only',
  DDLLKP: 'Knob Prep Only',
}

export function asRecord(value: unknown): UnknownRecord | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as UnknownRecord : null
}

export function read(source: UnknownRecord | null, ...paths: string[][]): unknown {
  for (const path of paths) {
    let value: unknown = source
    for (const key of path) value = asRecord(value)?.[key]
    if (value !== undefined && value !== null && value !== '') return value
  }
  return null
}

export function displayValue(value: unknown): string {
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return ''
}

export function titleCase(value: string) {
  return value.replaceAll('-', ' ').replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
}

export function leadConfigurationSummary(lead: Lead): string {
  const configuration = asRecord(asRecord(lead.door_configuration)?.configuration)
  const type = displayValue(read(configuration, ['doorConfigurationType'], ['configurationType'])).toLowerCase()
  const parts = [
    type ? configurationTypeLabels[type] ?? titleCase(type) : '',
    displayValue(read(configuration, ['style', 'name'], ['doorStyle', 'name'], ['doorStyle'])),
    displayValue(read(configuration, ['finish', 'name'], ['doorFinish'], ['doorFinishColor'])),
  ].filter(Boolean)
  return parts.join(' · ')
}
