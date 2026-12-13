/** The package version, injected by the build (scripts/build.mjs). */
declare const OFFSCOPE_VERSION: string | undefined;

export const VERSION = typeof OFFSCOPE_VERSION === 'string' ? OFFSCOPE_VERSION : '0.0.0-dev';
