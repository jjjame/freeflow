import { json } from '@sveltejs/kit';
import { parseDailyRequest } from '$lib/daily';
import { selectDailyRoutine } from '$lib/server/daily';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals, url }) => {
  const parsed = parseDailyRequest(url.searchParams);
  if (!parsed.ok) {
    return json({ error: parsed.error }, { status: 400, headers: { 'cache-control': 'no-store' } });
  }
  try {
    const result = await selectDailyRoutine(locals.databaseUrl, parsed.request, locals.databaseSsl);
    return json(result, { headers: { 'cache-control': 'no-store' } });
  } catch {
    return new Response(null, { status: 503, headers: { 'cache-control': 'no-store' } });
  }
};
