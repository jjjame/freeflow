import { json } from '@sveltejs/kit';
import { getCatalogService } from '$lib/server/catalog';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals, params }) => {
  try {
    const routine = await getCatalogService(
      locals.databaseUrl,
      locals.databaseSsl,
    ).getPublishedRoutine(params.id);
    const availability =
      routine === null
        ? 'missing'
        : routine.sourceStatus === 'available'
          ? 'available'
          : 'unavailable';
    return json({ availability }, { headers: { 'cache-control': 'no-store' } });
  } catch {
    return new Response(null, { status: 503, headers: { 'cache-control': 'no-store' } });
  }
};
