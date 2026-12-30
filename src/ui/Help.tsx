import { Box, Text } from 'ink';

const SECTIONS: [string, [string, string][]][] = [
  [
    'Everywhere',
    [
      ['1-6 / Tab', 'switch screen (Shift+Tab back)'],
      ['Esc', 'back from a detail screen'],
      ['↑↓ jk PgUp PgDn', 'move (Home / End: first / last)'],
      ['< > (or s) · I', 'lists: sort by the previous / next column · reverse it'],
      ['u', 'refresh everything now'],
      ['P', 'switch profile (team / instance), when several are set'],
      ['?', 'this help (any key closes)'],
      ['q / Ctrl+C', 'quit'],
    ],
  ],
  [
    'Dashboard',
    [
      ['Enter', 'open the selected server, or what a “Needs attention” item is about'],
      ['C M D F L N', 'sort servers by CPU, memory, disk, free disk, load, name (again: reverse)'],
    ],
  ],
  [
    'Servers',
    [
      ['Enter', 'show the server’s resources'],
      ['c', 'run Coolify’s Docker cleanup on the server (asks to confirm)'],
      ['p', 'restart the server’s proxy (type “yes”; routed apps blip)'],
    ],
  ],
  [
    'Resource details',
    [
      ['Enter / l', 'open a deployment (apps) · logs of a container (services)'],
      ['r / s / x', 'restart · start · stop (type “stop”), all ask to confirm'],
      ['d / D', 'deploy the app · rebuild without cache, then deploy'],
      ['v', 'its image vulnerabilities'],
    ],
  ],
  [
    'Deployments',
    [
      ['Enter', 'deployment details with the end of the build output'],
      ['x', 'cancel a queued or running deployment (asks to confirm)'],
      ['f', 'show all, failed only, or active only'],
      ['/', 'filter by app, server, commit or status'],
    ],
  ],
  [
    'Logs',
    [
      ['↑ ↓ PgUp PgDn g G', 'scroll (scrolling up pauses follow)'],
      ['← →', 'pan long lines'],
      ['f / t / r', 'follow on/off (every 3s) · timestamps on/off · reload'],
      ['/', 'filter lines'],
    ],
  ],
  [
    'Resources',
    [
      ['Enter', 'resource details (deployments, containers, settings)'],
      ['l', 'container logs (for a service: pick the container in its details)'],
      ['space', 'flag / unflag'],
      ['a', 'flag / unflag everything visible'],
      ['r', 'restart the flagged resources, or the selected one (asks to confirm)'],
      ['/', 'filter by text (name, project, server, status, domain); Enter keeps, Esc clears'],
      ['g', 'group by server, by project, or none (one list across servers)'],
      ['Esc', 'clear the server filter, then the text filter'],
    ],
  ],
  [
    'Security',
    [
      ['Enter', 'scanned images and vulnerabilities of the resource'],
      ['f', 'show problems, everything, or one status · in details: fix / KEV / critical'],
      ['/ · [ ]', 'filter · previous / next page of findings'],
    ],
  ],
  [
    'Activity (audit log)',
    [
      ['f', 'changes (hides MCP read calls) · everything · one source'],
      ['/', 'search the log (Enter runs it)'],
      ['Enter', 'open the resource or deployment of the event'],
    ],
  ],
];

const LEGEND: [string, string][] = [
  ['UPTIME', 'time since the last finished deployment or restart (the API has no container start time)'],
  ['↻', 'the app restarted by itself (e.g. crash): same container, disk space not freed'],
  ['restart', 'Coolify restart: recreates the containers, which frees what they wrote to disk'],
  ['cleanup', 'Coolify’s Docker cleanup: removes unused images (rollback images are kept unless disabled)'],
  ['sparklines', 'last 24 hours, from Sentinel metrics (servers without metrics show “metrics off”)'],
  ['KEV · ☣', 'known exploited vulnerabilities (CISA list) · ☣ Coolify flags the resource as exploited'],
];

function Section({ title, keys }: { title: string; keys: [string, string][] }) {
  return (
    <Box flexDirection="column">
      <Text color="cyan">{title}</Text>
      {keys.map(([k, d]) => (
        <Text key={k} wrap="truncate">
          {'  '}
          <Text bold>{k.padEnd(20)}</Text>
          {d}
        </Text>
      ))}
    </Box>
  );
}

function Legend() {
  return (
    <Box flexDirection="column">
      <Text color="cyan">Legend</Text>
      {LEGEND.map(([k, d]) => (
        <Text key={k} wrap="truncate">
          {'  '}
          <Text bold>{k.padEnd(12)}</Text>
          {d}
        </Text>
      ))}
    </Box>
  );
}

/** Keys and legend; two columns when the terminal is wide enough. */
export function Help({ height, width }: { height: number; width: number }) {
  const two = width >= 140;
  const split = 5; // Everywhere, Dashboard, Servers, Resource details, Deployments | the rest, Legend
  const left = two ? SECTIONS.slice(0, split) : SECTIONS;
  const right = two ? SECTIONS.slice(split) : [];
  return (
    <Box height={height} width={width} paddingX={1} overflow="hidden">
      <Box flexDirection="column" width={two ? Math.floor(width / 2) - 1 : width - 2}>
        {left.map(([title, keys]) => (
          <Section key={title} title={title} keys={keys} />
        ))}
        {two ? null : <Legend />}
      </Box>
      {two ? (
        <Box flexDirection="column" width={Math.ceil(width / 2) - 1} paddingLeft={1}>
          {right.map(([title, keys]) => (
            <Section key={title} title={title} keys={keys} />
          ))}
          <Text> </Text>
          <Legend />
        </Box>
      ) : null}
    </Box>
  );
}
