// Types for view-assets.mjs, imported by vitest.config.ts and the tests.
export declare const VIEW_ASSETS_MODULE: string;
export declare function buildViewAssets(): Promise<{ script: string; style: string }>;
export declare function viewAssetsModule(): Promise<string>;
export declare function viewAssetsEsbuildPlugin(): {
  name: string;
  setup: (build: unknown) => void;
};
export declare function viewAssetsVitePlugin(): {
  name: string;
  resolveId: (id: string) => string | null;
  load: (id: string) => Promise<string | null>;
};
