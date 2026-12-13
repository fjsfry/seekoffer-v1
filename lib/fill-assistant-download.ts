import candidate from './fill-assistant-candidate.json';

// Static public metadata only: this module is safe in client components.
// The Node packaging verifier checks the local ZIP before it can be imported.
export const FILL_ASSISTANT_CANDIDATE = Object.freeze(candidate);
export const FILL_ASSISTANT_DOWNLOAD_HREF = `/downloads/${candidate.filename}?sha256=${candidate.sha256}`;
