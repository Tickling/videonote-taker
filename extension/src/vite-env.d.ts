/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_BACKEND_URL?: string;
  readonly VITE_GROQ_BASE_URL?: string;
  readonly VITE_STORE_BUILD?: string;
  readonly VITE_LICENSE_TEST?: string;
  readonly VITE_PAY_URL?: string;
  readonly VITE_PRO_CONTACT?: string;
  readonly VITE_YOUTUBE_VIA_SERVER?: string;
  readonly VITE_YOUTUBE_ONLY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
