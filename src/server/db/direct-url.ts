/**
 * The same database without Neon's connection pooler (`ep-name-pooler.region…` is `ep-name.region…`
 * direct); any other URL comes back as it was. Migrations need it: they take a session-level
 * advisory lock, and behind the pooler the session outlives the client, so the lock can stay taken
 * after a build is done and hold up the next one.
 */
export function directDatabaseUrl(url: string): string {
  if (!URL.canParse(url)) return url;
  const { hostname } = new URL(url);
  return url.replace(hostname, hostname.replace(/^([^.]+)-pooler(\..*\.neon\.tech)$/, "$1$2"));
}
