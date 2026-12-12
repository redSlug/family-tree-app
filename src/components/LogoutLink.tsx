/** "Log out" for the hosted site (Cloudflare Access ends the session). Not shown when running locally. */
export function LogoutLink() {
  const host = window.location.hostname;
  if (!host.endsWith('.workers.dev')) return null;
  const home = `${window.location.protocol}//${host.replace('-members.', '.')}/`;
  return (
    <a className="btn" href={`/cdn-cgi/access/logout?returnTo=${encodeURIComponent(home)}`} title="Sign out of this site">
      Log out
    </a>
  );
}
