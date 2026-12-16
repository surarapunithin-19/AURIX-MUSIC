import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUpLeft,
  Compass,
  Disc3,
  Flame,
  Globe,
  Loader2,
  Music2,
  Play,
  Radio,
  Search as SearchIcon,
  Users,
  X,
} from 'lucide-react';
import { usePlayer } from '../context/PlayerContext';
import { aurixApi } from '../services/api';
import { useAurixStore } from '../store/useAurixStore';
import type { Album, Artist, FilmIndustry, Track } from '../types/aurix';
import { isExcludedRegionText } from '../utils/industryTrending';
import { mergeAndDedupeGlobalSearch } from '../utils/searchMerge';
import {
  buildSearchSuggestions,
  computeSuggestionsMaxHeight,
  getSearchViewMode,
  type SearchSuggestion,
} from '../utils/searchSuggestions';
import { Artwork } from '../components/common/Artwork';
import { TrackRow } from '../components/music/TrackRow';

const TRENDING_TERMS = [
  'Anirudh Ravichander',
  'A.R. Rahman',
  'Arijit Singh',
  'Sid Sriram',
  'Shreya Ghoshal',
  'Devi Sri Prasad',
];

const REGIONAL_INDIA_TAGS = [
  { id: 'indian', label: 'Indian' },
  { id: 'tollywood', label: 'Tollywood' },
  { id: 'bollywood', label: 'Bollywood' },
  { id: 'kollywood', label: 'Kollywood' },
  { id: 'sandalwood', label: 'Sandalwood' },
  { id: 'classical', label: 'Classical' },
  { id: 'lofi', label: 'Lo-Fi' },
] as const;

const DISCOVER_GENRES = [
  { id: 'trending', label: 'Trending India' },
  { id: 'tollywood', label: 'Tollywood' },
  { id: 'bollywood', label: 'Bollywood' },
  { id: 'kollywood', label: 'Kollywood' },
  { id: 'sandalwood', label: 'Sandalwood' },
  { id: 'classical', label: 'Classical' },
  { id: 'lofi', label: 'Lo-Fi' },
  { id: 'indie', label: 'Indie' },
  { id: 'cinematic', label: 'Cinematic' },
] as const;

function formatIndustryLabel(industry?: FilmIndustry): string | undefined {
  switch (industry) {
    case 'tollywood':
      return 'Tollywood';
    case 'bollywood':
      return 'Bollywood';
    case 'kollywood':
      return 'Kollywood';
    case 'sandalwood':
      return 'Sandalwood';
    default:
      return undefined;
  }
}

interface CachedGlobalSearch {
  query: string;
  songs: Track[];
  artists: Artist[];
  albums: Album[];
  youtubeConfigured: boolean;
  supabaseConfigured: boolean;
  quotaLimited?: boolean;
  notice?: string | null;
}

