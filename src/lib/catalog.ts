export type RoutineStatus = 'draft' | 'published' | 'unpublished';
export type SourceStatus = 'available' | 'unavailable';

export interface RoutineVisibility {
  status: RoutineStatus;
  sourceStatus: SourceStatus;
}

export interface CatalogRoutine {
  id: string;
  title: string;
  channel: string;
  durationSeconds: number;
}

export interface CatalogService {
  listPublishedRoutines(): Promise<CatalogRoutine[]>;
  getPublishedRoutine(id: string): Promise<CatalogRoutine | null>;
}

export function isPubliclyVisible(routine: RoutineVisibility): boolean {
  void routine;
  throw new Error('not implemented');
}

export function formatDuration(seconds: number): string {
  void seconds;
  throw new Error('not implemented');
}
