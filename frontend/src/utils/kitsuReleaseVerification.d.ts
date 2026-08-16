export type KitsuHit = {
  id: string;
  title: string;
  provider: string;
  mediaType?: string;
};

export function kitsuBaseTitle(value: string): string;
export function kitsuSeasonNumber(value: string): number;
export function relatedKitsuReleases<T extends KitsuHit>(
  hits: T[],
  selectedTitle: string,
): Array<{ season: number; hit: T }>;

export function findKitsuReleaseForSeason<T extends KitsuHit>(
  hits: T[],
  referenceTitle: string,
  season: number,
): T | null;
