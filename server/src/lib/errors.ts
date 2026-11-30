/** Error with an HTTP status and a stable machine-readable code, returned to the client as JSON. */
export class AppError extends Error {
  readonly status: number
  readonly code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'AppError'
    this.status = status
    this.code = code
  }
}

/** Failure talking to a third-party data provider. */
export class ProviderError extends AppError {
  readonly provider: string
  constructor(provider: string, code: 'missing_key' | 'quota_exceeded' | 'rate_limited' | 'upstream_error' | 'timeout' | 'network', message: string) {
    const status = code === 'missing_key' ? 503 : code === 'quota_exceeded' || code === 'rate_limited' ? 429 : 502
    super(status, `provider_${code}`, message)
    this.name = 'ProviderError'
    this.provider = provider
  }
}
