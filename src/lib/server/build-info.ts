export interface BuildInfo {
  branch: string | null;
  commit: string | null;
  expectedRevision: number;
}

export function readBuildInfo(environment: Record<string, string | undefined>): BuildInfo {
  void environment;
  throw new Error('not implemented');
}
