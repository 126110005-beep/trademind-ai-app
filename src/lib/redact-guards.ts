/** Defensive key-redaction regex used by the audit writer. */
export const REDACT_KEYS_PLACEHOLDER =
  /token|password|secret|authorization|cookie|cipher|otp|credential|key/i;
