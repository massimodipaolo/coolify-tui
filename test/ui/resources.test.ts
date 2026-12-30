import { expect, it, describe } from 'vitest';
import { NOW, security } from '../../scripts/sample-data.js';
import { app, KEY, open } from '../helpers/screen.js';

describe('resources', () => {
  it('filters while typing; letters are text, not commands', async () => {
    const { press } = await open();
    await press('3', '/', 'quizx', KEY.backspace);
    await expect(app).toShow('/quiz', 'Nothing matches the filter');
    await press(KEY.esc, '/', 'staging', KEY.enter);
    await expect(app).toShow('Filter /staging', 'Showing 1/14');
    await press(KEY.esc);
    await expect(app).toShow('Showing 14/14');
  });
  it('groups by server, by project or not at all', async () => {
    const { press, text } = await open();
    await press('3');
    const seen = [];
    for (let i = 0; i < 3; i++) {
      seen.push([/Group (\w+)/.exec(text())![1], (text().match(/▸/g) ?? []).length]);
      await press('g');
    }
    expect(seen.sort()).toEqual([['none', 0], ['project', 5], ['server', 4]]);
  });
  it('restarts the current one with y', async () => {
    const { press } = await open();
    await press('3', '/', 'shop-worker', KEY.enter, 'r');
    await expect(app).toShow('Restart shop-worker on web-01? Containers are recreated. [y/N]');
    await press('y');
    expect(app.calls.restart).toHaveBeenCalledWith([expect.objectContaining({ name: 'shop-worker' })]);
  });
  it('restarts several only after typing yes, then clears the flags', async () => {
    const { press } = await open();
    await press('3', '/', 'umami', KEY.enter, 'a', KEY.esc, '/', 'blog', KEY.enter, ' ');
    await expect(app).toShow('Flagged 2');
    await press('r');
    await expect(app).toShow('Restart 2 resources on web-01?', 'Type “yes”');
    await press('y', 'e', 's', KEY.enter);
    expect(app.calls.restart.mock.calls[0]).toEqual([[expect.objectContaining({ name: 'blog' }), expect.objectContaining({ name: 'umami' })]]);
    await expect(app).toShow('Flagged 0');
    await press('a', 'a');
    await expect(app).toShow('Flagged 0');
  });
  it('shows how each action went', async () => {
    const { press } = await open({ patch: { actions: { 'web-01:blog-production': { state: 'error', message: 'Missing perm', at: NOW } } } });
    await press('3');
    await expect(app).toShow('✘ Missing perm');
  });
  it('l opens the logs of an app, and the containers of a service', async () => {
    const { press } = await open();
    await press('3', '/', 'shop-api', KEY.enter, 'l');
    await expect(app).toShow('Logs shop-api', 'WARN slow query');
    await press(KEY.esc, '/', KEY.esc, '/', 'umami', KEY.enter, 'l');
    await expect(app).toShow('Containers (2)', 'umami:2', 'postgres:16');
    await press(KEY.down, 'l');
    await expect(app).toShow('Logs umami › pg');
    expect(app.calls.logs).toHaveBeenLastCalledWith({ resource: 'service_database', uuid: 'c2', parentUuid: 'umami-production', label: 'umami › pg' }, expect.any(Number));
  });
});

describe('one resource', () => {
  const openResource = async (name: string, o = {}) => {
    const s = await open(o);
    await s.press('3', '/', name, KEY.enter, KEY.enter);
    return s;
  };
  it('an app: its settings, deployments and actions', async () => {
    const { press } = await openResource('shop-worker');
    await expect(app).toShow('acme/shop @ main', 'on /healthz', 'memory 512M · cpus —', '2 automatic restart(s), last crash 3h ago', 'Recent deployments (3)', '↻ crash');
    await press('d');
    await expect(app).toShow('Queue a deployment of shop-worker? [y/N]');
    await press('y', 'D');
    await expect(app).toShow('from scratch');
    await press('y', 'r', 'y');
    expect(app.calls.deploy.mock.calls.map((c) => (c as unknown[])[1])).toEqual([false, true]);
    expect(app.calls.restart).toHaveBeenCalledTimes(1);
    await press('s'); // already running: nothing to start
    await expect(app).not.toShow('[y/N]');
    await press(KEY.down, KEY.enter);
    await expect(app).toShow('Build output');
  });
  it('an app from a Docker image, with everything out of the ordinary', async () => {
    const { press } = await open();
    app.calls.resourceDetail.mockResolvedValue({
      kind: 'application',
      app: {
        uuid: 'x', name: 'x', status: 'running:unhealthy', description: 'Internal blog', build_pack: 'dockerimage', docker_registry_image_name: 'ghcr.io/acme/blog', base_directory: '/web', ports_mappings: '8080:80',
        health_check_enabled: true, health_check_port: '9000', limits_cpus: '2', restart_count: 5, restart_limit_reached: true, last_online_at: '2026-01-15T14:00:00Z', is_maintenance_enabled: true,
      },
    } as never);
    await press('3', '/', 'blog', KEY.enter, KEY.enter);
    await expect(app).toShow('Internal blog', 'ghcr.io/acme/blog:latest', 'dir /web', 'mapped 8080:80', 'on /:9000', 'memory — · cpus 2', '5 automatic restart(s) · restart limit reached', '32m ago', 'Maintenance');
  });
  it('stop needs the word stop', async () => {
    const { press } = await openResource('shop-postgres');
    await expect(app).toShow('postgres:17', 'yes, port 5433');
    await press('x');
    await expect(app).toShow('Stop shop-postgres on db-01?', 'Type “stop”');
    await press('y', 'e', 's', KEY.enter);
    expect(app.calls.control).not.toHaveBeenCalled();
    await press('x', 's', 't', 'o', 'p', KEY.enter);
    expect(app.calls.control).toHaveBeenCalledWith([expect.objectContaining({ name: 'shop-postgres' })], 'stop');
  });
  it('a stopped one can be started, not stopped', async () => {
    const s = await open();
    app.calls.resourceDetail.mockResolvedValue({ kind: 'application', app: { uuid: 'x', name: 'x', status: 'exited' } } as never);
    await s.press('3', '/', 'image-resizer', KEY.enter, KEY.enter);
    await expect(app).toShow('off (status shows “unknown”)');
    await s.press('x');
    expect(s.text()).not.toContain('Stop image-resizer');
    await s.press('s', 'y');
    expect(app.calls.control).toHaveBeenCalledWith([expect.objectContaining({ name: 'image-resizer' })], 'start');
  });
  it('v opens its vulnerabilities, Esc comes back', async () => {
    const { press } = await openResource('umami', { patch: { security: [{ ...security[0], uuid: 'umami-production' }] } });
    await expect(app).toShow('☣ update now · 3 critical');
    await press('v');
    await expect(app).toShow('CVE-2026-0001');
    await press('o');
    await expect(app).toShow('Containers (2)');
    await press(KEY.esc, KEY.esc);
    await expect(app).toShow('› umami', 'Containers (2)');
  });
  it('shows why the details could not load', async () => {
    const s = await open();
    app.calls.resourceDetail.mockRejectedValue(new Error('Resource not found'));
    await s.press('3', KEY.enter);
    await expect(app).toShow('✘ Resource not found');
  });
});
