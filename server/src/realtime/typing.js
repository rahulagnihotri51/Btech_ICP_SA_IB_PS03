export const MAX_KEYS_PER_BATCH = 60;
export const DEFAULT_MAX_CLOCK_LEAD_MS = 2_000;

let sharedTyping = null;
try {
  sharedTyping = await import('../../../shared/typing.js');
} catch {
  sharedTyping = null;
}

/**
 * Fallback initial typing state matching shared/typing.js contract.
 * @returns {{ pos: number, hasError: boolean, correct: number, total: number }}
 */
export function defaultInitialState() {
  return { pos: 0, hasError: false, correct: 0, total: 0 };
}

/**
 * Fallback error-stop typing reducer matching shared/typing.js contract.
 * Wrong key sets hasError and blocks pos until Backspace is pressed.
 *
 * @param {{ pos: number, hasError: boolean, correct: number, total: number }} state
 * @param {string} text
 * @param {string} k
 * @returns {{ pos: number, hasError: boolean, correct: number, total: number }}
 */
export function defaultApplyKey(state, text, k) {
  if (state.pos >= text.length) {
    return state;
  }

  if (k === 'Backspace') {
    return state.hasError ? { ...state, hasError: false } : state;
  }

  if (typeof k !== 'string' || k.length !== 1) {
    return state;
  }

  if (state.hasError) {
    return { ...state, total: state.total + 1 };
  }

  if (k === text[state.pos]) {
    return {
      pos: state.pos + 1,
      hasError: false,
      correct: state.correct + 1,
      total: state.total + 1,
    };
  }

  return {
    pos: state.pos,
    hasError: true,
    correct: state.correct,
    total: state.total + 1,
  };
}

/**
 * Resolves the typing reducer from custom options, shared/typing.js, or fallback mock.
 * @param {{ initialState?: Function, applyKey?: Function }} [customTyping]
 */
export function resolveTyping(customTyping) {
  if (customTyping?.initialState && customTyping?.applyKey) {
    return customTyping;
  }
  if (sharedTyping?.initialState && sharedTyping?.applyKey) {
    return sharedTyping;
  }
  return {
    initialState: defaultInitialState,
    applyKey: defaultApplyKey,
  };
}

function isValidKeyName(k) {
  if (k === 'Backspace') return true;
  if (typeof k !== 'string' || k.length !== 1) return false;
  // Reject ASCII control characters other than newline/tab
  const code = k.charCodeAt(0);
  return code >= 32 && code !== 127;
}

/**
 * Validates an incoming race:keys batch payload.
 *
 * @param {unknown} payload
 * @param {object} context
 * @param {number} context.lastKeyT
 * @param {number} context.elapsedMs
 * @param {number} [context.maxKeys=60]
 * @param {number} [context.maxClockLeadMs=2000]
 * @returns {{ valid: true, keys: Array<{ k: string, t: number }> } | { valid: false, reason: string }}
 */
export function validateKeyBatch(payload, context) {
  const maxKeys = context.maxKeys ?? MAX_KEYS_PER_BATCH;
  const maxClockLeadMs = context.maxClockLeadMs ?? DEFAULT_MAX_CLOCK_LEAD_MS;

  if (!payload || typeof payload !== 'object' || !Array.isArray(payload.keys)) {
    return { valid: false, reason: 'INVALID_PAYLOAD' };
  }

  if (payload.keys.length === 0 || payload.keys.length > maxKeys) {
    return { valid: false, reason: 'INVALID_BATCH_SIZE' };
  }

  let prevT = context.lastKeyT ?? -1;
  const maxAllowedT = Math.max(0, context.elapsedMs) + maxClockLeadMs;
  const keys = [];

  for (const item of payload.keys) {
    if (!item || typeof item !== 'object') {
      return { valid: false, reason: 'INVALID_KEY_ENTRY' };
    }

    const { k, t } = item;
    if (!isValidKeyName(k)) {
      return { valid: false, reason: 'INVALID_KEY_NAME' };
    }

    if (typeof t !== 'number' || !Number.isFinite(t) || t < 0) {
      return { valid: false, reason: 'INVALID_TIMESTAMP' };
    }

    if (t < prevT || t > maxAllowedT) {
      return { valid: false, reason: 'TIMESTAMP_OUT_OF_RANGE' };
    }

    prevT = t;
    keys.push({ k, t });
  }

  return { valid: true, keys };
}

/**
 * Computes live net WPM on the server from replayed typing state.
 * @param {{ pos: number, hasError: boolean }} state
 * @param {number} elapsedMs
 * @returns {number}
 */
export function computeLiveWpm(state, elapsedMs) {
  if (state.pos === 0 && !state.hasError) {
    return 0;
  }
  const minutes = Math.max(elapsedMs, 500) / 60_000;
  const typedChars = state.pos + (state.hasError ? 1 : 0);
  const uncorrectedErrors = state.hasError ? 1 : 0;
  const grossWpm = (typedChars / 5) / minutes;
  return Math.max(0, Math.round(grossWpm - uncorrectedErrors / minutes));
}
