import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Circle,
  Clock3,
  KeyRound,
  Loader2,
  PlugZap,
  XCircle,
} from "lucide-react";

export type SourceStatusItem = {
  name: string;
  description: string;
  status:
    | "online"
    | "offline"
    | "warning"
    | "credentials"
    | "configured"
    | "not-configured"
    | "checking"
    | "error"
    | "not-checked";
  message: string;
  latencyMs: number;
  lastSuccessfulCheck?: string;
  udpStatus?: SourceStatusItem["status"];
  udpMessage?: string;
  logo?: string;
  skipDuringCheck?: boolean;
};

type SourceStatusTabProps = {
  sources: SourceStatusItem[];
  checking: boolean;
  onCheckAll: () => void;
};

const SUCCESS = "text-[var(--success)]!";
const WARNING = "text-[var(--warning)]!";
const ERROR = "text-[var(--danger)]!";
const MUTED = "text-[var(--muted)]!";
const ACCENT = "text-[var(--accent-text)]!";

function statusLabel(status: SourceStatusItem["status"]) {
  switch (status) {
    case "online":
      return "Online";
    case "configured":
      return "Configured";
    case "not-configured":
      return "Not Configured";
    case "credentials":
      return "Credential Required";
    case "warning":
      return "Warning";
    case "offline":
      return "Offline";
    case "checking":
      return "Checking";
    case "error":
      return "Error";
    case "not-checked":
      return "Not Checked";
  }
}

function effectiveStatus(source: SourceStatusItem): SourceStatusItem["status"] {
  const message = source.message.trim().toLowerCase();
  const genuineFailure =
    message.startsWith("connection failed") ||
    message.startsWith("request failed") ||
    message.startsWith("validation failed") ||
    message.includes("timed out") ||
    message.includes("network error") ||
    message.includes("http error");

  if (genuineFailure) return "error";
  return source.status;
}

function statusColor(status: SourceStatusItem["status"]) {
  switch (status) {
    case "online":
    case "configured":
      return SUCCESS;
    case "credentials":
    case "not-configured":
    case "warning":
      return WARNING;
    case "offline":
    case "error":
      return ERROR;
    case "checking":
      return ACCENT;
    case "not-checked":
      return MUTED;
  }
}

function messageColor(source: SourceStatusItem, checking: boolean) {
  if (checking) return source.skipDuringCheck ? WARNING : MUTED;

  switch (effectiveStatus(source)) {
    case "offline":
    case "error":
      return ERROR;
    case "warning":
    case "credentials":
    case "not-configured":
      return WARNING;
    default:
      return MUTED;
  }
}

function detailColor(source: SourceStatusItem, checking: boolean) {
  if (checking && !source.skipDuringCheck) return MUTED;

  switch (effectiveStatus(source)) {
    case "offline":
    case "error":
      return ERROR;
    case "warning":
    case "credentials":
    case "not-configured":
      return WARNING;
    default:
      return MUTED;
  }
}

function StatusIndicator({ status }: { status: SourceStatusItem["status"] }) {
  switch (status) {
    case "online":
    case "configured":
      return <CheckCircle2 aria-hidden="true" />;
    case "checking":
      return <Loader2 className="animate-spin" aria-hidden="true" />;
    case "credentials":
    case "not-configured":
      return <KeyRound aria-hidden="true" />;
    case "warning":
      return <AlertTriangle aria-hidden="true" />;
    case "offline":
    case "error":
      return <XCircle aria-hidden="true" />;
    case "not-checked":
      return <Circle aria-hidden="true" />;
  }
}

function DetailIndicator({
  source,
  checking,
}: {
  source: SourceStatusItem;
  checking: boolean;
}) {
  if (checking && !source.skipDuringCheck) {
    return <Clock3 aria-hidden="true" />;
  }

  if (source.message.toLowerCase().includes("timed out")) {
    return <Clock3 aria-hidden="true" />;
  }

  return <Activity aria-hidden="true" />;
}

function formatLastSuccessfulCheck(value?: string) {
  if (!value) return "Never";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Never";
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}
function SourceLogo({ source }: { source: SourceStatusItem }) {
  const frameClasses =
    "grid h-7! min-h-7! max-h-7! w-7! min-w-7! max-w-7! flex-[0_0_28px]! place-items-center! overflow-hidden! rounded-[6px] border border-[var(--border)] bg-[var(--surface-2,var(--surface2))] p-0.5! text-[var(--secondary)]!";

  if (source.logo) {
    return (
      <span className={frameClasses}>
        <img
          className="block! h-[22px]! min-h-0! max-h-[22px]! w-[22px]! min-w-0! max-w-[22px]! object-contain! object-center!"
          src={source.logo}
          alt=""
        />
      </span>
    );
  }

  return (
    <span
      className={`${frameClasses} text-[8px]! leading-none! font-[750]!`}
      aria-hidden="true"
    >
      {source.name.slice(0, 2).toUpperCase()}
    </span>
  );
}

