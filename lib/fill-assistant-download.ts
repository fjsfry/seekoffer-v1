import candidate from './fill-assistant-candidate.json';

// Static public metadata only: this module is safe in client components.
// The Node packaging verifier checks the local ZIP before it can be imported.
export const FILL_ASSISTANT_CANDIDATE = Object.freeze(candidate);
// Keep older same-version ZIPs available at their original links.
export const FILL_ASSISTANT_DOWNLOAD_HREF = `/downloads/${candidate.sha256.slice(0, 12).toLowerCase()}/${candidate.filename}`;
