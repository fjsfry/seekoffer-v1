import { ApiError } from './auth.ts';
import { boundedBody, inputId, only } from './request-contract.ts';
import { edgeCacheStore, edgeCacheHit, edgeCachePut, publicEdgeCache } from './edge-cache.ts';
import {
  createResourceOrder,
  createResourcePayment,
  downloadResourceFile,
  listResourceProducts,
  reconcileResourcePayment,
  readOrderForAccess,
  readResourceProduct,
  simulateResourcePayment
} from './resource-commerce.ts';
import { resolveSnapshotOwner } from './snapshot-owner.ts';
import type { RequestContext } from './runtime.ts';

export async function resourceRoute(
  { request, env, path, identify, response }: RequestContext,
  requestId: string
) {
  const url = new URL(request.url),
    origin = request.headers.get('origin');
  const allowed = env.ALLOWED_ORIGINS.split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const canWrite = env.MODE !== 'preview' && env.BUSINESS_WRITES_ENABLED === 'true';
  const simulation = env.MODE === 'local' && env.COMMERCE_LOCAL_PAYMENT_ENABLED === 'true';
  const canProcess =
    canWrite && (simulation || (env.MODE === 'production' && env.PAYMENT_PROCESSING_ENABLED === 'true'));
  async function optionalOwner() {
    const bearer = request.headers.get('authorization');
    if (!bearer) return null;
    if (!bearer.startsWith('Bearer ')) throw new ApiError(401, 'AUTH_REQUIRED');
    return { userId: await resolveSnapshotOwner(env.CORE, await identify(bearer.slice(7))) };
  }
  if (path === '/v1/resources/products' && request.method === 'GET') {
    const edgeCache = edgeCacheStore(),
      cacheKey = publicEdgeCache(request, origin, 'resource-products'),
      hit = await edgeCacheHit(edgeCache, cacheKey, requestId);
    if (hit) return hit;
    return edgeCachePut(edgeCache, cacheKey, response(await listResourceProducts(env.CORE)), 300, 600);
  }
  if (path.startsWith('/v1/resources/products/') && request.method === 'GET') {
    const edgeCache = edgeCacheStore(),
      cacheKey = publicEdgeCache(request, origin, 'resource-product'),
      hit = await edgeCacheHit(edgeCache, cacheKey, requestId);
    if (hit) return hit;
    const slug = inputId(decodeURIComponent(path.slice('/v1/resources/products/'.length)));
    return edgeCachePut(edgeCache, cacheKey, response(await readResourceProduct(env.CORE, slug)), 300, 600);
  }
  if (path === '/v1/resources/orders' && request.method === 'POST') {
    if (!canWrite) throw new ApiError(503, 'COMMERCE_MAINTENANCE');
    if (env.MODE !== 'local' && (!origin || !allowed.includes(origin)))
      throw new ApiError(403, 'ORIGIN_NOT_ALLOWED');
    const body = await boundedBody(request, 8192);
    const owner = await optionalOwner();
    return response(await createResourceOrder(env.CORE, body, owner, env), 201);
  }
  if (path.startsWith('/v1/resources/orders/')) {
    const rest = path.slice('/v1/resources/orders/'.length),
      parts = rest.split('/'),
      orderNo = inputId(decodeURIComponent(parts[0] || ''));
    const owner = await optionalOwner();
    if (parts.length === 1 && request.method === 'GET')
      return response(
        await readOrderForAccess(
          env.CORE,
          orderNo,
          request.headers.get('x-resource-access-token') || url.searchParams.get('accessToken'),
          owner
        )
      );
    if (parts.length === 2 && parts[1] === 'payments' && request.method === 'POST') {
      if (!canProcess || (!simulation && env.PAYMENT_CHECKOUT_ENABLED !== 'true'))
        throw new ApiError(503, 'NEW_PURCHASES_DISABLED');
      if (env.MODE !== 'local' && (!origin || !allowed.includes(origin)))
        throw new ApiError(403, 'ORIGIN_NOT_ALLOWED');
      const body = await boundedBody(request, 2048);
      only(body, ['accessToken', 'payMethod']);
      return response(
        await createResourcePayment(
          env.CORE,
          { orderNo, accessToken: String(body.accessToken || ''), owner, payMethod: body.payMethod },
          env,
          origin || '',
          fetch
        )
      );
    }
    if (parts.length === 2 && parts[1] === 'reconcile' && request.method === 'POST') {
      // Pausing new checkouts must not prevent reconciling existing payments.
      if (!canProcess) throw new ApiError(503, 'PAYMENT_PROCESSING_DISABLED');
      const body = await boundedBody(request, 2048);
      only(body, ['accessToken']);
      return response(
        await reconcileResourcePayment(
          env.CORE,
          { orderNo, accessToken: String(body.accessToken || ''), owner },
          env,
          fetch
        )
      );
    }
    if (parts.length === 2 && parts[1] === 'simulate-payment' && request.method === 'POST') {
      if (!simulation || !canWrite) throw new ApiError(404, 'NOT_FOUND');
      const body = await boundedBody(request, 2048);
      only(body, ['accessToken']);
      return response(
        await simulateResourcePayment(env.CORE, { orderNo, accessToken: String(body.accessToken || ''), owner })
      );
    }
    throw new ApiError(404, 'NOT_FOUND');
  }
  if (path.startsWith('/v1/resources/files/') && request.method === 'GET') {
    const owner = await optionalOwner();
    const fileId = inputId(decodeURIComponent(path.slice('/v1/resources/files/'.length)));
    const delivery = await downloadResourceFile(
      env.CORE,
      {
        fileId,
        accessToken:
          request.headers.get('x-resource-access-token') || url.searchParams.get('accessToken') || undefined,
        owner
      },
      env.ASSET_BUCKET,
      env.MODE
    );
    // Preserve streaming/binary headers while applying the same origin policy as JSON routes.
    const headers = new Headers(delivery.headers);
    const diagnosticHeaders = response(null).headers;
    for (const [key, value] of diagnosticHeaders) {
      if (key !== 'content-type' && key !== 'cache-control') headers.set(key, value);
    }
    if (origin && headers.has('Access-Control-Allow-Origin')) {
      headers.set(
        'Access-Control-Expose-Headers',
        headers.get('Access-Control-Expose-Headers') + ',Content-Disposition'
      );
    }
    return new Response(delivery.body, { status: delivery.status, statusText: delivery.statusText, headers });
  }

  throw new ApiError(404, 'NOT_FOUND');
}
