import { listReviewRoutines } from '$lib/server/review';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => ({
  routines: await listReviewRoutines(locals.databaseUrl, locals.databaseSsl),
});
