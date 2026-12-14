/** The package version, injected by the build (scripts/build.mjs). */
declare const OFFSCOPE_VERSION: string | undefined;

export const VERSION = typeof OFFSCOPE_VERSION === 'string' ? OFFSCOPE_VERSION : '0.0.0-dev';

/** Where bugs are reported: package.json `bugs.url` (a test keeps them equal). */
export const ISSUES_URL = 'https://github.com/regoczy/offscope/issues';
