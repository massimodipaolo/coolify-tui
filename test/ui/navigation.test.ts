import { expect, it, describe, vi } from 'vitest';
import { NOW, servers } from '../../scripts/sample-data.js';
import { app, KEY, open } from '../helpers/screen.js';
import { config, setState } from '../helpers/store.js';

describe('moving around', () => {
  it('every tab opens with its number, Tab and Shift+Tab', async () => {
    const { press } = await open();
    await expect(app).toShow('Acme', '4/4 up', '13 running, 1 down', 'Needs attention (8)');
    for (const [key, text] of [['2', 'Docker cleanup'], ['3', 'Showing 14/14'], ['4', '1 building, 1 queued'], ['5', 'KEV'], ['6', 'Show changes']]) {
      await press(key);
      await expect(app).toShow(text);
    }
    await press(KEY.tab);
    await expect(app).toShow('Needs attention');
    await press(KEY.shiftTab);
    await expect(app).toShow('Show changes');
  });
  it('? opens the help and any key closes it', async () => {
    const { press } = await open();
    await press('?');
    await expect(app).toShow('any key closes the help');
    await press('3'); // closes, does not change tab
    await expect(app).not.toShow('any key closes the help');
    await expect(app).toShow('Needs attention');
  });
  it('u refreshes every part', async () => {
    const { press } = await open();
    await press('u');
    await expect(app).toShow('Refreshing…');
    expect(app.calls.refresh.mock.calls).toHaveLength(6);
  });
  it('fits narrow and short terminals', async () => {
    const { press, text } = await open({ columns: 80, rows: 24 });
    for (const tab of ['1', '2', '3', '4', '5', '6']) {
      await press(tab);
      const lines = text().trimEnd().split('\n');
      expect(lines.length).toBeLessThanOrEqual(24);
      expect(Math.max(...lines.map((l) => l.length))).toBeLessThanOrEqual(80);
    }
  });
});

describe('sorting', () => {
  // [tab, columns, a row that must stay on the screen]
  it.each([['1', 8, 'db-01'], ['2', 8, 'db-01'], ['3', 5, 'umami'], ['4', 7, 'Year in review'], ['5', 10, 'uptime-kuma'], ['6', 5, 'Sam']])(
    'tab %s: > goes through every column and back, I reverses',
    async (tab, columns, row) => {
      const { press, text } = await open({ columns: 200 });
      await press(tab);
      const arrows = () => /[A-Z][A-Z 0-9h]*[▲▼]|[▲▼][A-Z]+|sort [\w ]+ [▲▼]/.exec(text().split('\n').slice(4).join('\n'))?.[0];
      const first = arrows();
      const seen = new Set([first]);
      for (let i = 1; i < columns; i++) {
        await press('>');
        seen.add(arrows());
        expect(text()).toContain(row);
      }
      expect(seen.size).toBe(columns);
      await press('>');
      const back = arrows();
      await press('I');
      expect(arrows()).not.toBe(back);
      const column = (a = '') => a.replace(/[▲▼]|sort/g, '').trim().toLowerCase();
      expect(column(arrows())).toBe(column(first));
    },
  );
});

describe('dashboard', () => {
  it('shows the splash until there is data, and connection errors', async () => {
    await open({ patch: { servers: [], resources: [], security: [], activeDeployments: [], failedDeployments: [], updated: {} } });
    await expect(app).toShow('Loading servers…');
    setState(app.store, { connectError: 'Unauthorized (401): check COOLIFY_API_KEY.' });
    await expect(app).toShow('✘ Unauthorized (401)', 'Not connected');
  });
  it('sorts with the top-style keys', async () => {
    const { press, text } = await open();
    const first = () => /● (\S+-0\d)/.exec(text())![1];
    expect(first()).toBe('build-01');
    await press('D');
    expect(first()).toBe('web-01'); // the fullest disk
    await press('D');
    expect(first()).toBe('db-01');
    await press('N', '>');
    expect(first()).toBe('build-01'); // CPU
  });
  it('Enter opens the server, then its resources', async () => {
    const { press } = await open();
    await press(KEY.down, KEY.enter);
    await expect(app).toShow('IP 192.0.2.12');
    await press(KEY.enter);
    await expect(app).toShow('Server db-01', 'Showing 3/14');
    await press(KEY.esc);
    await expect(app).toShow('Server all', 'Showing 14/14');
  });
  it.each([
    [0, 'image-resizer', 'Tools/production'], [1, 'umami', 'security › umami'],
  ])('alert %d opens %s', async (n, title, text) => {
    const { press } = await open();
    await press(KEY.down, KEY.down, KEY.down, KEY.down, ...Array<string>(n).fill(KEY.down), KEY.enter);
    await expect(app).toShow(title, text);
  });
  it('says when all is well', async () => {
    await open({ patch: { servers: [servers[1]], resources: [], security: [], activeDeployments: [], failedDeployments: [] } });
    await expect(app).toShow('✔ All good.');
  });
});

