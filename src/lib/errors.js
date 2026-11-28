/** Shared error type so the device path can throw without importing llm.js. */
export class LlmError extends Error {
  constructor(message, { status = 0, retryAfterMs = 0, transient = false, timedOut = false } = {}) {
    super(message);
    this.name = "LlmError";
    /** HTTP status when the failure came from a response, 0 for network errors. */
    this.status = status;
    /** Server-provided Retry-After, in milliseconds. */
    this.retryAfterMs = retryAfterMs;
    /** Worth retrying: 429, 5xx, network hiccups. */
    this.transient = transient;
    this.timedOut = timedOut;
  }
}
