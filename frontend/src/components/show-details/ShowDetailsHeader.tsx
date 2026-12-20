import * as Dialog from "@radix-ui/react-dialog";
import {
  ArrowLeft,
  Clock,
  ExternalLink,
  Heart,
  Play,
  RefreshCw,
  Star,
  Trophy,
  Users,
  X,
} from "lucide-react";
import { Fragment, useEffect, useMemo, useState } from "react";
import { MetadataArtwork } from "../MetadataArtwork";
import { BrowserOpenURL } from "../../wailsjs/wailsjs/runtime/runtime";
import type { metadata } from "../../wailsjs/wailsjs/go/models";
import {
  formatNextAiringSummary,
  formatRankingSummary,
  formatShowEnumLabel,
  formatShowScoreBadge,
  formatShowSeasonYear,
  safeShowHttpsUrl,
  type ShowNavEntry,
} from "../../utils/showDetails.js";

type Props = {
  details: metadata.ShowDetails | null;
  fallbackProvider?: string;
  fallbackTitle: string;
  loading: boolean;
  showSkeleton?: boolean;
  hasError?: boolean;
  errorSubtitle?: string;
  backTarget: ShowNavEntry | null;
  onBack: () => void;
  onRefresh: () => void;
};

export function ShowDetailsHeader({
  details,
  fallbackProvider = "AniList",
  fallbackTitle,
  loading,
  showSkeleton = loading && !details,
  hasError = false,
  errorSubtitle = "",
  backTarget,
  onBack,
  onRefresh,
}: Props) {
  const bannerUrl = safeShowHttpsUrl(details?.banner);
  const [bannerFailed, setBannerFailed] = useState(false);
  useEffect(() => {
    setBannerFailed(false);
  }, [bannerUrl]);
  const posterUrl = safeShowHttpsUrl(details?.poster);
  const externalUrl = safeShowHttpsUrl(details?.url);
  const providerName = details?.provider || fallbackProvider || "AniList";
  const trailerUrl = safeShowHttpsUrl(details?.trailerUrl);

  const formatLabel = formatShowEnumLabel(details?.format);
  const statusLabel = formatShowEnumLabel(details?.status);
  const seasonLabel = formatShowSeasonYear(
    details?.season,
    details?.seasonYear,
    details?.startDate,
  );
  const nextAiring = useMemo(
    () => formatNextAiringSummary(details?.nextAiring),
    [details?.nextAiring],
  );

  const metaParts = useMemo(() => {
    if (!details) return [];
    const items: Array<{ text: string; strong?: boolean }> = [];
    if (formatLabel) items.push({ text: formatLabel, strong: true });
    if (statusLabel) items.push({ text: statusLabel });
    if (seasonLabel) items.push({ text: seasonLabel });
    if (details.episodes) {
      items.push({
        text: `${details.episodes} ep${details.episodes === 1 ? "" : "s"}`,
      });
    }
    if (details.duration) items.push({ text: `${details.duration} min` });
    if (details.rating) items.push({ text: details.rating });
    return items;
  }, [details, formatLabel, statusLabel, seasonLabel]);

  const secondarySubtitle = useMemo(() => {
    if (!details) return "";
    const candidates = [
      details.nativeTitle,
      details.romajiTitle,
      details.englishTitle,
    ]
      .map((item) => item?.trim())
      .filter(
        (item): item is string =>
          typeof item === "string" &&
          item.length > 0 &&
          item.toLowerCase() !== details.title.trim().toLowerCase(),
      );
    return Array.from(new Set(candidates)).join(" · ");
  }, [details]);

  const highlightRanking = useMemo(() => {
    const list = details?.rankings ?? [];
    if (!list.length) return null;
    const allTimeRated = list.find((r) => r.allTime && r.type === "RATED");
    const allTimeAny = list.find((r) => r.allTime);
    return allTimeRated ?? allTimeAny ?? list[0] ?? null;
  }, [details?.rankings]);

  const displayTitle = details?.title || fallbackTitle || "Show Details";
  const scoreBadge = formatShowScoreBadge(
    details?.score,
    details?.scoreScale,
    providerName,
  );

  return (
    <header className="relative overflow-hidden bg-[var(--panel)]">
      {bannerUrl && !bannerFailed ? (
        <img
          src={bannerUrl}
          alt=""
          referrerPolicy="no-referrer"
          decoding="async"
          onError={() => setBannerFailed(true)}
          className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-75"
        />
      ) : (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "radial-gradient(circle at 18% 12%, color-mix(in srgb, var(--accent) 22%, transparent), transparent 58%)",
          }}
        />
      )}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background: [
            "linear-gradient(to top, var(--panel) 0%, color-mix(in srgb, var(--panel) 56%, transparent) 28%, transparent 68%)",
            "linear-gradient(to right, color-mix(in srgb, var(--panel) 84%, transparent) 0%, color-mix(in srgb, var(--panel) 54%, transparent) 48%, color-mix(in srgb, var(--panel) 22%, transparent) 100%)",
          ].join(", "),
        }}
      />

      <div className="relative z-10 flex flex-col gap-3.5 px-6 pt-3.5 pb-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            {backTarget ? (
              <button
                type="button"
                onClick={onBack}
                title={
                  backTarget.title ? `Back to ${backTarget.title}` : "Back"
                }
                className="sd-btn max-w-[260px]"
              >
                <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">
                  {backTarget.title ? `Back to ${backTarget.title}` : "Back"}
                </span>
              </button>
            ) : null}
            <span className="inline-flex shrink-0 items-center rounded-full border border-[var(--border)] bg-[color-mix(in_srgb,var(--panel)_90%,transparent)] backdrop-blur-[6px] px-2.5 py-1 text-[10.5px] font-[600] tracking-[0.04em] text-[var(--secondary)] uppercase">
              {providerName}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {trailerUrl ? (
              <button
                type="button"
                onClick={() => BrowserOpenURL(trailerUrl)}
                className="sd-btn"
              >
                <Play className="h-3.5 w-3.5" />
                Trailer
              </button>
            ) : null}
            {externalUrl ? (
              <button
                type="button"
                onClick={() => BrowserOpenURL(externalUrl)}
                className="sd-btn-accent"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Open on {providerName}
              </button>
            ) : null}
            {!hasError ? (
              <button
                type="button"
                onClick={onRefresh}
                disabled={loading}
                title="Refresh current show metadata"
                aria-label="Refresh current show metadata"
                className="sd-btn-icon disabled:cursor-not-allowed! disabled:opacity-55!"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${loading ? "animate-spin motion-reduce:animate-none" : ""}`}
                />
              </button>
            ) : null}
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close Show Details"
                className="sd-btn-icon"
              >
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>
        </div>

        <div
          className={
            hasError && !details
              ? "grid grid-cols-[minmax(0,1fr)] items-end gap-3"
              : "grid grid-cols-[96px_minmax(0,1fr)] items-end gap-4.5 max-[640px]:grid-cols-[76px_minmax(0,1fr)] max-[640px]:gap-3.5"
          }
        >
          {details ? (
            <MetadataArtwork
              src={posterUrl}
              alt={`${displayTitle} poster`}
              className="h-[138px]! w-[96px]! rounded-[9px]! border! border-[var(--border-strong)]! shadow-[0_12px_30px_rgb(0_0_0/44%)]! max-[640px]:h-[110px]! max-[640px]:w-[76px]!"
            />
          ) : hasError ? null : showSkeleton ? (
            <div className="sd-skeleton h-[138px] w-[96px] rounded-[9px] max-[640px]:h-[110px] max-[640px]:w-[76px]" />
          ) : (
            <div
              aria-hidden="true"
              className="h-[138px] w-[96px] rounded-[9px] border border-[var(--border)] bg-[color-mix(in_srgb,var(--surface)_50%,transparent)] max-[640px]:h-[110px] max-[640px]:w-[76px]"
            />
          )}

          <div className="flex min-w-0 flex-col gap-1.5 pb-0.5">
            <Dialog.Title className="text-[22px] leading-[1.18] font-[700] tracking-[-0.015em] text-[var(--text)] max-[640px]:text-[18px]">
              {displayTitle}
            </Dialog.Title>

            {secondarySubtitle ? (
              <p
                className="truncate text-[12px] text-[var(--secondary)]"
                title={secondarySubtitle}
              >
                {secondarySubtitle}
              </p>
            ) : hasError && !details && errorSubtitle ? (
              <p className="truncate text-[12px] text-[var(--muted)]">
                {errorSubtitle}
              </p>
            ) : showSkeleton && !details ? (
              <div className="sd-skeleton h-3.5 w-52" />
            ) : null}

            {details ? (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[var(--secondary)] tabular-nums">
                {metaParts.map((part, idx) => (
                  <Fragment key={part.text}>
                    {idx > 0 ? (
                      <span
                        aria-hidden="true"
                        className="select-none text-[var(--muted)]"
                      >
                        ·
                      </span>
                    ) : null}
                    <span
                      className={
                        part.strong
                          ? "font-[600] text-[var(--text)]"
                          : undefined
                      }
                    >
                      {part.text}
                    </span>
                  </Fragment>
                ))}
                {nextAiring ? (
                  <span className="ml-1 inline-flex items-center gap-1 rounded-full border border-[color-mix(in_srgb,var(--accent)_40%,var(--border))] bg-[color-mix(in_srgb,var(--accent)_12%,var(--surface))] px-2 py-0.5 text-[11px] font-[600] text-[color-mix(in_srgb,var(--accent)_78%,var(--text))]">
                    <Clock className="h-3 w-3" />
                    Ep {nextAiring.episode} in {nextAiring.countdown}
                  </span>
                ) : null}
              </div>
            ) : showSkeleton && !details ? (
              <div className="sd-skeleton mt-0.5 h-3.5 w-72" />
            ) : null}

            {details ? (
              <div className="flex flex-wrap items-center gap-2 pt-1 tabular-nums">
                {scoreBadge ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[color-mix(in_srgb,var(--accent)_45%,var(--border))] bg-[color-mix(in_srgb,var(--accent)_14%,var(--surface))] px-2.5 py-0.5 text-[11.5px] font-[650] text-[color-mix(in_srgb,var(--accent)_78%,var(--text))]">
                    <Star className="h-3.5 w-3.5" />
                    {scoreBadge}
                  </span>
                ) : null}
                {highlightRanking ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 py-0.5 text-[11.5px] font-[550] text-[var(--secondary)]">
                    <Trophy className="h-3 w-3 text-[var(--muted)]" />
                    {formatRankingSummary(highlightRanking)}
                  </span>
                ) : null}
                {details.popularity ? (
                  <span className="inline-flex items-center gap-1 text-[11.5px] text-[var(--secondary)]">
                    <Users className="h-3.5 w-3.5 text-[var(--muted)]" />
                    {details.popularity.toLocaleString()} members
                  </span>
                ) : null}
                {details.favourites ? (
                  <span className="inline-flex items-center gap-1 text-[11.5px] text-[var(--secondary)]">
                    <Heart className="h-3.5 w-3.5 text-[var(--muted)]" />
                    {details.favourites.toLocaleString()}
                  </span>
                ) : null}
              </div>
            ) : showSkeleton && !details ? (
              <div className="flex gap-2 pt-1">
                <div className="sd-skeleton h-6 w-32 rounded-full" />
                <div className="sd-skeleton h-6 w-40 rounded-full" />
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </header>
  );
}

export function ShowDetailsSkeleton() {
  return (
    <div
      className="grid gap-6 lg:grid-cols-[minmax(0,1.72fr)_minmax(270px,1fr)]"
      role="status"
      aria-label="Loading show details"
    >
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-2.5">
          <div className="sd-skeleton h-3 w-20" />
          <div className="sd-skeleton h-4 w-full max-w-[62ch]" />
          <div className="sd-skeleton h-4 w-[92%] max-w-[58ch]" />
          <div className="sd-skeleton h-4 w-[78%] max-w-[48ch]" />
        </div>
        <div className="flex flex-col gap-2.5 border-t border-[var(--border)] pt-5">
          <div className="sd-skeleton h-3 w-24" />
          <div className="grid gap-2.5 sm:grid-cols-2">
            <div className="sd-skeleton h-[72px] rounded-lg" />
            <div className="sd-skeleton h-[72px] rounded-lg" />
            <div className="sd-skeleton h-[72px] rounded-lg" />
            <div className="sd-skeleton h-[72px] rounded-lg" />
          </div>
        </div>
      </div>
      <div className="flex flex-col gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <div className="sd-skeleton h-3 w-28" />
        <div className="sd-skeleton h-4 w-full" />
        <div className="sd-skeleton h-4 w-full" />
        <div className="sd-skeleton h-4 w-full" />
        <div className="sd-skeleton h-4 w-4/5" />
        <div className="sd-skeleton mt-2 h-3 w-24" />
        <div className="sd-skeleton h-7 w-24" />
      </div>
    </div>
  );
}
