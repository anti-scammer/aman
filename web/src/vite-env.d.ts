/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Backend API base URL. Defaults to /api on the same origin. */
  readonly VITE_API_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
