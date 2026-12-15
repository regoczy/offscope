/** Small text helpers shared by the rules. */

/**
 * The candidate closest to `word` (edit distance at most 2, ignoring case, and less than half the
 * word's length), for "did you mean".
 */
export function closest(word: string, candidates: readonly string[]): string | null {
  const lower = word.toLowerCase();
  let best: string | null = null;
  let bestDistance = 3;
  for (const candidate of candidates) {
    const distance = editDistance(lower, candidate.toLowerCase());
    // Short words are close to everything: require the word to be mostly right.
    if (distance < bestDistance && distance * 2 < word.length) {
      best = candidate;
      bestDistance = distance;
    }
  }
  return best;
}

function editDistance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const substitution = (previous[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1);
      current.push(Math.min((previous[j] ?? 0) + 1, (current[j - 1] ?? 0) + 1, substitution));
    }
    previous = current;
  }
  return previous[b.length] ?? 3;
}

/**
 * The words for a number of errors in a message: `1 error` with `it`, `3 errors` with `them`.
 * One helper, so that every "has N errors; fix them" message agrees in number (TODO-15).
 */
export function errorCount(n: number): { errors: string; them: 'it' | 'them' } {
  return n === 1 ? { errors: '1 error', them: 'it' } : { errors: `${n} errors`, them: 'them' };
}