describe('servers', () => {
  it('shows the details of the selected one', async () => {
    const { press } = await open();
    await press('2', KEY.end);
    await expect(app).toShow('IP 192.0.2.14', 'proxy traefik running', 'Ubuntu 24.04 LTS', 'daily at 00:00', 'keeps rollback images', '58%→52%', 'image-resizer', 'shop.example.com');
  });
  it.each([['0 * * * *', 'hourly'], ['*/15 * * * *', 'every 15 min'], ['0 3 * * 1', '0 3 * * 1']])('cleanup schedule %s reads "%s"', async (cron, text) => {
    const cleanup = { ...servers[0].cleanup!, docker_cleanup_frequency: cron, force_docker_cleanup: true, delete_unused_volumes: true, disable_application_image_retention: true };
    const { press } = await open({ patch: { servers: [{ ...servers[0], cleanup }] } });
    await press('2');
    await expect(app).toShow(`schedule ${text} · above 80% · forced · removes rollback images · volumes yes`);
    await press('c');
    await expect(app).toShow('Removes unused images, unused volumes, unused networks. [y/N]');
  });
  it('copes with a server that gives nothing', async () => {
    const bare = { uuid: 'x', name: 'old-01', ip: '192.0.2.99', is_reachable: false, is_usable: false, cleanupRuns: [], metricsError: 'metrics off' };
    const { press } = await open({ patch: { servers: [{ ...bare, job: { state: 'failed', message: 'no space', at: NOW } }] } });
    await press('2');
    await expect(app).toShow('unreachable', 'Metrics are off', 'cleanup from this console: no space');
  });
  it('cleanup asks first; anything but y cancels', async () => {
    const { press } = await open();
    await press('2', 'c');
    await expect(app).toShow('Run Docker cleanup on build-01 now? Removes unused images, unused networks (rollback images are kept). [y/N]');
    await press('n');
    await expect(app).toShow('Cancelled.');
    expect(app.calls.cleanup).not.toHaveBeenCalled();
    await press('c', 'y');
    expect(app.calls.cleanup).toHaveBeenCalledWith('build-01');
  });
  it('the proxy restarts only after typing yes', async () => {
    const { press } = await open();
    await press('2', 'p');
    await expect(app).toShow('Type “yes” and press Enter');
    await press('n', 'o', KEY.enter);
    await expect(app).toShow('Cancelled.');
    await press('p', 'y', 'e', 'z', KEY.backspace, 's', KEY.enter);
    expect(app.calls.restartProxy).toHaveBeenCalledTimes(1);
    await press('p', 'y', 'e', 's', KEY.esc);
    expect(app.calls.restartProxy).toHaveBeenCalledTimes(1);
  });
});

describe('read-only', () => {
  it('no action has a key or a hint', async () => {
    const { press, text } = await open({ cfg: config({ readonly: true }) });
    await expect(app).toShow('read-only');
    await press('2', 'c', 'p');
    expect(text()).not.toMatch(/\[y\/N\]|Type “|cleanup ·|restart proxy/);
    await press('3', 'r');
    expect(text()).not.toMatch(/\[y\/N\]|r restart/);
    await press(KEY.enter, 'r', 's', 'x', 'd', 'D');
    expect(text()).not.toMatch(/\[y\/N\]|Type “|r restart|x stop|d deploy/);
    await press('4', 'x');
    expect(text()).not.toMatch(/\[y\/N\]|x cancel/);
    for (const f of [app.calls.control, app.calls.restart, app.calls.deploy, app.calls.cleanup, app.calls.restartProxy, app.calls.cancelDeployment]) expect(f).not.toHaveBeenCalled();
  });
});

describe('profiles', () => {
  const profile = (name: string, readonly = false) => ({ name, baseUrl: `https://${name}.example.com`, apiKey: 'k', servers: [], readonly });
  const cfg = config({ profiles: [profile('default'), profile('staging', true)] });
  it('P picks another one', async () => {
    const onSwitchProfile = vi.fn();
    const { press, line } = await open({ cfg, onSwitchProfile });
    await expect(app).toShow('[default]');
    await press('P');
    await expect(app).toShow('Switch profile', '● default');
    expect(line('staging.example.com')).toContain('read-only');
    await press(KEY.enter); // the current one
    await expect(app).not.toShow('Switch profile');
    expect(onSwitchProfile).not.toHaveBeenCalled();
    await press('P', KEY.down, KEY.enter);
    expect(onSwitchProfile).toHaveBeenCalledWith('staging');
    await press('P', KEY.esc);
    await expect(app).not.toShow('Switch profile');
  });
  it('with one profile there is nothing to pick', async () => {
    const { press, text } = await open({ onSwitchProfile: vi.fn() });
    await press('P');
    expect(text()).not.toMatch(/Switch profile|P profile/);
  });
});
