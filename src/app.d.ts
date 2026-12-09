import type { DatabaseSslMode } from '$lib/server/config';

declare global {
  namespace App {
    interface Error {
      message: string;
    }

    interface Locals {
      origin: string;
      clientAddress: string;
      databaseUrl: string;
      databaseSsl: DatabaseSslMode;
      youtubeApiKey?: string;
      youtubeApiBaseUrl?: string;
      requestId: string;
    }
  }
}

export {};
