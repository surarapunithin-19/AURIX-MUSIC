export type BuiltInAvatarGroup = 'Characters' | 'Vibes' | 'Abstract' | 'Series Vibes';

export interface BuiltInAvatarMeta {
  id: string;
  name: string;
  group: BuiltInAvatarGroup;
  bgFrom: string;
  bgTo: string;
  accent: string;
  secondary: string;
  skin?: string;
}

export const BUILT_IN_AVATAR_GROUPS: readonly BuiltInAvatarGroup[] = [
  'Characters',
  'Vibes',
  'Abstract',
  'Series Vibes',
] as const;

export const BUILT_IN_AVATARS: readonly BuiltInAvatarMeta[] = [
  // ── Characters (8) ─────────────────────────────────────────────────
  {
    id: 'char-detective',
    name: 'Detective',
    group: 'Characters',
    bgFrom: '#2C3E50',
    bgTo: '#16222E',
    accent: '#D4A373',
    secondary: '#94D2BD',
    skin: '#F2C6A0',
  },
  {
    id: 'char-hacker',
    name: 'Hacker',
    group: 'Characters',
    bgFrom: '#102A2E',
    bgTo: '#091418',
    accent: '#2EE59D',
    secondary: '#1F3A42',
    skin: '#E8B89A',
  },
  {
    id: 'char-chef',
    name: 'Chef',
    group: 'Characters',
    bgFrom: '#7C2D12',
    bgTo: '#451A03',
    accent: '#FFF8F0',
    secondary: '#FB7185',
    skin: '#F3C6A5',
  },
  {
    id: 'char-astronaut',
    name: 'Astronaut',
    group: 'Characters',
    bgFrom: '#1E1B4B',
    bgTo: '#0F172A',
    accent: '#38BDF8',
    secondary: '#F8FAFC',
  },
  {
    id: 'char-samurai',
    name: 'Samurai',
    group: 'Characters',
    bgFrom: '#6D1D26',
    bgTo: '#2E0D12',
    accent: '#F59E0B',
    secondary: '#1F2937',
    skin: '#F0C5A2',
  },
  {
    id: 'char-pirate',
    name: 'Pirate',
    group: 'Characters',
    bgFrom: '#134E4A',
    bgTo: '#092626',
    accent: '#FBBF24',
    secondary: '#EF4444',
    skin: '#E0AC88',
  },
  {
    id: 'char-wizard',
    name: 'Wizard',
    group: 'Characters',
    bgFrom: '#4C1D95',
    bgTo: '#221048',
    accent: '#FDE047',
    secondary: '#A78BFA',
    skin: '#F3C6A5',
  },
  {
    id: 'char-superhero',
    name: 'Superhero',
    group: 'Characters',
    bgFrom: '#1D4ED8',
    bgTo: '#1E1B4B',
    accent: '#EF4444',
    secondary: '#FACC15',
    skin: '#EAC09E',
  },

  // ── Vibes (8) ──────────────────────────────────────────────────────
  {
    id: 'vibe-headphones',
    name: 'Headphones',
    group: 'Vibes',
    bgFrom: '#312E81',
    bgTo: '#181830',
    accent: '#38BDF8',
    secondary: '#C084FC',
    skin: '#ECC19E',
  },
  {
    id: 'vibe-guitarist',
    name: 'Guitarist',
    group: 'Vibes',
    bgFrom: '#9A3412',
    bgTo: '#431407',
    accent: '#FDBA74',
    secondary: '#FDE047',
    skin: '#E2AF8A',
  },
  {
    id: 'vibe-dj',
    name: 'DJ',
    group: 'Vibes',
    bgFrom: '#581C87',
    bgTo: '#1F0C36',
    accent: '#22D3EE',
    secondary: '#F472B6',
    skin: '#D69E7A',
  },
  {
    id: 'vibe-rockstar',
    name: 'Rockstar',
    group: 'Vibes',
    bgFrom: '#881337',
    bgTo: '#310817',
    accent: '#FB7185',
    secondary: '#FDE047',
    skin: '#F2C5A5',
  },
  {
    id: 'vibe-dancer',
    name: 'Dancer',
    group: 'Vibes',
    bgFrom: '#0F766E',
    bgTo: '#083344',
    accent: '#F472B6',
    secondary: '#5EEAD4',
    skin: '#E4B18C',
  },
  {
    id: 'vibe-gamer',
    name: 'Gamer',
    group: 'Vibes',
    bgFrom: '#1E293B',
    bgTo: '#0B1120',
    accent: '#A855F7',
    secondary: '#4ADE80',
    skin: '#F0C4A2',
  },
  {
    id: 'vibe-bookworm',
    name: 'Bookworm',
    group: 'Vibes',
    bgFrom: '#365314',
    bgTo: '#1A2E05',
    accent: '#FDE68A',
    secondary: '#A3E635',
    skin: '#F2C6A0',
  },
  {
    id: 'vibe-coolcat',
    name: 'Cool Cat',
    group: 'Vibes',
    bgFrom: '#92400E',
    bgTo: '#451A03',
    accent: '#FDE047',
    secondary: '#18181B',
  },

  // ── Abstract (8) ───────────────────────────────────────────────────
  {
    id: 'abs-sunburst',
    name: 'Sunburst',
    group: 'Abstract',
    bgFrom: '#D97757',
    bgTo: '#8B3A24',
    accent: '#FFF2E2',
    secondary: '#FDBA74',
  },
  {
    id: 'abs-blob',
    name: 'Warm Pebble',
    group: 'Abstract',
    bgFrom: '#1F3A3D',
    bgTo: '#0E1F22',
    accent: '#E07A5F',
    secondary: '#F4D58D',
  },
  {
    id: 'abs-circles',
    name: 'Prism Discs',
    group: 'Abstract',
    bgFrom: '#1E293B',
    bgTo: '#0F172A',
    accent: '#38BDF8',
    secondary: '#FB923C',
  },
  {
    id: 'abs-spiral',
    name: 'Spiral',
    group: 'Abstract',
    bgFrom: '#3B2F63',
    bgTo: '#1C1635',
    accent: '#F9A8D4',
    secondary: '#93C5FD',
  },
  {
    id: 'abs-arcs',
    name: 'Stacked Arcs',
    group: 'Abstract',
    bgFrom: '#2B2118',
    bgTo: '#15100B',
    accent: '#F59E0B',
    secondary: '#F97316',
  },
  {
    id: 'abs-orb',
    name: 'Luminous Orb',
    group: 'Abstract',
    bgFrom: '#0F2942',
    bgTo: '#071321',
    accent: '#67E8F9',
    secondary: '#A78BFA',
  },
  {
    id: 'abs-starburst',
    name: 'Star Burst',
    group: 'Abstract',
    bgFrom: '#4A1D2F',
    bgTo: '#240B16',
    accent: '#FDBA74',
    secondary: '#FDE047',
  },
  {
    id: 'abs-waves',
    name: 'Wave Rings',
    group: 'Abstract',
    bgFrom: '#0E3B43',
    bgTo: '#061D22',
    accent: '#5EEAD4',
    secondary: '#38BDF8',
  },

  // ── Series Vibes (16 — generic genre archetypes, cinematic palettes) ─
  // Crime & mafia (4)
  {
    id: 'sv-crime-boss',
    name: 'Crime Boss',
    group: 'Series Vibes',
    bgFrom: '#3B0D12',
    bgTo: '#140507',
    accent: '#D4AF37',
    secondary: '#991B1B',
    skin: '#E6B89C',
  },
  {
    id: 'sv-mad-chemist',
    name: 'Mad Chemist',
    group: 'Series Vibes',
    bgFrom: '#0D3B38',
    bgTo: '#081C1B',
    accent: '#FACC15',
    secondary: '#2DD4BF',
    skin: '#E2B694',
  },
  {
    id: 'sv-undercover-cop',
    name: 'Undercover Cop',
    group: 'Series Vibes',
    bgFrom: '#16324F',
    bgTo: '#0B1829',
    accent: '#FB923C',
    secondary: '#FDE047',
    skin: '#ECC1A1',
  },
  {
    id: 'sv-street-gangster',
    name: 'Street Crew',
    group: 'Series Vibes',
    bgFrom: '#4C1D24',
    bgTo: '#18090D',
    accent: '#E2E8F0',
    secondary: '#F97316',
    skin: '#C88D68',
  },

  // Heist & thriller (4)
  {
    id: 'sv-heist-crew',
    name: 'Heist Operative',
    group: 'Series Vibes',
    bgFrom: '#1C1917',
    bgTo: '#09090B',
    accent: '#DC2626',
    secondary: '#F8FAFC',
  },
  {
    id: 'sv-master-hacker',
    name: 'Master Hacker',
    group: 'Series Vibes',
    bgFrom: '#071E26',
    bgTo: '#030B10',
    accent: '#22D3EE',
    secondary: '#34D399',
    skin: '#D9AD8B',
  },
  {
    id: 'sv-spy',
    name: 'Secret Agent',
    group: 'Series Vibes',
    bgFrom: '#1F2937',
    bgTo: '#090D16',
    accent: '#F59E0B',
    secondary: '#F8FAFC',
    skin: '#EEC2A0',
  },
  {
    id: 'sv-noir-detective',
    name: 'Noir Sleuth',
    group: 'Series Vibes',
    bgFrom: '#18181B',
    bgTo: '#050507',
    accent: '#FB923C',
    secondary: '#38BDF8',
    skin: '#D7AD8E',
  },

  // Fantasy & sci-fi (4)
  {
    id: 'sv-dragon-queen',
    name: 'Ember Monarch',
    group: 'Series Vibes',
    bgFrom: '#450A0A',
    bgTo: '#180404',
    accent: '#F59E0B',
    secondary: '#F1F5F9',
    skin: '#F5CFB4',
  },
  {
    id: 'sv-medieval-knight',
    name: 'Iron Knight',
    group: 'Series Vibes',
    bgFrom: '#1E293B',
    bgTo: '#090D16',
    accent: '#CBD5E1',
    secondary: '#EA580C',
  },
  {
    id: 'sv-space-marine',
    name: 'Star Trooper',
    group: 'Series Vibes',
    bgFrom: '#0B3948',
    bgTo: '#051921',
    accent: '#FB923C',
    secondary: '#94A3B8',
  },
  {
    id: 'sv-cyberpunk-runner',
    name: 'Neon Runner',
    group: 'Series Vibes',
    bgFrom: '#4A044E',
    bgTo: '#0F172A',
    accent: '#22D3EE',
    secondary: '#EC4899',
    skin: '#EAC0A2',
  },

  // Horror & fun (4)
  {
    id: 'sv-zombie-survivor',
    name: 'Outbreak Scout',
    group: 'Series Vibes',
    bgFrom: '#143628',
    bgTo: '#071711',
    accent: '#F97316',
    secondary: '#A3E635',
    skin: '#B7CEB2',
  },
  {
    id: 'sv-vampire',
    name: 'Night Count',
    group: 'Series Vibes',
    bgFrom: '#2E0718',
    bgTo: '#0E0308',
    accent: '#EF4444',
    secondary: '#E2E8F0',
    skin: '#E5DFEB',
  },
  {
    id: 'sv-anime-ninja',
    name: 'Shadow Shinobi',
    group: 'Series Vibes',
    bgFrom: '#172554',
    bgTo: '#090E24',
    accent: '#F97316',
    secondary: '#94A3B8',
    skin: '#F0C4A0',
  },
  {
    id: 'sv-western-gunslinger',
    name: 'Desert Outlaw',
    group: 'Series Vibes',
    bgFrom: '#5C240E',
    bgTo: '#1F0C05',
    accent: '#FBBF24',
    secondary: '#B91C1C',
    skin: '#E0AA84',
  },
] as const;

