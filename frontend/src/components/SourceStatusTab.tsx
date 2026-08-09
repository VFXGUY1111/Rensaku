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
  logo?: string;
  skipDuringCheck?: boolean;
};

type SourceStatusTabProps = {
  sources: SourceStatusItem[];
  checking: boolean;
  onCheckAll: () => void;
};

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

function StatusIndicator({ status }: { status: SourceStatusItem["status"] }) {
  switch (status) {
    case "online":
    case "configured":
      return <CheckCircle2 aria-hidden="true" />;
    case "checking":
      return <Loader2 aria-hidden="true" />;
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

function SourceLogo({ source }: { source: SourceStatusItem }) {
  if (source.logo) {
    return (
      <span className="source-status-logo">
        <img src={source.logo} alt="" />
      </span>
    );
  }

  return (
    <span
      className="source-status-logo source-status-logo-fallback"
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
    <div className="source-status-tab">
      <div className="source-status-header">
        <div className="settings-heading">
          <h3>Source Status</h3>
          <p>Check metadata services, credentials and response latency.</p>
        </div>

        <button
          type="button"
          className="primary source-status-check-button"
          disabled={checking}
          onClick={onCheckAll}
        >
          {checking ? (
            <Loader2
              className="source-status-check-spinner"
              aria-hidden="true"
            />
          ) : (
            <PlugZap aria-hidden="true" />
          )}
          Check All Sources
        </button>
      </div>

      <div className="source-status-grid">
        {sources.map((source) => (
          <article
            key={source.name}
            className={`source-status-card source-status-${source.status} ${
              checking && !source.skipDuringCheck
                ? "source-status-checking-active"
                : ""
            }`}
          >
            <div className="source-status-card-header">
              <div className="source-status-identity">
                <SourceLogo source={source} />
                <strong title={source.name}>{source.name}</strong>
              </div>

              <span
                className={`source-status-indicator source-status-indicator-${source.status}`}
                title={
                  checking && !source.skipDuringCheck
                    ? "Checking"
                    : statusLabel(source.status)
                }
                aria-label={
                  checking && !source.skipDuringCheck
                    ? "Checking"
                    : statusLabel(source.status)
                }
              >
                {checking && !source.skipDuringCheck ? null : (
                  <StatusIndicator status={source.status} />
                )}
              </span>
            </div>

            <div className="source-status-message-row">
              <span
                className="source-status-message-icon source-status-message-icon-detail"
                aria-hidden="true"
              >
                <DetailIndicator source={source} checking={checking} />
              </span>

              <span
                className={`source-status-message ${
                  checking
                    ? source.skipDuringCheck
                      ? "source-status-message-warning"
                      : "source-status-message-checking"
                    : source.status === "offline" || source.status === "error"
                      ? "source-status-message-error"
                      : source.status === "warning" ||
                          source.status === "credentials" ||
                          source.status === "not-configured"
                        ? "source-status-message-warning"
                        : "source-status-message-normal"
                }`}
                title={
                  checking
                    ? source.skipDuringCheck
                      ? "Skipped, provider key is not configured"
                      : "Checking service..."
                    : source.message || source.description
                }
              >
                {checking
                  ? source.skipDuringCheck
                    ? "Skipped, provider key is not configured"
                    : "Checking service..."
                  : source.message ||
                    source.description ||
                    statusLabel(source.status)}
              </span>

              {!checking && source.latencyMs > 0 && (
                <small className="source-status-latency">
                  {source.latencyMs} ms
                </small>
              )}
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
