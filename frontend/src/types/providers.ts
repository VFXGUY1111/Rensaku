export type ProviderCapability = {
  label: string;
  value: string;
  supported: boolean;
};

export type ProviderSelectOption = {
  credential?: string;
  bestFor: string;
  provides: string[];
  limitation?: string;
  configured: boolean;
  website: string;
  domain: string;
  category: string;
  overview: string;
  rensakuBehavior: string[];
  capabilities: ProviderCapability[];
  privacy: string;
  cachePolicy: string;
  brandColor: string;
  supportsShowDetails?: boolean;
};

export function supportsEpisodeTitles(
  capabilities: ProviderCapability[],
  mediaType?: string,
) {
  if (mediaType?.trim().toLowerCase() === "movie") return false;
  return capabilities.some(
    (capability) =>
      capability.label === "Episode titles" && capability.supported,
  );
}
