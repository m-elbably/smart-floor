// Retain exact values in previews. A missing property and clearing it are distinct.
export function details(value: unknown): string {
  if (value === null || value === '') return '(empty)'
  if (Array.isArray(value)) return value.length ? '[' + value.map(details).join(', ') + ']' : '(none)'
  if (typeof value !== 'object') return String(value)
  return Object.entries(value)
    .filter(([, v]) => v !== undefined)
    .map(([key, v]) => key.replace(/[A-Z]/g, (c) => ' ' + c.toLowerCase()) + ' ' + details(v))
    .join(' · ')
}
