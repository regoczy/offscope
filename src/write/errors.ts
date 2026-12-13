/** A layout offscope cannot edit line by line; the message says what and why. */
export class LayoutError extends Error {
  override readonly name = 'LayoutError';
}