export const SearchExplorePage: React.FC<{ mode: 'search' | 'explore' }> = ({ mode }) => {
  const {
    user,
    tracks,
    albums,
    artists,
    playlists,
    jamRooms,
    youtubeConfigured,
    recentSearches,
    addRecentSearch,
    openArtist,
    openPlaylist,
    pushToast,
    setNav,
    setSearchInputFocused,
  } = useAurixStore();
  const { playTrack } = usePlayer();

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'songs' | 'artists' | 'albums' | 'playlists' | 'jam'>('all');
  const [selectedGenre, setSelectedGenre] = useState<string>('All');
  const [selectedRegion, setSelectedRegion] = useState<string>('All');
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [activeSuggestionIndex, setActiveSuggestionIndex] = useState(-1);
  const [suggestionsMaxHeight, setSuggestionsMaxHeight] = useState<number>(352);
  const searchBoxContainerRef = useRef<HTMLDivElement | null>(null);
  const searchFormRef = useRef<HTMLFormElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Live merged global search state (iTunes + shared 24h cache + AURIX catalog)
  const [globalSearchResult, setGlobalSearchResult] = useState<CachedGlobalSearch | null>(null);
  const [searchingGlobal, setSearchingGlobal] = useState(false);
  const [loadingAlbumId, setLoadingAlbumId] = useState<string | null>(null);
  const globalSearchCacheRef = useRef<Map<string, CachedGlobalSearch>>(new Map());

  // Explore: Regional: India discovery state (zero YouTube search.list)
  const [regionalTag, setRegionalTag] = useState<string>('indian');
  const [regionalTracks, setRegionalTracks] = useState<Track[]>([]);
  const [loadingRegional, setLoadingRegional] = useState(false);
  const [regionalNotice, setRegionalNotice] = useState<string | null>(null);
  const regionalCacheRef = useRef<Map<string, { tracks: Track[]; notice: string | null }>>(new Map());

  // Explore: Music Discovery state (Trending + Indian & Genre tabs)
  const [discoverTab, setDiscoverTab] = useState<string>('trending');
  const [discoverTracks, setDiscoverTracks] = useState<Track[]>([]);
  const [loadingDiscover, setLoadingDiscover] = useState(false);
  const [discoverNotice, setDiscoverNotice] = useState<string | null>(null);
  const discoverCacheRef = useRef<Map<string, { tracks: Track[]; notice: string | null }>>(new Map());

  // Sync Search focus to global store so mini player, bottom nav, and floating controls hide cleanly while typing
  useEffect(() => {
    setSearchInputFocused(mode === 'search' && isSearchFocused);
  }, [mode, isSearchFocused, setSearchInputFocused]);

  useEffect(() => {
    return () => {
      setSearchInputFocused(false);
    };
  }, [setSearchInputFocused]);

  // Measure visualViewport height while focused so the suggestions panel always fits above the on-screen keyboard
  useEffect(() => {
    if (mode !== 'search' || !isSearchFocused) return;

    const recalc = () => {
      const vvHeight =
        typeof window !== 'undefined'
          ? window.visualViewport?.height ?? window.innerHeight
          : 640;
      const formBottom = searchFormRef.current
        ? searchFormRef.current.getBoundingClientRect().bottom + 8
        : 140;
      setSuggestionsMaxHeight(
        computeSuggestionsMaxHeight({
          visualViewportHeight: vvHeight,
          panelTop: formBottom,
          bottomMargin: 16,
        })
      );
    };

    recalc();
    const rafId = window.requestAnimationFrame(recalc);
    const vv = window.visualViewport;
    vv?.addEventListener('resize', recalc);
    vv?.addEventListener('scroll', recalc);
    window.addEventListener('resize', recalc);
    window.addEventListener('scroll', recalc, { passive: true });

    return () => {
      window.cancelAnimationFrame(rafId);
      vv?.removeEventListener('resize', recalc);
      vv?.removeEventListener('scroll', recalc);
      window.removeEventListener('resize', recalc);
      window.removeEventListener('scroll', recalc);
    };
  }, [mode, isSearchFocused, query]);

  useEffect(() => {
    if (mode !== 'search' || !isSearchFocused) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (
        searchBoxContainerRef.current &&
        !searchBoxContainerRef.current.contains(event.target as Node)
      ) {
        setIsSearchFocused(false);
        setActiveSuggestionIndex(-1);
        searchInputRef.current?.blur();
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [mode, isSearchFocused]);

  const genres = useMemo(
    () => ['All', ...Array.from(new Set(tracks.map((t) => t.genre)))],
    [tracks]
  );
  const regions = useMemo(
    () => ['All', ...Array.from(new Set(tracks.map((t) => t.region)))],
    [tracks]
  );

  // Live debounced global search across iTunes + shared 24h cache + catalog (0 YouTube search.list calls)
  useEffect(() => {
    const clean = query.trim();
    if (mode !== 'search' || !clean) {
      setGlobalSearchResult(null);
      setSearchingGlobal(false);
      return;
    }

    const cacheKey = clean.toLowerCase();
    const cached = globalSearchCacheRef.current.get(cacheKey);
    if (cached) {
      setGlobalSearchResult(cached);
      setSearchingGlobal(false);
      return;
    }

    const controller = new AbortController();
    setSearchingGlobal(true);

    const timer = window.setTimeout(async () => {
      try {
        const res = await aurixApi.searchGlobal(clean, controller.signal);
        if (controller.signal.aborted) return;
        const payload: CachedGlobalSearch = {
          query: clean,
          songs: Array.isArray(res?.songs) ? res.songs : [],
          artists: Array.isArray(res?.artists) ? res.artists : [],
          albums: Array.isArray(res?.albums) ? res.albums : [],
          youtubeConfigured: Boolean(res?.youtubeConfigured),
          supabaseConfigured: Boolean(res?.supabaseConfigured),
          quotaLimited: Boolean(res?.quotaLimited),
          notice: res?.notice ?? null,
        };
        setGlobalSearchResult(payload);
        if (!res.quotaLimited) {
          globalSearchCacheRef.current.set(cacheKey, payload);
        }
      } catch (err) {
        if ((err as Error)?.name === 'AbortError' || controller.signal.aborted) return;
        setGlobalSearchResult({
          query: clean,
          songs: [],
          artists: [],
          albums: [],
          youtubeConfigured,
          supabaseConfigured: false,
          quotaLimited: true,
          notice: 'Search is limited right now, showing saved results.',
        });
      } finally {
        if (!controller.signal.aborted) {
          setSearchingGlobal(false);
        }
      }
    }, 150);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, mode, youtubeConfigured]);

  // Explore tab: load Regional India tracks (iTunes + cached video IDs)
  useEffect(() => {
    if (mode !== 'explore') return;

    const cacheKey = regionalTag;
    const cached = regionalCacheRef.current.get(cacheKey);
    if (cached) {
      setRegionalTracks(cached.tracks);
      setRegionalNotice(cached.notice);
      setLoadingRegional(false);
      return;
    }

    const controller = new AbortController();
    setLoadingRegional(true);
    setRegionalNotice(null);

    void aurixApi
      .fetchRegionalIndia({ tag: regionalTag, limit: 16 }, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        const nextTracks = Array.isArray(res?.tracks) ? res.tracks : [];
        const nextNotice = res?.quotaLimited ? res.notice || 'Search is limited right now, showing saved results.' : null;
        setRegionalTracks(nextTracks);
        setRegionalNotice(nextNotice);
        if (nextTracks.length > 0) {
          regionalCacheRef.current.set(cacheKey, { tracks: nextTracks, notice: nextNotice });
        }
      })
      .catch((err) => {
        if ((err as Error)?.name === 'AbortError' || controller.signal.aborted) return;
        setRegionalTracks([]);
        setRegionalNotice('Search is limited right now, showing saved results.');
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoadingRegional(false);
        }
      });

    return () => controller.abort();
  }, [mode, regionalTag]);

  // Explore tab: load discovery tracks by Trending or Genre (iTunes + cached video IDs)
  useEffect(() => {
    if (mode !== 'explore') return;

    const cached = discoverCacheRef.current.get(discoverTab);
    if (cached) {
      setDiscoverTracks(cached.tracks);
      setDiscoverNotice(cached.notice);
      setLoadingDiscover(false);
      return;
    }

    const controller = new AbortController();
    setLoadingDiscover(true);
    setDiscoverNotice(null);

    void aurixApi
      .fetchExploreDiscover(
        discoverTab === 'trending'
          ? { mode: 'trending', limit: 12 }
          : { mode: 'genre', genre: discoverTab, limit: 12 },
        controller.signal
      )
      .then((res) => {
        if (controller.signal.aborted) return;
        const nextTracks = Array.isArray(res?.tracks) ? res.tracks : [];
        const nextNotice = res?.quotaLimited ? res.notice || 'Search is limited right now, showing saved results.' : null;
        setDiscoverTracks(nextTracks);
        setDiscoverNotice(nextNotice);
        if (nextTracks.length > 0) {
          discoverCacheRef.current.set(discoverTab, { tracks: nextTracks, notice: nextNotice });
        }
      })
      .catch((err) => {
        if ((err as Error)?.name === 'AbortError' || controller.signal.aborted) return;
        setDiscoverTracks([]);
        setDiscoverNotice('Search is limited right now, showing saved results.');
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoadingDiscover(false);
        }
      });

    return () => controller.abort();
  }, [mode, discoverTab]);

  const trimmedQuery = query.trim();
  const q = trimmedQuery.toLowerCase();

  // Instant merged & deduplicated results: uses live YouTube + Supabase response when settled,
  // or instant local catalog merge while the live query is in flight (never fake results).
  const mergedSearch = useMemo(() => {
    if (!q) {
      return { songs: [] as Track[], artists: [] as Artist[], albums: [] as Album[] };
    }
    const serverMatchesCurrent =
      globalSearchResult && globalSearchResult.query.trim().toLowerCase() === q;
    if (serverMatchesCurrent) {
      return {
        songs: Array.isArray(globalSearchResult.songs) ? globalSearchResult.songs : [],
        artists: Array.isArray(globalSearchResult.artists) ? globalSearchResult.artists : [],
        albums: Array.isArray(globalSearchResult.albums) ? globalSearchResult.albums : [],
      };
    }
    return mergeAndDedupeGlobalSearch({
      query: trimmedQuery,
      localTracks: tracks,
      localArtists: artists,
      localAlbums: albums,
    });
  }, [q, trimmedQuery, globalSearchResult, tracks, artists, albums]);

  const suggestions = useMemo(() => {
    if (mode !== 'search' || trimmedQuery.length < 2) {
      return [] as SearchSuggestion[];
    }
    const liveMatches =
      globalSearchResult && globalSearchResult.query.trim().toLowerCase() === q
        ? globalSearchResult
        : null;
    return buildSearchSuggestions({
      query: trimmedQuery,
      artists,
      tracks,
      albums,
      liveArtists: liveMatches?.artists,
      liveTracks: liveMatches?.songs,
      liveAlbums: liveMatches?.albums,
      limit: 6,
    });
  }, [mode, trimmedQuery, q, globalSearchResult, artists, tracks, albums]);

  useEffect(() => {
    setActiveSuggestionIndex(-1);
  }, [trimmedQuery, suggestions.length]);

  const searchViewMode = getSearchViewMode({
    isFocused: mode === 'search' && isSearchFocused,
    query,
  });
  const isTypingMode = mode === 'search' && searchViewMode === 'typing';
  const isResultsMode = mode === 'search' && searchViewMode === 'results';
  const isDiscoverMode = mode === 'search' && searchViewMode === 'discover';

  const commitSearch = (nextText?: string) => {
    const target = (nextText !== undefined ? nextText : query).trim();
    if (nextText !== undefined) {
      setQuery(nextText);
    }
    if (target) {
      addRecentSearch(target);
    }
    setIsSearchFocused(false);
    setSearchInputFocused(false);
    setActiveSuggestionIndex(-1);
    searchInputRef.current?.blur();
  };

  const handleSelectSuggestion = (item: SearchSuggestion) => {
    commitSearch(item.queryText);
  };

  const matchedPlaylists = useMemo(() => {
    if (!q || !user) return [];
    return playlists.filter(
      (p) =>
        p.ownerId === user.id &&
        (p.title.toLowerCase().includes(q) ||
          p.description.toLowerCase().includes(q) ||
          p.ownerName.toLowerCase().includes(q))
    );
  }, [playlists, q, user]);

  const matchedRooms = useMemo(() => {
    if (!q) return [];
    return jamRooms.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.roomCode.toLowerCase().includes(q) ||
        r.hostName.toLowerCase().includes(q)
    );
  }, [jamRooms, q]);

  const exploreFilteredTracks = useMemo(() => {
    return tracks.filter((t) => {
      const meta = `${t.title} ${t.artistName} ${t.albumTitle} ${t.genre}`;
      if (isExcludedRegionText(meta)) return false;
      if (/\b(?:playlist|vlogs?|mashup|bass\s*boosted)\b/i.test(meta)) return false;
      return (
        (selectedGenre === 'All' || t.genre === selectedGenre) &&
        (selectedRegion === 'All' || t.region === selectedRegion)
      );
    });
  }, [tracks, selectedGenre, selectedRegion]);

  const handlePlayAlbum = async (album: Album) => {
    const localOrMergedTracks = [...mergedSearch.songs, ...tracks].filter(
      (t) => t.albumId === album.id
    );
    const dedupedLocal = Array.from(
      new Map(localOrMergedTracks.map((t) => [t.id, t])).values()
    );
    if (dedupedLocal.length > 0) {
      playTrack(dedupedLocal[0], dedupedLocal);
      return;
    }

    setLoadingAlbumId(album.id);
    try {
      const res = await aurixApi.fetchAlbumTracks(album.id, undefined, {
        title: album.title,
        artist: album.artistName,
      });
      const queue = res.tracks.length > 0 ? res.tracks : dedupedLocal;
      if (queue.length > 0) {
        playTrack(queue[0], queue);
      } else {
        pushToast('No full-length tracks available for this album.');
      }
    } catch {
      if (dedupedLocal.length > 0) {
        playTrack(dedupedLocal[0], dedupedLocal);
      } else {
        pushToast('Unable to load album tracks right now.', 'error');
      }
    } finally {
      setLoadingAlbumId(null);
    }
  };

  if (mode === 'explore') {
    const activeTagLabel =
      REGIONAL_INDIA_TAGS.find((t) => t.id === regionalTag)?.label ?? 'Indian';

    return (
      <div className="space-y-10 pb-8">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold text-[#F5F5F5]">Explore</h1>
          <p className="text-sm text-[#A0A0A0] mt-1">
            Audio-first Indian playback across Tollywood, Bollywood, Kollywood, and Sandalwood.
          </p>
        </div>

        {/* Regional: India — Live YouTube Music Discovery */}
        <section
          aria-labelledby="regional-india-heading"
          className="liquid-glass rounded-3xl p-5 sm:p-6 space-y-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <Compass className="w-4 h-4 text-[#F5F5F5]" />
                <h2
                  id="regional-india-heading"
                  className="text-lg font-semibold text-[#F5F5F5] tracking-tight"
                >
                  Explore Indian Music
                </h2>
              </div>
              <p className="text-xs text-[#A0A0A0] mt-1">
                Live official audio and Topic tracks across Tollywood, Bollywood, Kollywood, and Sandalwood.
              </p>
            </div>
            <span className="text-xs font-mono-tabular text-[#666666]">
              {loadingRegional
                ? 'Syncing…'
                : `${regionalTracks.length} audio ${regionalTracks.length === 1 ? 'track' : 'tracks'}`}
            </span>
          </div>

          {/* Industry & Mood Tag Bar */}
          <div
            role="tablist"
            aria-label="Indian music industry tags"
            className="flex items-center gap-1 p-1 rounded-2xl bg-[#0D0D0D]/80 border border-white/10 overflow-x-auto max-w-full"
          >
            {REGIONAL_INDIA_TAGS.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={regionalTag === item.id}
                onClick={() => setRegionalTag(item.id)}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap transition-colors ${
                  regionalTag === item.id
                    ? 'bg-[#F5F5F5] text-[#080808]'
                    : 'text-[#A0A0A0] hover:text-[#F5F5F5]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {regionalNotice && (
            <div
              role="status"
              className="px-4 py-3 rounded-2xl bg-[#111111]/85 border border-white/10 flex items-center gap-2.5 text-xs text-[#C8C8D2]"
            >
              <AlertCircle className="w-4 h-4 text-[#A0A0A0] shrink-0" />
              <span>{regionalNotice}</span>
            </div>
          )}

          {loadingRegional ? (
            <div className="p-6 rounded-2xl bg-[#111111]/85 border border-white/10 flex items-center gap-2.5 text-xs text-[#A0A0A0]">
              <Loader2 className="w-4 h-4 animate-spin text-[#F5F5F5]" />
              <span>Loading {activeTagLabel} tracks…</span>
            </div>
          ) : regionalTracks.length > 0 ? (
            <div className="bg-[#0E0E0E]/85 border border-white/10 rounded-2xl p-2 divide-y divide-white/[0.06]">
              {regionalTracks.map((track, idx) => (
                <TrackRow
                  key={track.id}
                  track={track}
                  index={idx}
                  queueContext={regionalTracks}
                  subtitleExtra={
                    formatIndustryLabel(track.industry) ||
                    (track.albumTitle && track.albumTitle !== track.artistName
                      ? track.albumTitle
                      : 'Official Audio')
                  }
                />
              ))}
            </div>
          ) : (
            <div className="p-8 rounded-2xl bg-[#111111]/85 border border-white/10 text-center space-y-2">
              <p className="text-sm font-medium text-[#F5F5F5]">
                No full-length YouTube audio tracks found for {activeTagLabel}.
              </p>
              {regionalTag !== 'indian' && (
                <button
                  type="button"
                  onClick={() => setRegionalTag('indian')}
                  className="mt-2 px-4 py-2 rounded-xl bg-[#1C1C1C] border border-white/10 text-xs font-medium text-[#F5F5F5] hover:bg-[#252525] transition-colors"
                >
                  Show All Indian Releases
                </button>
              )}
            </div>
          )}
        </section>

        {/* YouTube Music Discovery */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Flame className="w-4 h-4 text-[#F5F5F5]" />
              <h2 className="text-base font-semibold text-[#F5F5F5]">
                YouTube Music Discovery (India)
              </h2>
            </div>
            <span className="text-xs text-[#666666]">Full-length YouTube IFrame playback</span>
          </div>

          <div className="flex items-center gap-1 p-1 rounded-2xl liquid-glass overflow-x-auto max-w-full">
            {DISCOVER_GENRES.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setDiscoverTab(item.id)}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap transition-colors ${
                  discoverTab === item.id
                    ? 'bg-[#F5F5F5] text-[#080808]'
                    : 'text-[#A0A0A0] hover:text-[#F5F5F5]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {discoverNotice && (
            <div
              role="status"
              className="px-4 py-3 rounded-2xl bg-[#111111] border border-white/10 flex items-center gap-2.5 text-xs text-[#C8C8D2]"
            >
              <AlertCircle className="w-4 h-4 text-[#A0A0A0] shrink-0" />
              <span>{discoverNotice}</span>
            </div>
          )}

          {loadingDiscover ? (
            <div className="p-6 rounded-2xl bg-[#111111] border border-white/10 flex items-center gap-2.5 text-xs text-[#A0A0A0]">
              <Loader2 className="w-4 h-4 animate-spin text-[#F5F5F5]" />
              <span>Loading discovery tracks…</span>
            </div>
          ) : discoverTracks.length > 0 ? (
            <div className="bg-[#111111] border border-white/10 rounded-2xl p-2 divide-y divide-white/[0.06]">
              {discoverTracks.map((track, idx) => (
                <TrackRow
                  key={track.id}
                  track={track}
                  index={idx}
                  queueContext={discoverTracks}
                  subtitleExtra={
                    formatIndustryLabel(track.industry) ||
                    (track.albumTitle && track.albumTitle !== track.artistName
                      ? track.albumTitle
                      : 'Official Audio')
                  }
                />
              ))}
            </div>
          ) : (
            <div className="p-6 rounded-2xl bg-[#111111] border border-white/10 text-xs text-[#666666]">
              No full-length YouTube tracks returned for this filter right now.
            </div>
          )}
        </section>

        {/* Genre & Region Filters for AURIX Original Catalog */}
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#111111] border border-white/10 overflow-x-auto max-w-full">
            {genres.map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setSelectedGenre(g)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                  selectedGenre === g
                    ? 'bg-[#F5F5F5] text-[#080808]'
                    : 'text-[#A0A0A0] hover:text-[#F5F5F5]'
                }`}
              >
                {g}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="region-select" className="text-xs text-[#666666] flex items-center gap-1">
              <Globe className="w-3.5 h-3.5" />
              <span>Region</span>
            </label>
            <select
              id="region-select"
              value={selectedRegion}
              onChange={(e) => setSelectedRegion(e.target.value)}
              className="rounded-xl bg-[#111111] border border-white/10 px-3 py-1.5 text-xs text-[#F5F5F5] focus:outline-none focus:border-white/30"
            >
              {regions.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Filtered Tracks */}
        <section>
          <div className="flex items-baseline justify-between mb-3">
            <h2 className="text-base font-semibold text-[#F5F5F5]">
              {selectedGenre === 'All' ? 'AURIX Studio Catalog' : selectedGenre}
            </h2>
            <span className="text-xs font-mono-tabular text-[#666666]">
              {exploreFilteredTracks.length} tracks
            </span>
          </div>
          {exploreFilteredTracks.length === 0 ? (
            <div className="p-8 rounded-2xl bg-[#111111] border border-white/10 text-center">
              <p className="text-sm text-[#F5F5F5]">No tracks match these filters.</p>
              <button
                type="button"
                onClick={() => {
                  setSelectedGenre('All');
                  setSelectedRegion('All');
                }}
                className="mt-3 px-4 py-2 rounded-xl bg-[#171717] text-xs text-[#F5F5F5]"
              >
                Reset Filters
              </button>
            </div>
          ) : (
            <div className="bg-[#111111] border border-white/10 rounded-2xl p-2 divide-y divide-white/[0.06]">
              {exploreFilteredTracks.map((track, idx) => (
                <TrackRow
                  key={track.id}
                  track={track}
                  index={idx}
                  queueContext={exploreFilteredTracks}
                />
              ))}
            </div>
          )}
        </section>

        {/* Featured Indian & Global Artists */}
        <section>
          <h2 className="text-base font-semibold text-[#F5F5F5] mb-4">Featured Indian & Global Artists</h2>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {Array.from(new Map(artists.map((a) => [a.id, a])).values()).map((artist) => (
              <button
                key={artist.id}
                type="button"
                onClick={() => openArtist(artist.id, artist)}
                className="p-4 rounded-2xl bg-[#111111] border border-white/10 hover:bg-[#171717] transition-colors text-left"
              >
                <Artwork
                  src={artist.avatarUrl}
                  alt={artist.name}
                  className="w-20 h-20 mx-auto mb-3"
                  rounded="full"
                />
                <p className="text-sm font-medium text-[#F5F5F5] text-center truncate">
                  {artist.name}
                </p>
                <p className="text-xs text-[#666666] text-center truncate mt-0.5">
                  {artist.industries?.length
                    ? artist.industries
                        .slice(0, 3)
                        .map((ind) => formatIndustryLabel(ind))
                        .filter(Boolean)
                        .join(' · ')
                    : `${artist.region} · ${artist.followerCount.toLocaleString()} followers`}
                </p>
              </button>
            ))}
          </div>
        </section>
      </div>
    );
  }

  const matchedSongs = Array.from(
    new Map(
      (Array.isArray(mergedSearch?.songs) ? mergedSearch.songs : [])
        .filter((t) => Boolean(t?.id))
        .map((t) => [t.id, t])
    ).values()
  );
  const matchedArtists = Array.from(
    new Map(
      (Array.isArray(mergedSearch?.artists) ? mergedSearch.artists : [])
        .filter((a) => Boolean(a?.id))
        .map((a) => [a.id, a])
    ).values()
  );
  const matchedAlbums = Array.isArray(mergedSearch?.albums) ? mergedSearch.albums : [];

  const hasAnyResults =
    matchedSongs.length > 0 ||
    matchedArtists.length > 0 ||
    matchedAlbums.length > 0 ||
    matchedPlaylists.length > 0 ||
    matchedRooms.length > 0;

  const serverSettledForQuery =
    !searchingGlobal &&
    globalSearchResult !== null &&
    globalSearchResult.query.trim().toLowerCase() === q;

  const activeSearchNotice =
    serverSettledForQuery && globalSearchResult?.quotaLimited
      ? globalSearchResult.notice || 'Search is limited right now, showing saved results.'
      : null;

  const visibleFilterEmpty =
    serverSettledForQuery &&
    ((filter === 'songs' && matchedSongs.length === 0) ||
      (filter === 'artists' && matchedArtists.length === 0) ||
      (filter === 'albums' && matchedAlbums.length === 0) ||
      (filter === 'playlists' && matchedPlaylists.length === 0) ||
      (filter === 'jam' && matchedRooms.length === 0));

  return (
    <div className="space-y-5 pb-8">
      <div>
        <h1 className="text-2xl sm:text-3xl font-semibold text-[#F5F5F5]">Search</h1>
        {!isTypingMode && (
          <p className="text-sm text-[#A0A0A0] mt-1">
            Find songs, artists, and albums instantly — tap any song to stream full-length audio.
          </p>
        )}
      </div>

      {/* Search Box + In-Flow High-Opacity Suggestions Panel (ONLY rendered while typing) */}
      <div
        ref={searchBoxContainerRef}
        className={`relative w-full ${isTypingMode ? 'z-40' : 'z-10'}`}
      >
        <form
          ref={searchFormRef}
          onSubmit={(e) => {
            e.preventDefault();
            if (isTypingMode && activeSuggestionIndex >= 0 && suggestions[activeSuggestionIndex]) {
              handleSelectSuggestion(suggestions[activeSuggestionIndex]);
              return;
            }
            commitSearch();
          }}
          className="liquid-glass rounded-2xl flex items-center gap-2.5 px-3.5 py-2.5 min-h-[50px]"
        >
          <SearchIcon className="w-5 h-5 text-[#A0A0A0] shrink-0" />
          <label htmlFor="global-search-input" className="sr-only">
            Search songs, artists, or albums
          </label>
          <input
            ref={searchInputRef}
            id="global-search-input"
            type="search"
            inputMode="search"
            enterKeyHint="search"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={isTypingMode}
            aria-controls="search-suggestions-listbox"
            aria-activedescendant={
              isTypingMode && activeSuggestionIndex >= 0
                ? `search-suggestion-${activeSuggestionIndex}`
                : undefined
            }
            autoComplete="off"
            value={query}
            onFocus={() => {
              setIsSearchFocused(true);
            }}
            onBlur={() => {
              setIsSearchFocused(false);
              setActiveSuggestionIndex(-1);
            }}
            onChange={(e) => {
              const next = e.target.value;
              setQuery(next);
              if (!isSearchFocused) {
                setIsSearchFocused(true);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setIsSearchFocused(false);
                setActiveSuggestionIndex(-1);
                searchInputRef.current?.blur();
                return;
              }
              if (!isTypingMode || suggestions.length === 0) return;
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveSuggestionIndex((prev) =>
                  prev < suggestions.length - 1 ? prev + 1 : 0
                );
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveSuggestionIndex((prev) =>
                  prev > 0 ? prev - 1 : suggestions.length - 1
                );
              }
            }}
            placeholder="Search songs, artists, or albums…"
            className="flex-1 bg-transparent text-sm text-[#F5F5F5] placeholder-[#666666] focus:outline-none min-w-0 [&::-webkit-search-cancel-button]:hidden"
          />
          {searchingGlobal && (
            <Loader2 className="w-4 h-4 animate-spin text-[#A0A0A0] shrink-0" aria-label="Searching" />
          )}
          {query && (
            <button
              type="button"
              onMouseDown={(e) => {
                // Keep focus on input when clearing so user can immediately type a new query
                e.preventDefault();
              }}
              onClick={() => {
                setQuery('');
                setActiveSuggestionIndex(-1);
                searchInputRef.current?.focus();
              }}
              aria-label="Clear search query"
              className="w-8 h-8 flex items-center justify-center rounded-lg text-[#A0A0A0] hover:text-[#F5F5F5] shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </form>

        {/* Suggestions Panel: strictly IN PAGE FLOW directly under the search box, never floating over results */}
        {isTypingMode && (
          <div
            id="search-suggestions-listbox"
            data-testid="search-suggestions-panel"
            role="listbox"
            aria-label="Search suggestions"
            style={{ maxHeight: `${suggestionsMaxHeight}px` }}
            className="liquid-glass-suggestions relative z-40 mt-2 w-full rounded-2xl overflow-y-auto overscroll-contain divide-y divide-white/[0.07]"
          >
            {suggestions.length > 0 ? (
              suggestions.map((item, idx) => {
                const isHighlighted = idx === activeSuggestionIndex;
                return (
                  <button
                    key={item.id}
                    id={`search-suggestion-${idx}`}
                    data-testid="search-suggestion-row"
                    type="button"
                    role="option"
                    aria-selected={isHighlighted}
                    onMouseEnter={() => setActiveSuggestionIndex(idx)}
                    onMouseDown={(e) => {
                      // Prevent input blur before tap/click completes
                      e.preventDefault();
                    }}
                    onClick={() => handleSelectSuggestion(item)}
                    className={`w-full h-[56px] min-h-[56px] max-h-[56px] px-3.5 flex items-center gap-3 overflow-hidden text-left transition-colors ${
                      isHighlighted ? 'bg-white/12' : 'hover:bg-white/[0.07] active:bg-white/12'
                    }`}
                  >
                    <Artwork
                      src={item.imageUrl}
                      alt={item.label}
                      className="w-11 h-11 shrink-0"
                      rounded={item.kind === 'artist' ? 'full' : 'lg'}
                    />
                    <div className="min-w-0 flex-1 overflow-hidden">
                      <p className="text-sm font-medium text-[#F5F5F5] leading-tight truncate">
                        {item.label}
                      </p>
                      <p className="text-xs text-[#9A9AA6] leading-tight truncate mt-0.5">
                        {item.subtitle}
                      </p>
                    </div>
                    <ArrowUpLeft className="w-4 h-4 text-[#70707A] shrink-0" aria-hidden="true" />
                  </button>
                );
              })
            ) : (
              <button
                type="button"
                role="option"
                aria-selected={false}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => commitSearch(trimmedQuery)}
                className="w-full h-[56px] min-h-[56px] max-h-[56px] px-3.5 flex items-center gap-3 overflow-hidden text-left hover:bg-white/[0.07] active:bg-white/12 transition-colors"
              >
                <span className="w-11 h-11 rounded-lg bg-white/[0.08] border border-white/10 flex items-center justify-center shrink-0 text-[#D4D4DC]">
                  {searchingGlobal ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <SearchIcon className="w-4 h-4" />
                  )}
                </span>
                <div className="min-w-0 flex-1 overflow-hidden">
                  <p className="text-sm font-medium text-[#F5F5F5] leading-tight truncate">
                    Search for &ldquo;{trimmedQuery}&rdquo;
                  </p>
                  <p className="text-xs text-[#9A9AA6] leading-tight truncate mt-0.5">
                    {trimmedQuery.length < 2
                      ? 'Keep typing for instant suggestions'
                      : searchingGlobal
                        ? 'Finding songs & artists…'
                        : 'Tap to see all matching results'}
                  </p>
                </div>
                <ArrowUpLeft className="w-4 h-4 text-[#70707A] shrink-0" aria-hidden="true" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Initial Discovery State (NEVER rendered while typing a query) */}
      {isDiscoverMode && (
        <div
          data-testid="search-discover-section"
          className="relative z-10 grid grid-cols-1 md:grid-cols-2 gap-6"
        >
          <div className="bg-[#111111] border border-white/10 rounded-2xl p-5">
            <h2 className="text-sm font-semibold text-[#F5F5F5] mb-3">Recent Searches</h2>
            <div className="flex flex-wrap gap-2">
              {recentSearches.map((term) => (
                <button
                  key={term}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => commitSearch(term)}
                  className="px-3 py-1.5 rounded-xl bg-[#171717] border border-white/10 text-xs text-[#F5F5F5] hover:bg-[#202020]"
                >
                  {term}
                </button>
              ))}
            </div>
          </div>

          <div className="bg-[#111111] border border-white/10 rounded-2xl p-5">
            <h2 className="text-sm font-semibold text-[#F5F5F5] mb-3">Popular Indian Searches</h2>
            <div className="flex flex-wrap gap-2">
              {TRENDING_TERMS.map((term) => (
                <button
                  key={term}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => commitSearch(term)}
                  className="px-3 py-1.5 rounded-xl bg-[#171717] border border-white/10 text-xs text-[#A0A0A0] hover:text-[#F5F5F5] hover:bg-[#202020]"
                >
                  {term}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Full Search Results + Horizontally Scrollable Fixed-Height Tabs (ONLY rendered when NOT typing) */}
      {isResultsMode && (
        <div data-testid="search-results-container" className="relative z-10 space-y-5">
          {/* Single Horizontally Scrollable Fixed-Height Tab Row */}
          <div
            data-testid="search-results-tabs"
            role="tablist"
            aria-label="Search result categories"
            className="h-11 flex items-center gap-1.5 px-1.5 rounded-2xl bg-[#111111] border border-white/10 overflow-x-auto overflow-y-hidden flex-nowrap max-w-full aurix-no-scrollbar"
          >
            {(
              [
                ['all', 'All', matchedSongs.length + matchedArtists.length + matchedAlbums.length],
                ['songs', 'Songs', matchedSongs.length],
                ['artists', 'Artists', matchedArtists.length],
                ['albums', 'Albums', matchedAlbums.length],
                ['playlists', 'Playlists', matchedPlaylists.length],
                ...(matchedRooms.length > 0
                  ? ([['jam', 'Jam Rooms', matchedRooms.length]] as const)
                  : ([] as const)),
              ] as const
            ).map(([id, label, count]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={filter === id}
                onClick={() => setFilter(id)}
                className={`shrink-0 h-8 px-3 rounded-xl text-xs font-medium whitespace-nowrap transition-colors flex items-center gap-1.5 ${
                  filter === id ? 'bg-[#F5F5F5] text-[#080808]' : 'text-[#A0A0A0] hover:text-[#F5F5F5]'
                }`}
              >
                <span>{label}</span>
                <span
                  className={`text-[10px] font-mono-tabular ${
                    filter === id ? 'text-[#080808]/70' : 'text-[#666666]'
                  }`}
                >
                  {count}
                </span>
              </button>
            ))}
          </div>

          <div className="space-y-8">
            {searchingGlobal && !hasAnyResults && (
              <div className="bg-[#111111] border border-white/10 rounded-2xl p-6 flex items-center gap-2.5 text-xs text-[#A0A0A0]">
                <Loader2 className="w-4 h-4 animate-spin text-[#F5F5F5]" />
                <span>Searching songs, artists, and albums…</span>
              </div>
            )}

          {/* Friendly Quota / Saved-Results Notice */}
          {activeSearchNotice && (
            <div
              role="status"
              data-testid="search-quota-notice"
              className="rounded-2xl bg-[#141416] border border-white/15 px-4 py-3 flex items-center gap-2.5 text-xs text-[#D4D4DC]"
            >
              <AlertCircle className="w-4 h-4 text-[#A0A0A0] shrink-0" />
              <span>{activeSearchNotice}</span>
            </div>
          )}

          {serverSettledForQuery && !hasAnyResults && (
            <div
              role="status"
              className="liquid-glass rounded-2xl p-8 text-center space-y-2"
            >
              <p className="text-sm font-medium text-[#F5F5F5]">
                No results for &apos;{trimmedQuery}&apos;.
              </p>
              <p className="text-xs text-[#A0A0A0]">
                Try another song title, Indian artist name (e.g. Anirudh Ravichander, A.R. Rahman, Arijit Singh), or album name.
              </p>
            </div>
          )}

          {hasAnyResults && visibleFilterEmpty && (
            <div className="bg-[#111111] border border-white/10 rounded-2xl p-6 text-center">
              <p className="text-sm font-medium text-[#F5F5F5]">
                No {filter} results for &apos;{trimmedQuery}&apos;.
              </p>
            </div>
          )}

          {/* SONGS */}
          {(filter === 'all' || filter === 'songs') && matchedSongs.length > 0 && (
            <section aria-labelledby="search-songs-heading">
              <div className="flex items-baseline justify-between mb-3">
                <h2
                  id="search-songs-heading"
                  className="text-base font-semibold text-[#F5F5F5] flex items-center gap-2"
                >
                  <Music2 className="w-4 h-4 text-[#A0A0A0]" />
                  <span>Songs</span>
                </h2>
                <span className="text-xs font-mono-tabular text-[#666666]">
                  {matchedSongs.length} full-length · de-duplicated
                </span>
              </div>
              <div className="bg-[#111111] border border-white/10 rounded-2xl p-2 divide-y divide-white/[0.06]">
                {matchedSongs.map((track, idx) => (
                  <TrackRow
                    key={track.id}
                    track={track}
                    index={idx}
                    queueContext={matchedSongs}
                    subtitleExtra={
                      track.albumTitle && track.albumTitle !== track.artistName
                        ? track.albumTitle
                        : track.source === 'youtube'
                          ? 'YouTube Official'
                          : ''
                    }
                  />
                ))}
              </div>
            </section>
          )}

          {/* ARTISTS */}
          {(filter === 'all' || filter === 'artists') && matchedArtists.length > 0 && (
            <section aria-labelledby="search-artists-heading">
              <div className="flex items-baseline justify-between mb-3">
                <h2
                  id="search-artists-heading"
                  className="text-base font-semibold text-[#F5F5F5] flex items-center gap-2"
                >
                  <Users className="w-4 h-4 text-[#A0A0A0]" />
                  <span>Artists</span>
                </h2>
                <span className="text-xs font-mono-tabular text-[#666666]">
                  {matchedArtists.length} matched
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                {matchedArtists.map((artist) => (
                  <button
                    key={artist.id}
                    type="button"
                    onClick={() => openArtist(artist.id, artist)}
                    className="p-4 rounded-2xl bg-[#111111] border border-white/10 hover:bg-[#171717] transition-colors text-left"
                  >
                    <Artwork
                      src={artist.avatarUrl}
                      alt={artist.name}
                      className="w-16 h-16 mb-3"
                      rounded="full"
                    />
                    <p className="text-sm font-medium text-[#F5F5F5] truncate">{artist.name}</p>
                    <p className="text-xs text-[#666666] truncate mt-0.5">
                      {artist.industries?.length
                        ? artist.industries
                            .slice(0, 3)
                            .map((ind) => formatIndustryLabel(ind))
                            .filter(Boolean)
                            .join(' · ')
                        : artist.region}
                    </p>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* ALBUMS */}
          {(filter === 'all' || filter === 'albums') && matchedAlbums.length > 0 && (
            <section aria-labelledby="search-albums-heading">
              <div className="flex items-baseline justify-between mb-3">
                <h2
                  id="search-albums-heading"
                  className="text-base font-semibold text-[#F5F5F5] flex items-center gap-2"
                >
                  <Disc3 className="w-4 h-4 text-[#A0A0A0]" />
                  <span>Albums</span>
                </h2>
                <span className="text-xs font-mono-tabular text-[#666666]">
                  {matchedAlbums.length} matched
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                {matchedAlbums.map((album) => {
                  const isLoadingAlbum = loadingAlbumId === album.id;
                  return (
                    <button
                      key={album.id}
                      type="button"
                      disabled={isLoadingAlbum}
                      onClick={() => void handlePlayAlbum(album)}
                      className="group p-3.5 rounded-2xl bg-[#111111] border border-white/10 hover:bg-[#171717] transition-colors text-left"
                    >
                      <div className="relative mb-2.5">
                        <Artwork
                          src={album.coverUrl}
                          alt={album.title}
                          className="w-full aspect-square"
                          rounded="xl"
                        />
                        <span className="absolute right-2 bottom-2 w-8 h-8 rounded-full bg-[#F5F5F5] text-[#080808] flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity shadow-lg">
                          {isLoadingAlbum ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                          )}
                        </span>
                      </div>
                      <p className="text-sm font-medium text-[#F5F5F5] truncate">{album.title}</p>
                      <p className="text-xs text-[#A0A0A0] truncate mt-0.5">{album.artistName}</p>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* PLAYLISTS */}
          {(filter === 'all' || filter === 'playlists') && matchedPlaylists.length > 0 && (
            <section>
              <h2 className="text-base font-semibold text-[#F5F5F5] mb-3">Playlists</h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {matchedPlaylists.map((pl) => (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => openPlaylist(pl.id)}
                    className="flex items-center gap-3 p-3.5 rounded-2xl bg-[#111111] border border-white/10 hover:bg-[#171717] text-left"
                  >
                    <Artwork src={pl.coverUrl} alt={pl.title} className="w-12 h-12" rounded="lg" />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#F5F5F5] truncate">{pl.title}</p>
                      <p className="text-xs text-[#A0A0A0] truncate">{pl.ownerName}</p>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* PUBLIC JAM ROOMS */}
          {(filter === 'all' || filter === 'jam') && matchedRooms.length > 0 && (
            <section>
              <h2 className="text-base font-semibold text-[#F5F5F5] mb-3">Public Jam Rooms</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {matchedRooms.map((room) => (
                  <button
                    key={room.id}
                    type="button"
                    onClick={() => setNav('jam')}
                    className="flex items-center justify-between p-4 rounded-2xl bg-[#111111] border border-white/10 hover:bg-[#171717] text-left"
                  >
                    <div>
                      <p className="text-sm font-semibold text-[#F5F5F5]">{room.name}</p>
                      <p className="text-xs text-[#A0A0A0] mt-0.5">
                        {room.roomCode} · Host {room.hostName}
                      </p>
                    </div>
                    <Radio className="w-4 h-4 text-[#A0A0A0]" />
                  </button>
                ))}
              </div>
            </section>
          )}
          </div>
        </div>
      )}
    </div>
  );
};
