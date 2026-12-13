/**
 * The public Worker: the landing page and the join page, open to anyone. It is deliberately given no access to the
 * family data bucket or the approved-people database, so a bug here cannot expose family data.
 * (Phase 4 fills in the real landing and join pages.)
 */
import { pageLanding } from './pages';

const PAGES: Record<string, (m: string) => string> = { '/': pageLanding, '/join': pageLanding };

export default {
  async fetch(request: Request, env: { MEMBERS_URL?: string }): Promise<Response> {
    const { pathname } = new URL(request.url);
    const render = PAGES[pathname];
    if (render) {
      return new Response(render(env.MEMBERS_URL ?? '/'), {
        headers: { 'content-type': 'text/html; charset=utf-8', 'x-robots-tag': 'noindex, nofollow', 'x-content-type-options': 'nosniff', 'cache-control': 'no-store', 'x-frame-options': 'DENY' },
      });
    }
    return new Response('Not found', { status: 404 });
  },
} satisfies ExportedHandler<{ MEMBERS_URL?: string }>;