export const AURIX_AVATAR_URL_PREFIX = 'aurix-avatar:';

const AVATAR_BY_ID = new Map<string, BuiltInAvatarMeta>(
  BUILT_IN_AVATARS.map((item) => [item.id, item])
);

export function isValidBuiltInAvatarId(id: unknown): id is string {
  return typeof id === 'string' && AVATAR_BY_ID.has(id);
}

export function getBuiltInAvatarMeta(id?: string | null): BuiltInAvatarMeta | null {
  if (!id) return null;
  return AVATAR_BY_ID.get(id) ?? null;
}

export function formatBuiltInAvatarUrl(avatarId: string): string {
  return `${AURIX_AVATAR_URL_PREFIX}${avatarId}`;
}

export function extractBuiltInAvatarId(
  avatarUrl?: string | null,
  avatarId?: string | null
): string | null {
  if (avatarId && AVATAR_BY_ID.has(avatarId)) {
    return avatarId;
  }
  if (typeof avatarUrl === 'string' && avatarUrl.startsWith(AURIX_AVATAR_URL_PREFIX)) {
    const candidate = avatarUrl.slice(AURIX_AVATAR_URL_PREFIX.length).trim();
    if (AVATAR_BY_ID.has(candidate)) {
      return candidate;
    }
  }
  return null;
}

