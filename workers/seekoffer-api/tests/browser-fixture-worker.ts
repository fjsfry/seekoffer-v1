// Browser integration tests only. No signing keys, real users or outbound requests.
import { createSnapshotWorker, type SnapshotEnv } from '../src/snapshot-worker';
import { ApiError } from '../src/auth';

const users = ['alpha', 'beta', 'reviewer', 'operator'].map((name) => ({
  id: 'user_' + name,
  primary_email_address_id: 'fixture',
  email_addresses: [
    { id: 'fixture', email_address: name + '@example.invalid', verification: { status: 'verified' } }
  ],
  banned: false,
  locked: false
}));
const worker = createSnapshotWorker(
  async (token) => {
    const user = users.find((item) => 'local-only-' + item.id === token);
    if (!user) throw new ApiError(401, 'INVALID_IDENTITY');
    return { issuer: 'https://clerk.seekoffer.com.cn', subject: user.id };
  },
  async (input) => {
    const url = new URL(String(input));
    if (url.origin !== 'https://api.clerk.com') throw new Error('No external providers in local QA');
    if (url.pathname === '/v1/users') {
      const ids = url.searchParams.getAll('user_id');
      return Response.json(users.filter((item) => ids.includes(item.id)));
    }
    const user = users.find((item) => url.pathname === '/v1/users/' + item.id);
    return user ? Response.json(user) : new Response(null, { status: 404 });
  }
);

export default {
  fetch(request: Request, env: SnapshotEnv) {
    if (
      env.MODE !== 'local' ||
      new URL(request.url).hostname !== '127.0.0.1' ||
      request.headers.get('origin') !== env.ALLOWED_ORIGINS.split(',')[0]
    ) {
      return new Response(null, { status: 403 });
    }
    return worker.fetch(request, env);
  }
};
