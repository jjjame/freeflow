export async function readAppliedRevision(databaseUrl: string): Promise<number> {
  void databaseUrl;
  throw new Error('not implemented');
}

export async function checkMigrationReadiness(
  databaseUrl: string,
  expectedRevision: number,
): Promise<{ ready: boolean; expectedRevision: number; appliedRevision: number | null }> {
  void databaseUrl;
  void expectedRevision;
  throw new Error('not implemented');
}