export function isCustomPhotoUrl(avatarUrl?: string | null): boolean {
  if (typeof avatarUrl !== 'string' || !avatarUrl.trim()) return false;
  if (avatarUrl.startsWith(AURIX_AVATAR_URL_PREFIX)) return false;
  return (
    avatarUrl.startsWith('/api/avatars/') ||
    avatarUrl.startsWith('https://') ||
    avatarUrl.startsWith('data:image/')
  );
}

export function pickRandomBuiltInAvatarId(randomFn: () => number = Math.random): string {
  const index = Math.floor(Math.max(0, Math.min(0.999999, randomFn())) * BUILT_IN_AVATARS.length);
  return BUILT_IN_AVATARS[index].id;
}

export function getUserInitials(displayName?: string | null, username?: string | null): string {
  const clean = (displayName || username || 'AU').trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase() || 'AU';
}

const INITIALS_PALETTES: ReadonlyArray<[string, string]> = [
  ['#334155', '#1E293B'],
  ['#3F2E56', '#221733'],
  ['#1E3A5F', '#0F223A'],
  ['#134E4A', '#0A2C2A'],
  ['#5B2333', '#30121B'],
  ['#4A3519', '#281C0C'],
];

export function getInitialsPalette(seed: string): [string, string] {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return INITIALS_PALETTES[hash % INITIALS_PALETTES.length];
}
