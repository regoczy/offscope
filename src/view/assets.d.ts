/**
 * The HTML view's browser script and CSS, built from src/view/app.ts and src/view/style.css. A
 * virtual module: scripts/view-assets.mjs provides it to the bundle and to the tests.
 */
declare module 'offscope:view-assets' {
  /** The bundled browser script, without a `<script>` element. */
  export const script: string;
  /** The page's CSS, without a `<style>` element. */
  export const style: string;
}
