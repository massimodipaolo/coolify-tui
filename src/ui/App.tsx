import { Box, Text, useApp, useInput, useWindowSize } from 'ink';
import { useCallback, useState } from 'react';
import type { Config } from '../config.js';
import type { Alert } from '../data/alerts.js';
import type { ControlAction, LogTarget, ResourceView, ServerView, Source, Store } from '../data/store.js';
import type { Deployment, VulnResource } from '../mcp/types.js';
import { Footer, type Prompt } from './Footer.js';
import { Header, TABS, type Tab } from './Header.js';
import { Help } from './Help.js';
import { move, useStoreState } from './hooks.js';
import { ListRow } from './ListRow.js';
import type { Sort } from './sort.js';
import { Activity, type ActivityTarget } from './screens/Activity.js';
import { Dashboard } from './screens/Dashboard.js';
import { Deployments } from './screens/Deployments.js';
import { initialResourcesUi, Resources, type ResourcesUi } from './screens/Resources.js';
import { Security } from './screens/Security.js';
import { Servers } from './screens/Servers.js';
import { DeploymentDetail } from './views/DeploymentDetail.js';
import { Logs } from './views/Logs.js';
import { ResourceDetail } from './views/ResourceDetail.js';
import { VulnDetail } from './views/VulnDetail.js';

const HEADER_H = 4;
const FOOTER_H = 3;

/** Screens opened on top of a tab; Esc goes back. */
type View =
  | { kind: 'resource'; key: string }
  | { kind: 'logs'; target: LogTarget }
  | { kind: 'deployment'; uuid: string }
  | { kind: 'vuln'; uuid: string; type: string; name: string };

const ALL_SOURCES: Source[] = ['deployments', 'history', 'servers', 'resources', 'meta', 'security'];

