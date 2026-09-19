import type { Hit, SeasonDetail } from "../types/metadata";

export function buildSeasonMetadata(
  show: Hit | null,
  seasonDetail: SeasonDetail | undefined,
): Hit | null;
