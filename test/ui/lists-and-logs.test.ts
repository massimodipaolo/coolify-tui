import { expect, it, describe } from 'vitest';
import { app, KEY, open } from '../helpers/screen.js';

describe('deployments', () => {
  it('shows all, failed or active ones', async () => {
    const { press, sees } = await open();
    await press('4');
    await sees('10 shown', 'New product page', 'rollback');
    await press('f');
    await sees('Show failed', '1 shown', 'Upgrade to Node 24');
    await press('f');
    await sees('Show active', '2 shown');
    await press(KEY.esc, '/', 'avif', KEY.enter);
    await sees('Show all', '1 shown', 'Support AVIF');
    await press(KEY.esc, '>', 'I');
    await sees('10 shown');
  });
  it('cancels a running one, after y; a finished one can not be cancelled', async () => {
    const { press, sees, text } = await open();
    await press('4', KEY.end, 'x');
    expect(text()).not.toContain('[y/N]');
    await press(KEY.home, KEY.down, 'x');
    await sees('Cancel the in progress deployment of shop-api on web-01? [y/N]');
    await press('y');
    expect(app.calls.cancelDeployment).toHaveBeenCalledWith(expect.objectContaining({ application_name: 'shop-api' }));
  });
  it('the details scroll through the build output', async () => {
    const { press, sees, gone, text } = await open();
    await press('4', KEY.enter);
    await sees('force rebuild', 'https://coolify.example.com/project/x/deployment/y', 'build step 60', 'tail, last');
    await press('g');
    await sees('lines 1-');
    await gone('build step 60');
    await press(KEY.right);
    expect(text()).toContain('→ 20');
    await press(KEY.left, 'G', KEY.up, KEY.pageUp, KEY.pageDown, KEY.down);
    await sees('build step 60');
    await press('x');
    await sees('Cancel the in progress deployment');
    await press('n', KEY.enter);
    await sees('acme/shop @ main'); // its app
  });
  it('shows why one could not load', async () => {
    const s = await open();
    app.calls.deployment.mockRejectedValue(new Error('Deployment not found'));
    await s.press('4', KEY.enter);
    await s.sees('✘ Deployment not found');
  });
});

describe('logs', () => {
  const openLogs = async (log?: string | Error) => {
    const s = await open();
    if (log instanceof Error) app.calls.logs.mockRejectedValue(log);
    else if (log !== undefined) app.calls.logs.mockResolvedValue(log);
    await s.press('3', '/', 'shop-api', KEY.enter, 'l');
    return s;
  };
  it('timestamps, filter, pause', async () => {
    const { press, sees, gone } = await openLogs();
    await sees('14:00:01 listening on :3000', 'following');
    await press('t');
    await gone('14:00:01');
    await press('/', 'error', KEY.enter);
    await sees('(1 match)', 'ERROR boom');
    await gone('listening on');
    await press(KEY.esc); // first the filter, then the screen
    await sees('listening on', 'Logs shop-api');
    await press('f');
    await sees('paused');
    await press(KEY.esc);
    await sees('Showing 1/14');
  });
  it('scrolling up pauses; r reloads', async () => {
    const { press, sees } = await openLogs(Array.from({ length: 200 }, (_, i) => `row ${i + 1}.`).join('\n'));
    await sees('row 200.');
    await press(KEY.up, KEY.pageUp);
    await sees('paused', 'of 200');
    await press('g');
    await sees('row 1.', 'lines 1-');
    await press(KEY.pageDown, KEY.down, 'G', KEY.right);
    await sees('last', '→ 20');
    const before = app.calls.logs.mock.calls.length;
    await press(KEY.left, 'r');
    await sees('row 200.');
    expect(app.calls.logs.mock.calls.length).toBeGreaterThan(before);
  });
  it('no lines, and no permission', async () => {
    const { sees } = await openLogs('');
    await sees('No log lines.');
    app.close();
    const denied = await openLogs(new Error('Missing ability: read:sensitive'));
    await denied.sees('logs need a token with the read:sensitive permission');
  });
});

