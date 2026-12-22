export type ZohoDataCentre = {
  /** The suffix stored on the credential as `server_location` */
  serverLocation: string;
  accountsHost: string;
  calendarHost: string;
};

function dataCentre(serverLocation: string, domain = `zoho.${serverLocation}`): ZohoDataCentre {
  return { serverLocation, accountsHost: `accounts.${domain}`, calendarHost: `calendar.${domain}` };
}

// A fixed list, because the location arrives in the callback URL and requests carry secrets to these hosts.
const DATA_CENTRES = new Map(
  [
    dataCentre("com"),
    dataCentre("eu"),
    dataCentre("in"),
    dataCentre("com.au"),
    dataCentre("jp"),
    dataCentre("ca", "zohocloud.ca"),
    dataCentre("sa"),
    dataCentre("uk"),
    dataCentre("ae"),
    dataCentre("sg"),
  ].map((centre) => [centre.serverLocation, centre])
);

// Zoho sends a location code in the callback, which differs from the domain suffix for these two.
const LOCATION_ALIASES = new Map([
  ["us", "com"],
  ["au", "com.au"],
]);

/** Accepts a callback location code or a stored suffix. Returns null for anything unknown. */
export function resolveZohoDataCentre(value?: string | null): ZohoDataCentre | null {
  const location = value || "com";
  return DATA_CENTRES.get(LOCATION_ALIASES.get(location) ?? location) ?? null;
}
