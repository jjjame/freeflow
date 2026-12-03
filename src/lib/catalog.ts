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
  return routine.status === 'published' && routine.sourceStatus === 'available';
}

export function formatDuration(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainingSeconds = seconds % 60;
  const paddedMinutes = String(minutes).padStart(2, '0');
  const paddedSeconds = String(remainingSeconds).padStart(2, '0');
  return hours > 0 ? `${hours}:${paddedMinutes}:${paddedSeconds}` : `${minutes}:${paddedSeconds}`;
}
