export type ProviderFailure = {
  provider: string;
  operation: string;
  title: string;
  message: string;
  actions: string[];
  technicalMessage: string;
  responseCode?: string;
  responseMeaning?: string;
  retryAllowed: boolean;
  requestsStopped: boolean;
};

const secretPatterns = [
  /(pass(?:word)?|token|session|api[_ -]?key|client[_ -]?secret)\s*[=:]\s*[^\s&,;]+/gi,
  /([?&](?:pass|password|token|session|s|apikey|api_key)=)[^&\s]+/gi,
];

export function redactProviderError(value: unknown): string {
  let text = String(value ?? "Unknown provider error");
  for (const pattern of secretPatterns) {
    text = text.replace(
      pattern,
      (_match, prefix: string) => `${prefix}=[REDACTED]`,
    );
  }
  return text.replace(/^Error:\s*/i, "").trim();
}

export function providerFailureFromError(
  provider: string,
  operation: string,
  error: unknown,
): ProviderFailure {
  const technicalMessage = redactProviderError(error);
  const normalized = technicalMessage.toLowerCase();
  const blocked =
    normalized.includes("temporarily blocked") ||
    normalized.includes("client banned") ||
    normalized.includes("code 504");
  const invalidLogin =
    normalized.includes("username or password was rejected") ||
    normalized.includes("login failed") ||
    normalized.includes("code 500");
  const outdatedClient =
    normalized.includes("client version is outdated") ||
    normalized.includes("code 503");
  const missingCredentials =
    normalized.includes("credentials") && normalized.includes("required");

  if (provider === "AniDB" && blocked) {
    return {
      provider,
      operation,
      title: "AniDB episode titles could not be loaded",
      message:
        "AniDB temporarily blocked this UDP client. AniLoom stopped additional requests to avoid extending the block.",
      actions: [
        "Do not retry repeatedly during this AniLoom session.",
        "Wait before trying again.",
        "Verify that the client identifier is registered and approved for AniDB UDP use.",
      ],
      technicalMessage,
      responseCode: "504",
      responseMeaning: "CLIENT BANNED",
      retryAllowed: false,
      requestsStopped: true,
    };
  }

  if (provider === "AniDB" && invalidLogin) {
    return {
      provider,
      operation,
      title: "AniDB could not sign in",
      message: "AniDB rejected the configured username or password.",
      actions: [
        "Check the AniDB username and password in Settings.",
        "Save the settings, then try loading episode titles again.",
      ],
      technicalMessage,
      responseCode: "500",
      responseMeaning: "LOGIN FAILED",
      retryAllowed: true,
      requestsStopped: false,
    };
  }

  if (provider === "AniDB" && outdatedClient) {
    return {
      provider,
      operation,
      title: "AniDB client registration was not accepted",
      message: "AniDB rejected the configured client version or registration.",
      actions: [
        "Verify the AniLoom AniDB client registration.",
        "Check the configured client identifier and version before retrying.",
      ],
      technicalMessage,
      responseCode: "503",
      responseMeaning: "CLIENT VERSION OUTDATED",
      retryAllowed: false,
      requestsStopped: true,
    };
  }

  if (provider === "AniDB" && missingCredentials) {
    return {
      provider,
      operation,
      title: "AniDB account details are required",
      message:
        "AniLoom needs the client identifier, AniDB username, and session password to load episode titles.",
      actions: ["Open Settings, complete the AniDB fields, and save changes."],
      technicalMessage,
      retryAllowed: true,
      requestsStopped: false,
    };
  }

  return {
    provider,
    operation,
    title: `${provider} could not complete the request`,
    message:
      "The provider request failed. Review the technical details or try again later.",
    actions: [
      "Check the provider settings and network connection before retrying.",
    ],
    technicalMessage,
    retryAllowed: true,
    requestsStopped: false,
  };
}

export function providerFailureTechnicalText(failure: ProviderFailure): string {
  return [
    `Provider: ${failure.provider}`,
    `Operation: ${failure.operation}`,
    failure.responseCode ? `Response code: ${failure.responseCode}` : "",
    failure.responseMeaning ? `Meaning: ${failure.responseMeaning}` : "",
    `Retry allowed: ${failure.retryAllowed ? "Yes" : "No"}`,
    `Additional requests stopped: ${failure.requestsStopped ? "Yes" : "No"}`,
    `Message: ${failure.technicalMessage}`,
  ]
    .filter(Boolean)
    .join("\n");
}
