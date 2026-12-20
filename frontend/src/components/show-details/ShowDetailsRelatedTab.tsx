import { ExternalLink, ThumbsUp } from "lucide-react";
import { useMemo } from "react";
import { MetadataArtwork } from "../MetadataArtwork";
import { BrowserOpenURL } from "../../wailsjs/wailsjs/runtime/runtime";
import type { metadata } from "../../wailsjs/wailsjs/go/models";
import {
  formatShowEnumLabel,
  partitionAndSortRelations,
  safeShowHttpsUrl,
} from "../../utils/showDetails.js";

type Props = {
  details: metadata.ShowDetails;
  onNavigateAnime: (id: string, title: string) => void;
};

export function ShowDetailsRelatedTab({ details, onNavigateAnime }: Props) {
  const { anime: animeRelations, source: sourceRelations } = useMemo(
    () => partitionAndSortRelations(details.related),
    [details.related],
  );
  const recommendations = details.recommendations ?? [];

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3">
        <h3 className="text-[11px] font-[650] tracking-[0.08em] text-[var(--secondary)] uppercase">
          Related Anime ({animeRelations.length})
        </h3>
        {animeRelations.length > 0 ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {animeRelations.map((item) => (
              <button
                key={`${item.relation}-${item.id}`}
                type="button"
                onClick={() => onNavigateAnime(item.id, item.title)}
                className="sd-card-btn min-h-[104px] items-start gap-3 p-3"
              >
                <MetadataArtwork
                  src={safeShowHttpsUrl(item.poster)}
                  alt=""
                  className="h-[80px]! w-[56px]!"
                />
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="text-[10px] font-[650] tracking-[0.06em] text-[color-mix(in_srgb,var(--accent)_78%,var(--text))] uppercase">
                    {formatShowEnumLabel(item.relation)}
                  </span>
                  <strong className="line-clamp-2 text-[13px] leading-[1.3] font-[600] text-[var(--text)]">
                    {item.title}
                  </strong>
                  <small className="mt-auto text-[11px] text-[var(--muted)] tabular-nums">
                    {[
                      formatShowEnumLabel(item.format),
                      item.seasonYear || "",
                      item.episodes ? `${item.episodes} ep` : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                </span>
              </button>
            ))}
          </div>
        ) : (
          <p className="text-[12.5px] text-[var(--muted)]">
            No related anime entries were listed on{" "}
            {details.provider || "this provider"}.
          </p>
        )}
      </section>

      {sourceRelations.length > 0 ? (
        <section className="flex flex-col gap-3 border-t border-[var(--border)] pt-5">
          <h3 className="text-[11px] font-[650] tracking-[0.08em] text-[var(--secondary)] uppercase">
            Source Material &amp; Print Adaptations ({sourceRelations.length})
          </h3>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {sourceRelations.map((item) => {
              const extUrl = safeShowHttpsUrl(item.url);
              const content = (
                <>
                  <MetadataArtwork
                    src={safeShowHttpsUrl(item.poster)}
                    alt=""
                    className="h-[72px]! w-[50px]!"
                  />
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="flex items-center justify-between gap-2 text-[10px] font-[650] tracking-[0.06em] text-[var(--secondary)] uppercase">
                      <span>{formatShowEnumLabel(item.relation)}</span>
                      {extUrl ? (
                        <ExternalLink className="h-3 w-3 shrink-0 text-[var(--muted)]" />
                      ) : null}
                    </span>
                    <strong className="line-clamp-2 text-[12.5px] leading-[1.3] font-[600] text-[var(--text)]">
                      {item.title}
                    </strong>
                    <small className="mt-auto text-[11px] text-[var(--muted)]">
                      {[
                        formatShowEnumLabel(item.format || item.mediaType),
                        formatShowEnumLabel(item.status),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </small>
                  </span>
                </>
              );

              if (extUrl) {
                return (
                  <button
                    key={`${item.relation}-${item.id}`}
                    type="button"
                    onClick={() => BrowserOpenURL(extUrl)}
                    className="sd-card-btn min-h-[94px] items-start gap-3 p-2.5"
                  >
                    {content}
                  </button>
                );
              }
              return (
                <div
                  key={`${item.relation}-${item.id}`}
                  className="flex min-h-[94px] items-start gap-3 rounded-[9px] border border-[var(--border)] bg-[var(--surface)] p-2.5"
                >
                  {content}
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {details.provider.toLowerCase() !== "kitsu" ||
      recommendations.length > 0 ? (
        <section className="flex flex-col gap-3 border-t border-[var(--border)] pt-5">
          <h3 className="text-[11px] font-[650] tracking-[0.08em] text-[var(--secondary)] uppercase">
            Recommendations ({recommendations.length})
          </h3>
          {recommendations.length > 0 ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {recommendations.map((rec) => (
                <button
                  key={rec.id}
                  type="button"
                  onClick={() => onNavigateAnime(rec.id, rec.title)}
                  className="sd-card-btn min-h-[104px] items-start gap-3 p-3"
                >
                  <MetadataArtwork
                    src={safeShowHttpsUrl(rec.poster)}
                    alt=""
                    className="h-[80px]! w-[56px]!"
                  />
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <strong className="line-clamp-2 text-[13px] leading-[1.3] font-[600] text-[var(--text)]">
                      {rec.title}
                    </strong>
                    <small className="text-[11px] text-[var(--muted)] tabular-nums">
                      {[
                        formatShowEnumLabel(rec.format),
                        rec.seasonYear || "",
                        rec.averageScore ? `${rec.averageScore}%` : "",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </small>
                    <span className="mt-auto inline-flex items-center gap-1 text-[10.5px] font-[550] text-[var(--secondary)] tabular-nums">
                      <ThumbsUp className="h-3 w-3 text-[var(--muted)]" />
                      {rec.rating.toLocaleString()}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <p className="text-[12.5px] text-[var(--muted)]">
              No community recommendations available.
            </p>
          )}
        </section>
      ) : null}
    </div>
  );
}