describe('security', () => {
  it('shows the problems, or everything', async () => {
    const { press, sees, gone } = await open();
    await press('5');
    await sees('3 update now', '6 shown', 'Update the image to the latest version.', '☣ update now');
    await press('f');
    await sees('8 shown', 'shop-postgres');
    await press(KEY.esc, '/', 'gitea', KEY.enter);
    await sees('Filter /gitea', 'build-01');
    await gone('uptime-kuma');
  });
  it('lists the vulnerabilities of an image: filter, search, pages', async () => {
    const { press, sees, gone } = await open();
    await press('5', KEY.enter);
    await sees('CVE-2026-0001', 'KEV', 'no fix', '3 shown of 250', 'page 1/2');
    await press(']');
    await sees('page 2/2');
    await press('[', 'f');
    await sees('page 1/2');
    expect(app.calls.vulnDetail).toHaveBeenLastCalledWith(expect.objectContaining({ uuid: 'umami' }), expect.objectContaining({ state: 'fixed' }));
    await press('f', 'f', 'f'); // known exploited: filtered here, not by Coolify
    await sees('1 shown of 250');
    await gone('CVE-2026-0002');
    await press(KEY.esc, '/', 'openssl', KEY.enter);
    await sees('Search /openssl');
    expect(app.calls.vulnDetail).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ search: 'openssl' }));
    await press(KEY.esc, '>', KEY.down);
    await sees('(this page)');
    await press(KEY.esc);
    await sees('6 shown');
  });
  it('without scans it says so', async () => {
    const { press, sees } = await open({ patch: { security: [] } });
    await press('5');
    await sees('No scan results');
  });
});

describe('activity', () => {
  it('shows the changes, then every event, by page', async () => {
    const { press, sees } = await open();
    await press('6');
    await sees('10 shown', 'Health check changed', 'branch: main', '198.51.100.7');
    await press('f');
    await sees('2 shown of 150', 'page 1/2');
    await press(']');
    await sees('page 2/2');
    expect(app.calls.auditEvents).toHaveBeenLastCalledWith({ source: undefined, search: undefined, page: 2, perPage: 100 });
    await press('f');
    await sees('page 1/2');
    expect(app.calls.auditEvents).toHaveBeenLastCalledWith(expect.objectContaining({ source: 'ui', page: 1 }));
  });
  it('searches the log', async () => {
    const { press, sees } = await open();
    await press('6', '/', 'deploy', KEY.enter);
    await sees('Search /deploy');
    expect(app.calls.auditChanges).toHaveBeenLastCalledWith('deploy');
    await press('/', 'x', KEY.esc);
    await sees('Search /deploy');
    await press(KEY.esc);
    await sees('Search —');
  });
  it('opens the resource or the deployment of an event', async () => {
    const { press, sees } = await open();
    app.calls.auditChanges.mockResolvedValue([
      { id: 3, event: 'x.y', source: 'ui', level: 'info', created_at: '2026-01-15T14:00:00Z', metadata: { deployment_uuid: 'd' } },
      { id: 2, event: 'server.cleanup', source: 'ui', level: 'info', created_at: '2026-01-15T13:00:00Z', resource_uuid: 'nowhere' },
      { id: 1, event: 'a.b', source: 'ui', level: 'warning', created_at: '2026-01-15T12:00:00Z', metadata: { application_uuid: 'blog-production' } },
    ] as never);
    await press('6', KEY.down, KEY.enter);
    await sees('Nothing to open for this event.');
    await press(KEY.down, KEY.enter);
    await sees('› blog');
    await press(KEY.esc, KEY.home, KEY.enter);
    await sees('Build output');
  });
  it('shows why the log could not load', async () => {
    const { press, sees } = await open();
    app.calls.auditChanges.mockRejectedValue(new Error('Forbidden'));
    await press('6');
    await sees('✘ Forbidden');
  });
});
