import { createApp } from './app';

// Only /api/* reaches this Worker (see run_worker_first in wrangler.jsonc).
// Every other path is served from the web app's static assets.
export default createApp() satisfies ExportedHandler<Env>;
