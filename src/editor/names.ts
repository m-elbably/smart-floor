export const nameError = 'Enter a name of up to 160 characters without control or direction formatting characters.'

export function validName(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    !!value.trim() &&
    value.length <= 160 &&
    !/[\p{Cc}\u2028-\u202e\u2066-\u2069]/u.test(value)
  )
}

export function validDescription(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 2000 && !/[\p{Cc}\u2028-\u202e\u2066-\u2069]/u.test(value)
}
