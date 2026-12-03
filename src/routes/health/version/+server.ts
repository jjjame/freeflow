import { json } from '@sveltejs/kit';
import { readBuildInfo } from '$lib/server/build-info';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = () => json(readBuildInfo(process.env));
