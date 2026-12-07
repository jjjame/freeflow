export const LOCAL_DATA_PREFIX = 'freeflow:';

export interface FavouriteSnapshot {
  id: string;
  title: string;
  channel: string;
}

export interface VisitorPreferences {
  body: string[];
  discipline: string[];
  level: string[];
  equipment: string[];
  duration: string[];
}

export const SAFE_PREFERENCES: VisitorPreferences = {
  body: [],
  discipline: [],
  level: [],
  equipment: [],
  duration: [],
};

export interface LocalStore {
  isPersistent(): boolean;
  readFavourites(): FavouriteSnapshot[];
  addFavourite(snapshot: FavouriteSnapshot): void;
  removeFavourite(id: string): void;
  readPreferences(): VisitorPreferences;
  savePreferences(preferences: VisitorPreferences): void;
  readRecommendationHistory(): string[];
  saveRecommendationHistory(ids: string[]): void;
  clearProductData(): void;
}

export function createLocalStore(storage?: Storage | null): LocalStore {
  void storage;
  throw new Error('Not implemented');
}

export function getLocalStore(): LocalStore {
  throw new Error('Not implemented');
}
