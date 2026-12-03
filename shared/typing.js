// Pure typing logic, used by both client and server.

export function initialState() {
  return { pos: 0, hasError: false, correct: 0, total: 0 };
}

// Returns a new state. The given state is never changed.
export function applyKey(state, text, k) {
  const next = { ...state };

  // Text already finished: ignore everything.
  if (state.pos >= text.length) return next;

  if (k === 'Backspace') {
    next.hasError = false;
    return next;
  }

  // Modifier and special keys have long names ("Shift", "Control", "Enter").
  if (typeof k !== 'string' || k.length !== 1) return next;

  next.total += 1;

  if (!state.hasError && k === text[state.pos]) {
    next.pos += 1;
    next.correct += 1;
  } else {
    next.hasError = true;
  }

  return next;
}
