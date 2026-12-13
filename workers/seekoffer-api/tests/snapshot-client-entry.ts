// Exercise the current website clients against the real snapshot Worker/schema.
// The test harness substitutes browser storage, Clerk SDK and network transport,
// never the application, session or API implementation.
export {signInWithPasswordAccount, getUserSession} from '../../../lib/user-session';
export {cloudflareRequest} from '../../../lib/cloudflare-api';
export {
  addProjectToApplicationTable,
  updateUserProject,
  deleteUserProject,
  createManualApplicationEntry,
  fetchApplicationRows,
  fetchUserProjects,
  readLocalApplicationRows,
  synchronizeApplicationWorkspace
} from '../../../lib/cloudbase-data';
