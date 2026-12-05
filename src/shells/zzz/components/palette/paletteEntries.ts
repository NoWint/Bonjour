import type { GameInstance } from '../../../../shared/api';

export interface NavigationItem {
  id: string;
  label: string;
  path: string;
  shortcut?: string;
}

export interface PaletteEntry {
  id: string;
  label: string;
  detail: string;
  kind: 'instance' | 'navigation' | 'setting' | 'marketplace';
  path: string;
  terms?: string;
}

const SETTINGS = [
  ['sec-account', 'account', 'login microsoft offline'],
  ['sec-java', 'java', 'runtime jdk jre jvm'],
  ['sec-memory', 'memory', 'ram heap'],
  ['sec-launch-behavior', 'launch', 'startup'],
  ['sec-data-dir', 'data', 'directory folder storage'],
  ['sec-theme', 'theme', 'appearance colors tokyo night'],
] as const;

type Translate = (key: string, params?: Record<string, string>) => string;

export function createPaletteEntries(
  navigation: NavigationItem[],
  instances: GameInstance[],
  t: Translate,
): PaletteEntry[] {
  const instanceEntries: PaletteEntry[] = [...instances]
    .sort((a, b) => (b.last_played ?? '').localeCompare(a.last_played ?? '') || a.name.localeCompare(b.name))
    .map((instance) => ({
      id: `instance:${instance.id}`,
      label: instance.name,
      detail: [instance.version_id, instance.loader_type].filter(Boolean).join(' / '),
      terms: instance.tags?.join(' '),
      kind: 'instance',
      path: `/instances/${encodeURIComponent(instance.id)}`,
    }));
  return [
    ...instanceEntries,
    ...navigation.map((item): PaletteEntry => ({
      id: `nav:${item.id}`,
      label: item.label,
      detail: '',
      terms: item.id.replace(/_/g, ' '),
      kind: 'navigation',
      path: item.path,
    })),
    ...SETTINGS.map(([section, key, terms]): PaletteEntry => ({
      id: section,
      label: t(`searchPalette.${key}`),
      detail: t(`searchPalette.${key}Desc`),
      terms,
      kind: 'setting',
      path: `/settings?section=${section}`,
    })),
  ];
}

function normalize(text: string) {
  return text.normalize('NFKC').toLowerCase();
}

function matchScore(text: string, token: string): number {
  if (text === token) return 80;
  if (text.startsWith(token)) return 50;
  if (text.includes(token)) return 25;
  if (token.length < 3) return 0;

  let offset = 0;
  for (const char of token) {
    const index = text.indexOf(char, offset);
    if (index === -1) return 0;
    offset = index + char.length;
  }
  return 5;
}

export function searchPalette(entries: PaletteEntry[], query: string): PaletteEntry[] {
  const normalized = normalize(query.trim());
  if (!normalized) {
    const recent = entries.filter((entry) => entry.kind === 'instance').slice(0, 5);
    const navigation = entries.filter((entry) => entry.kind !== 'instance');
    return [...recent, ...navigation].slice(0, 12);
  }

  const tokens = normalized.split(/\s+/);
  return entries.flatMap((entry) => {
    const label = normalize(entry.label);
    const metadata = normalize(`${entry.detail} ${entry.terms ?? ''}`);
    const scores = tokens.map((token) => Math.max(matchScore(label, token), matchScore(metadata, token) / 2));
    if (scores.some((score) => score === 0)) return [];
    const score = scores.reduce((total, next) => total + next, 0) + (label === normalized ? 100 : 0);
    return [{ entry, score }];
  })
    .sort((a, b) => b.score - a.score)
    .slice(0, 30)
    .map(({ entry }) => entry);
}