export function App({ store, cfg, onSwitchProfile }: { store: Store; cfg: Config; onSwitchProfile?: (name: string) => void }) {
  const s = useStoreState(store);
  const { columns, rows } = useWindowSize();
  const { exit } = useApp();
  const [tab, setTabState] = useState<Tab>('dashboard');
  const [stack, setStack] = useState<View[]>([]);
  const [server, setServer] = useState<string>();
  const [dashCursor, setDashCursor] = useState(0);
  const [resUi, setResUi] = useState<ResourcesUi>(initialResourcesUi);
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const [typed, setTyped] = useState('');
  const [help, setHelp] = useState(false);
  const [typing, setTypingState] = useState(false);
  const [secFocus, setSecFocus] = useState<string>();
  const [serverSort, setServerSort] = useState<Sort>({ col: 'name', desc: false });
  const [picker, setPicker] = useState<number | null>(null);
  const setTyping = useCallback((v: boolean) => setTypingState(v), []);

  const width = Math.max(40, columns);
  const bodyH = Math.max(5, rows - HEADER_H - FOOTER_H);
  const selectedServer = server ?? s.servers[0]?.uuid;
  const view = stack.at(-1);

  const setTab = (t: Tab) => {
    setStack([]);
    setTabState(t);
  };
  const push = (v: View) => setStack((st) => [...st, v]);
  const pop = () => setStack((st) => st.slice(0, -1));
  const ask = (p: Prompt) => {
    setTyped('');
    setPrompt(p);
  };

  useInput((input, key) => {
    if (prompt) {
      if (key.escape) {
        setPrompt(null);
        store.notify('Cancelled.');
        return;
      }
      if (prompt.confirmWord) {
        if (key.return) {
          setPrompt(null);
          if (typed.trim().toLowerCase() === prompt.confirmWord) prompt.onConfirm();
          else store.notify('Cancelled.');
        } else if (key.backspace || key.delete) setTyped((t) => t.slice(0, -1));
        else if (input && !key.ctrl && !key.meta) setTyped((t) => t + input);
        return;
      }
      setPrompt(null);
      if (input.toLowerCase() === 'y') prompt.onConfirm();
      else store.notify('Cancelled.');
      return;
    }
    if (help) {
      setHelp(false);
      return;
    }
    if (picker !== null) {
      const next = move(picker, cfg.profiles.length, key, input, 10);
      if (next !== undefined) return setPicker(next);
      if (key.return) {
        const p = cfg.profiles[picker];
        setPicker(null);
        if (p && p.name !== cfg.name) onSwitchProfile?.(p.name);
        return;
      }
      if (key.escape || input === 'P') setPicker(null);
      return;
    }
    if (typing || (tab === 'resources' && !view && resUi.typing)) return; // a text box gets the keys
    if (input === 'q') return exit();
    if (input === '?') return setHelp(true);
    if (input === 'u' && !view && tab !== 'activity') {
      store.notify('Refreshing…');
      for (const src of ALL_SOURCES) void store.refresh(src);
      return;
    }
    if (input === 'P' && onSwitchProfile && cfg.profiles.length > 1) {
      return setPicker(Math.max(0, cfg.profiles.findIndex((p) => p.name === cfg.name)));
    }
    const n = Number(input);
    if (n >= 1 && n <= TABS.length) return setTab(TABS[n - 1].id);
    if (key.tab) {
      const i = TABS.findIndex((t) => t.id === tab);
      setTab(TABS[(i + (key.shift ? TABS.length - 1 : 1)) % TABS.length].id);
    }
  });

  const screenActive = !prompt && !help && picker === null;

  // ---------- navigation ----------
  const openServer = (uuid: string) => {
    setServer(uuid);
    setTab('servers');
  };
  const showResources = (uuid: string) => {
    setResUi((u) => ({ ...u, server: uuid, cursorKey: undefined }));
    setTab('resources');
  };
  const openResource = (key: string) => push({ kind: 'resource', key });
  const openDeployment = (uuid: string) => push({ kind: 'deployment', uuid });
  const openLogs = (target: LogTarget) => push({ kind: 'logs', target });
  const openVuln = (v: { uuid: string; type: string; name: string }) => push({ kind: 'vuln', uuid: v.uuid, type: v.type, name: v.name });
  const openSecurity = (uuid?: string) => {
    setSecFocus(uuid);
    setTab('security');
    const v = uuid ? s.security.find((x) => x.uuid === uuid) : undefined;
    if (v) setTimeout(() => openVuln(v), 0);
  };
  const openAlert = (t: NonNullable<Alert['target']>) => {
    if (t.kind === 'server') openServer(t.uuid);
    else if (t.kind === 'resource') openResource(t.key);
    else if (t.kind === 'security') openSecurity(t.uuid);
    else openDeployment(t.uuid);
  };
  const openActivity = (t: ActivityTarget) => {
    if (t.deploymentUuid) {
      openDeployment(t.deploymentUuid);
      return true;
    }
    const r = t.resourceUuid ? s.resources.find((x) => x.uuid === t.resourceUuid) : undefined;
    if (r) openResource(r.key);
    return !!r;
  };
  const logsOf = (r: ResourceView) => {
    if (r.kind === 'service') openResource(r.key); // pick a container there
    else openLogs({ resource: r.kind, uuid: r.uuid, label: r.name });
  };

  // ---------- actions (each asks first) ----------
  const cleanup = store.canCleanup
    ? (srv: ServerView) => {
        const c = srv.cleanup;
        const extra = [c?.delete_unused_volumes && 'unused volumes', c?.delete_unused_networks && 'unused networks'].filter(Boolean);
        const keeps = c && !c.disable_application_image_retention ? ' (rollback images are kept)' : '';
        ask({
          message: `Run Docker cleanup on ${srv.name} now? Removes unused images${extra.length ? ', ' + extra.join(', ') : ''}${keeps}.`,
          onConfirm: () => void store.cleanup(srv.uuid),
        });
      }
    : undefined;

  const restart = store.canControl
    ? (items: ResourceView[]) => {
        const servers = [...new Set(items.map((x) => x.serverName))];
        const what = items.length === 1 ? items[0].name : `${items.length} resources`;
        ask({
          message: `Restart ${what} on ${servers.join(', ')}? Containers are recreated.`,
          confirmWord: items.length > 1 ? 'yes' : undefined,
          onConfirm: () => {
            setResUi((u) => ({ ...u, flags: new Set() }));
            void store.restart(items);
          },
        });
      }
    : undefined;

  const control = store.canControl
    ? (r: ResourceView, action: Exclude<ControlAction, 'restart'>) =>
        ask({
          message:
            action === 'stop'
              ? `Stop ${r.name} on ${r.serverName}? Its containers stay stopped until started again.`
              : `Start ${r.name} on ${r.serverName}?`,
          confirmWord: action === 'stop' ? 'stop' : undefined,
          onConfirm: () => void store.control([r], action),
        })
    : undefined;

  const deploy = store.canDeploy
    ? (r: ResourceView, force: boolean) =>
        ask({
          message: force
            ? `Rebuild ${r.name} from scratch (no build cache) and deploy it?`
            : `Queue a deployment of ${r.name}?`,
          onConfirm: () => void store.deploy(r, force),
        })
    : undefined;

  const proxyRestart = store.canProxy
    ? (srv: ServerView) =>
        ask({
          message: `Restart the proxy on ${srv.name}? Apps routed by it are unreachable for a few seconds.`,
          confirmWord: 'yes',
          onConfirm: () => void store.restartProxy(srv),
        })
    : undefined;

  const cancelDeployment = store.canCancel
    ? (d: Deployment) =>
        ask({
          message: `Cancel the ${d.status.replace('_', ' ')} deployment of ${d.application_name} on ${d.server_name}?`,
          onConfirm: () => void store.cancelDeployment(d),
        })
    : undefined;

  // ---------- body ----------
  let body;
  let crumb: string | undefined;
  let hints: string;
  const nav = `1-6/Tab screens${onSwitchProfile && cfg.profiles.length > 1 ? ' · P profile' : ''} · ? help · q quit`;

  if (help) {
    body = <Help height={bodyH} width={width} />;
    hints = 'any key closes the help';
  } else if (picker !== null) {
    body = (
      <Box flexDirection="column" paddingLeft={1}>
        <Text bold>Switch profile</Text>
        <Text dimColor>Each profile is a Coolify URL + token (one team). Set them as COOLIFY_&lt;NAME&gt;_API_URL / _API_KEY.</Text>
        <Text> </Text>
        {cfg.profiles.map((p, i) => (
          <ListRow key={p.name} selected={i === picker}>
            {p.name === cfg.name ? ' ● ' : '   '}
            {p.name.padEnd(20)} <Text dimColor>{p.baseUrl.replace(/^https?:\/\//, '')}</Text>
            {p.readonly ? <Text color="yellow"> read-only</Text> : null}
          </ListRow>
        ))}
      </Box>
    );
    hints = '↑↓ move · ⏎ switch · Esc cancel';
  } else if (view?.kind === 'vuln') {
    crumb = `security › ${view.name}`;
    body = (
      <VulnDetail
        s={s}
        store={store}
        target={view}
        width={width}
        height={bodyH}
        active={screenActive}
        onBack={pop}
        onOpenResource={openResource}
        setTyping={setTyping}
      />
    );
    hints = typing
      ? 'type to filter · ⏎ keep · Esc clear'
      : `↑↓ move · < > sort · I reverse · f filter · / search · [ ] page · o open resource · r reload · Esc back · ${nav}`;
  } else if (view?.kind === 'resource') {
    const r = s.resources.find((x) => x.key === view.key);
    crumb = r?.name ?? 'resource';
    body = r ? (
      <ResourceDetail
        s={s}
        store={store}
        resource={r}
        width={width}
        height={bodyH}
        active={screenActive}
        onBack={pop}
        onLogs={openLogs}
        onDeployment={openDeployment}
        onRestart={restart}
        onControl={control}
        onDeploy={deploy}
        onSecurity={(uuid) => {
          const v = s.security.find((x) => x.uuid === uuid);
          if (v) openVuln(v);
        }}
      />
    ) : (
      <Box />
    );
    {
      const acts = [
        restart && 'r restart',
        control && 's start · x stop',
        deploy && r?.kind === 'application' && 'd deploy · D rebuild',
        r && s.security.some((v) => v.uuid === r.uuid) && 'v vulns',
      ]
        .filter(Boolean)
        .join(' · ');
      hints =
        r?.kind === 'service'
          ? `↑↓ container · ⏎/l logs${acts ? ' · ' + acts : ''} · u reload · Esc back · ${nav}`
          : `${r?.kind === 'application' ? '↑↓ deployment · ⏎ open · ' : ''}l logs${acts ? ' · ' + acts : ''} · u reload · Esc back · ${nav}`;
    }
  } else if (view?.kind === 'logs') {
    crumb = `logs › ${view.target.label}`;
    body = <Logs store={store} target={view.target} width={width} height={bodyH} active={screenActive} onBack={pop} setTyping={setTyping} />;
    hints = typing
      ? 'type to filter · ⏎ keep · Esc clear'
      : `↑↓ PgUp PgDn g/G scroll · ←→ pan · f follow · t timestamps · / filter · r reload · Esc back · ${nav}`;
  } else if (view?.kind === 'deployment') {
    crumb = 'deployment';
    body = (
      <DeploymentDetail
        s={s}
        store={store}
        uuid={view.uuid}
        baseUrl={cfg.baseUrl}
        width={width}
        height={bodyH}
        active={screenActive}
        onBack={pop}
        onOpenResource={openResource}
        onCancel={cancelDeployment}
      />
    );
    hints = `↑↓ PgUp PgDn scroll · ←→ pan · ⏎ open app${cancelDeployment ? ' · x cancel' : ''} · r reload · Esc back · ${nav}`;
  } else if (tab === 'dashboard') {
    body = (
      <Dashboard
        s={s}
        width={width}
        height={bodyH}
        active={screenActive}
        cursor={dashCursor}
        setCursor={setDashCursor}
        onSelectServer={setServer}
        onOpenServer={openServer}
        onOpenAlert={openAlert}
        sort={serverSort}
        setSort={setServerSort}
      />
    );
    hints = `↑↓ move · ⏎ open · C M D F L N sort by cpu/mem/disk/free/load/name · < > I sort · u refresh · ${nav}`;
  } else if (tab === 'servers') {
    body = (
      <Servers
        s={s}
        store={store}
        width={width}
        height={bodyH}
        active={screenActive}
        selected={selectedServer}
        onSelect={setServer}
        onOpen={showResources}
        onCleanup={cleanup}
        onProxyRestart={proxyRestart}
        sort={serverSort}
        setSort={setServerSort}
      />
    );
    hints = `↑↓ move · ⏎ resources${cleanup ? ' · c cleanup' : ''}${proxyRestart ? ' · p restart proxy' : ''} · C M D F L N < > I sort · u refresh · ${nav}`;
  } else if (tab === 'resources') {
    body = (
      <Resources
        s={s}
        ui={resUi}
        setUi={setResUi}
        width={width}
        height={bodyH}
        active={screenActive}
        onRestart={restart}
        onOpen={(r) => openResource(r.key)}
        onLogs={store.canLogs ? logsOf : undefined}
      />
    );
    hints = resUi.typing
      ? 'type to filter · ⏎ keep · Esc clear'
      : `⏎ details · l logs · space flag · a all${restart ? ' · r restart' : ''} · / filter · g group · < > sort · I reverse · Esc clear · u refresh · ${nav}`;
  } else if (tab === 'security') {
    body = (
      <Security
        key={secFocus ?? 'security'}
        s={s}
        width={width}
        height={bodyH}
        active={screenActive}
        onOpen={(v: VulnResource) => openVuln(v)}
        setTyping={setTyping}
        focus={secFocus}
      />
    );
    hints = typing ? 'type to filter · ⏎ keep · Esc clear' : `⏎ vulnerabilities · f show · / filter · < > sort · I reverse · Esc clear · u refresh · ${nav}`;
  } else if (tab === 'activity') {
    body = <Activity s={s} store={store} width={width} height={bodyH} active={screenActive} setTyping={setTyping} onOpen={openActivity} />;
    hints = typing
      ? 'type a search · ⏎ search · Esc cancel'
      : `⏎ open · f source · / search · < > sort · I reverse · [ ] page · r reload · Esc clear · ${nav}`;
  } else {
    body = (
      <Deployments
        s={s}
        store={store}
        width={width}
        height={bodyH}
        active={screenActive}
        onOpen={openDeployment}
        onCancel={cancelDeployment}
        setTyping={setTyping}
      />
    );
    hints = typing
      ? 'type to filter · ⏎ keep · Esc clear'
      : `⏎ details${cancelDeployment ? ' · x cancel' : ''} · f all/failed/active · / filter · < > sort · I reverse · Esc clear · ${nav}`;
  }

  return (
    <Box flexDirection="column" width={width} height={rows}>
      <Header s={s} cfg={cfg} tab={tab} width={width} crumb={crumb} />
      <Box height={bodyH} width={width} overflow="hidden">
        {body}
      </Box>
      <Footer width={width} prompt={prompt} typed={typed} message={s.message} hints={hints} />
    </Box>
  );
}