export function SourceStatusTab({
  sources,
  checking,
  onCheckAll,
}: SourceStatusTabProps) {
  return (
    <div className="source-status-tab grid w-full min-w-0 gap-[14px]">
      <div className="flex min-h-[34px] items-start justify-between gap-[18px] max-[720px]:grid">
        <div className="min-w-0">
          <h3 className="m-0 text-[15px] leading-[19px] font-[650] text-[var(--text)]">
            Source Status
          </h3>
          <p className="mt-[3px] mb-0 text-[11.5px] leading-[17px] text-[var(--muted)]">
            Check metadata services, credentials and response latency.
          </p>
        </div>

        <button
          type="button"
          className="mt-0! inline-flex h-[34px]! min-h-[34px]! w-auto! min-w-[148px]! flex-none! items-center! justify-center! gap-[7px]! rounded-md! border! border-[var(--accent)]! bg-[var(--accent)]! px-3! py-[5px]! text-xs! font-[600]! whitespace-nowrap! text-[var(--on-accent)]! hover:border-[var(--accent-hover)]! hover:bg-[var(--accent-hover)]! disabled:cursor-default! disabled:opacity-[0.72]! max-[720px]:justify-self-start"
          disabled={checking}
          onClick={onCheckAll}
        >
          {checking ? (
            <Loader2
              className="h-[18px]! w-[18px]! animate-spin stroke-[2.1]!"
              aria-hidden="true"
            />
          ) : (
            <PlugZap className="h-[15px]! w-[15px]!" aria-hidden="true" />
          )}
          Check All Sources
        </button>
      </div>

      <div className="grid w-full min-w-0 grid-cols-2 gap-[10px] pb-0 max-[720px]:grid-cols-1">
        {sources.map((source) => {
          const activelyChecking = checking && !source.skipDuringCheck;
          const displayedStatus = effectiveStatus(source);
          const message = checking
            ? source.skipDuringCheck
              ? "Skipped, provider key is not configured"
              : "Checking service..."
            : source.message ||
              source.description ||
              statusLabel(source.status);

          return (
            <article
              key={source.name}
              className="grid w-full min-w-0 grid-rows-[auto_auto] gap-[11px] rounded-[9px] border border-[var(--border)] bg-[var(--surface)] px-[14px] py-[13px] text-[var(--text)] shadow-[inset_0_1px_rgb(255_255_255_/_3%),0_1px_2px_rgb(0_0_0_/_10%)] transition-[border-color,background,box-shadow] duration-150 [[data-theme=light]_&]:shadow-[inset_0_1px_rgb(255_255_255_/_75%),0_1px_3px_rgb(0_0_0_/_8%)]"
            >
              <div className="flex min-w-0 items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-[11px]">
                  <SourceLogo source={source} />
                  <strong
                    className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap text-[13px] leading-[18px] font-[650] text-[var(--text)]"
                    title={source.name}
                  >
                    {source.name}
                  </strong>
                </div>

                <span
                  className={`grid h-6 w-6 min-w-6 flex-[0_0_24px] place-items-center transition-[color,opacity] duration-150 [&_svg]:h-5! [&_svg]:w-5! [&_svg]:stroke-[2]! ${
                    activelyChecking ? MUTED : statusColor(displayedStatus)
                  }`}
                  title={
                    activelyChecking ? "Checking" : statusLabel(displayedStatus)
                  }
                  aria-label={
                    activelyChecking ? "Checking" : statusLabel(displayedStatus)
                  }
                >
                  {activelyChecking ? null : (
                    <StatusIndicator status={displayedStatus} />
                  )}
                </span>
              </div>

              <div className="grid min-h-[27px] min-w-0 grid-cols-[16px_minmax(0,1fr)_auto] items-center gap-2 border-t border-[var(--border)] pt-[10px]">
                <span
                  className={`grid h-4 w-4 place-items-center [&_svg]:h-[14px]! [&_svg]:w-[14px]! [&_svg]:stroke-[2]! ${detailColor(
                    source,
                    checking,
                  )}`}
                  aria-hidden="true"
                >
                  <DetailIndicator source={source} checking={checking} />
                </span>

                <span
                  className={`min-w-0 overflow-hidden text-ellipsis whitespace-nowrap text-[10.5px] leading-[15px] ${messageColor(
                    source,
                    checking,
                  )}`}
                  title={message}
                >
                  {message}
                </span>

                {!checking && source.latencyMs > 0 && (
                  <small className="whitespace-nowrap text-[10px] leading-[15px] text-[var(--muted)]! [font-variant-numeric:tabular-nums]">
                    {source.latencyMs} ms
                  </small>
                )}
              </div>
              <div className="grid min-w-0 grid-cols-[16px_minmax(0,1fr)] items-center gap-2 border-t border-[var(--border)] pt-[10px]">
                <span
                  className={`grid h-4 w-4 place-items-center [&_svg]:h-[14px]! [&_svg]:w-[14px]! [&_svg]:stroke-[2]! ${MUTED}`}
                  aria-hidden="true"
                >
                  <Clock3 />
                </span>
                <span
                  className="min-w-0 text-[10.5px] leading-[15px] text-[var(--muted)]"
                  title={formatLastSuccessfulCheck(source.lastSuccessfulCheck)}
                >
                  Last successful check:{" "}
                  {formatLastSuccessfulCheck(source.lastSuccessfulCheck)}
                </span>
              </div>
              {source.name === "AniDB" && source.udpStatus && (
                <div className="grid min-w-0 grid-cols-[16px_minmax(0,1fr)] items-center gap-2 border-t border-[var(--border)] pt-[10px]">
                  <span
                    className={`grid h-4 w-4 place-items-center [&_svg]:h-[14px]! [&_svg]:w-[14px]! ${statusColor(source.udpStatus)}`}
                  >
                    <StatusIndicator status={source.udpStatus} />
                  </span>
                  <span
                    className="min-w-0 text-[10.5px] leading-[15px] text-[var(--muted)]"
                    title={source.udpMessage}
                  >
                    UDP episode titles:{" "}
                    {source.udpMessage || statusLabel(source.udpStatus)}
                  </span>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
