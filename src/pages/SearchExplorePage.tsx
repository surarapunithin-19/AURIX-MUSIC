import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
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
import { aurixApi, type YouTubeApiError } from '../services/api';
import { useAurixStore } from '../store/useAurixStore';
import type { Album, Artist, Track } from '../types/aurix';
import { mergeAndDedupeGlobalSearch } from '../utils/searchMerge';
import { Artwork } from '../components/common/Artwork';
import { TrackRow } from '../components/music/TrackRow';

const TRENDING_TERMS = [
  'Anirudh Ravichander',
  'A.R. Rahman',
  'Arijit Singh',
  'Sid Sriram',
  'Shreya Ghoshal',
  'Monsoon Raga',
];

const REGIONAL_INDIA_TAGS = [
  { id: 'indian', label: 'Indian' },
  { id: 'bollywood', label: 'Bollywood' },
  { id: 'classical', label: 'Classical' },
  { id: 'devotional', label: 'Devotional' },
  { id: 'sitar', label: 'Sitar' },
  { id: 'tabla', label: 'Tabla' },
  { id: 'lofi', label: 'Lo-Fi' },
] as const;

const REGIONAL_INDIA_LANGUAGES = [
  { id: 'all', label: 'All Languages' },
  { id: 'hindi', label: 'Hindi' },
  { id: 'telugu', label: 'Telugu' },
  { id: 'tamil', label: 'Tamil' },
  { id: 'malayalam', label: 'Malayalam' },
  { id: 'punjabi', label: 'Punjabi' },
] as const;

const DISCOVER_GENRES = [
  { id: 'trending', label: 'Trending India' },
  { id: 'indian', label: 'Indian' },
  { id: 'bollywood', label: 'Bollywood' },
  { id: 'tamil', label: 'Tamil' },
  { id: 'telugu', label: 'Telugu' },
  { id: 'punjabi', label: 'Punjabi' },
  { id: 'classical', label: 'Classical' },
  { id: 'lofi', label: 'Lo-Fi' },
  { id: 'indie', label: 'Indie' },
  { id: 'cinematic', label: 'Cinematic' },
] as const;

interface CachedGlobalSearch {
  query: string;
  songs: Track[];
  artists: Artist[];
  albums: Album[];
  youtubeConfigured: boolean;
  supabaseConfigured: boolean;
  youtubeError?: YouTubeApiError | null;
}

function formatApiErrorBanner(err: YouTubeApiError): string {
  const codePart = [err.status ? `HTTP ${err.status}` : null, err.reason || null]
    .filter(Boolean)
    .join(' · ');
  return codePart ? `YouTube Data API v3 Error (${codePart}): ${err.message}` : err.message;
}

export const SearchExplorePage: React.FC<{ mode: 'search' | 'explore' }> = ({ mode }) => {
  const {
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
  } = useAurixStore();
  const { playTrack } = usePlayer();

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'songs' | 'artists' | 'albums' | 'playlists' | 'jam'>('all');
  const [selectedGenre, setSelectedGenre] = useState<string>('All');
  const [selectedRegion, setSelectedRegion] = useState<string>('All');

  // Live merged global search state (YouTube Data API v3 + Supabase tracks + AURIX catalog)
  const [globalSearchResult, setGlobalSearchResult] = useState<CachedGlobalSearch | null>(null);
  const [searchingGlobal, setSearchingGlobal] = useState(false);
  const [loadingAlbumId, setLoadingAlbumId] = useState<string | null>(null);
  const [youtubeReady, setYoutubeReady] = useState(youtubeConfigured);
  const globalSearchCacheRef = useRef<Map<string, CachedGlobalSearch>>(new Map());

  // Explore: Regional: India live YouTube Music discovery state
  const [regionalTag, setRegionalTag] = useState<string>('indian');
  const [regionalLanguage, setRegionalLanguage] = useState<string>('all');
  const [regionalTracks, setRegionalTracks] = useState<Track[]>([]);
  const [loadingRegional, setLoadingRegional] = useState(false);
  const [regionalError, setRegionalError] = useState<YouTubeApiError | null>(null);
  const regionalCacheRef = useRef<Map<string, Track[]>>(new Map());

  // Explore: YouTube Music Discovery state (Trending + Indian & Genre tabs)
  const [discoverTab, setDiscoverTab] = useState<string>('trending');
  const [discoverTracks, setDiscoverTracks] = useState<Track[]>([]);
  const [loadingDiscover, setLoadingDiscover] = useState(false);
  const [discoverError, setDiscoverError] = useState<YouTubeApiError | null>(null);
  const discoverCacheRef = useRef<Map<string, Track[]>>(new Map());

  useEffect(() => {
    setYoutubeReady(youtubeConfigured);
  }, [youtubeConfigured]);

  const genres = useMemo(
    () => ['All', ...Array.from(new Set(tracks.map((t) => t.genre)))],
    [tracks]
  );
  const regions = useMemo(
    () => ['All', ...Array.from(new Set(tracks.map((t) => t.region)))],
    [tracks]
  );

  // Live debounced global search across YouTube Data API v3 + Supabase tracks
  useEffect(() => {
    const clean = query.trim();
    if (mode !== 'search' || !clean) {
      setGlobalSearchResult(null);
      setSearchingGlobal(false);
      return;
    }

    const cacheKey = clean.toLowerCase();
    const cached = globalSearchCacheRef.current.get(cacheKey);
    if (cached && !cached.youtubeError) {
      setGlobalSearchResult(cached);
      setYoutubeReady(cached.youtubeConfigured);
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
          songs: res.songs,
          artists: res.artists,
          albums: res.albums,
          youtubeConfigured: Boolean(res.youtubeConfigured),
          supabaseConfigured: Boolean(res.supabaseConfigured),
          youtubeError: res.youtubeError ?? null,
        };
        setYoutubeReady(Boolean(res.youtubeConfigured));
        setGlobalSearchResult(payload);
        if (!res.youtubeError) {
          globalSearchCacheRef.current.set(cacheKey, payload);
        }
      } catch (err) {
        if ((err as Error)?.name === 'AbortError' || controller.signal.aborted) return;
        const message = err instanceof Error ? err.message : 'Search request failed.';
        setGlobalSearchResult({
          query: clean,
          songs: [],
          artists: [],
          albums: [],
          youtubeConfigured: youtubeReady,
          supabaseConfigured: false,
          youtubeError: {
            reason: 'requestFailed',
            message,
          },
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

  // Explore tab: load live "Regional: India" full-length YouTube Music tracks
  useEffect(() => {
    if (mode !== 'explore') return;

    const cacheKey = `${regionalTag}:${regionalLanguage}`;
    const cached = regionalCacheRef.current.get(cacheKey);
    if (cached) {
      setRegionalTracks(cached);
      setRegionalError(null);
      setLoadingRegional(false);
      return;
    }

    const controller = new AbortController();
    setLoadingRegional(true);
    setRegionalError(null);

    void aurixApi
      .fetchRegionalIndia(
        { tag: regionalTag, language: regionalLanguage, limit: 16 },
        controller.signal
      )
      .then((res) => {
        if (controller.signal.aborted) return;
        setYoutubeReady(Boolean(res.youtubeConfigured));
        setRegionalTracks(res.tracks);
        setRegionalError(res.youtubeError ?? null);
        if (res.youtubeConfigured && !res.youtubeError) {
          regionalCacheRef.current.set(cacheKey, res.tracks);
        }
      })
      .catch((err) => {
        if ((err as Error)?.name === 'AbortError' || controller.signal.aborted) return;
        setRegionalTracks([]);
        setRegionalError({
          reason: 'requestFailed',
          message: err instanceof Error ? err.message : 'Failed to load Regional: India feed.',
        });
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoadingRegional(false);
        }
      });

    return () => controller.abort();
  }, [mode, regionalTag, regionalLanguage]);

  // Explore tab: load full-length YouTube Music tracks by Trending or Genre
  useEffect(() => {
    if (mode !== 'explore') return;

    const cached = discoverCacheRef.current.get(discoverTab);
    if (cached) {
      setDiscoverTracks(cached);
      setDiscoverError(null);
      setLoadingDiscover(false);
      return;
    }

    const controller = new AbortController();
    setLoadingDiscover(true);
    setDiscoverError(null);

    void aurixApi
      .fetchExploreDiscover(
        discoverTab === 'trending'
          ? { mode: 'trending', limit: 12 }
          : { mode: 'genre', genre: discoverTab, limit: 12 },
        controller.signal
      )
      .then((res) => {
        if (controller.signal.aborted) return;
        setYoutubeReady(Boolean(res.youtubeConfigured));
        setDiscoverTracks(res.tracks);
        setDiscoverError(res.youtubeError ?? null);
        if (res.youtubeConfigured && !res.youtubeError) {
          discoverCacheRef.current.set(discoverTab, res.tracks);
        }
      })
      .catch((err) => {
        if ((err as Error)?.name === 'AbortError' || controller.signal.aborted) return;
        setDiscoverTracks([]);
        setDiscoverError({
          reason: 'requestFailed',
          message: err instanceof Error ? err.message : 'Failed to load YouTube Music discovery.',
        });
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
        songs: globalSearchResult.songs,
        artists: globalSearchResult.artists,
        albums: globalSearchResult.albums,
      };
    }
    return mergeAndDedupeGlobalSearch({
      query: trimmedQuery,
      localTracks: tracks,
      localArtists: artists,
      localAlbums: albums,
    });
  }, [q, trimmedQuery, globalSearchResult, tracks, artists, albums]);

  const matchedPlaylists = useMemo(() => {
    if (!q) return [];
    return playlists.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.ownerName.toLowerCase().includes(q)
    );
  }, [playlists, q]);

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
    return tracks.filter(
      (t) =>
        (selectedGenre === 'All' || t.genre === selectedGenre) &&
        (selectedRegion === 'All' || t.region === selectedRegion)
    );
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
      const res = await aurixApi.fetchAlbumTracks(album.id);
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
    const activeLangLabel =
      REGIONAL_INDIA_LANGUAGES.find((l) => l.id === regionalLanguage)?.label ?? 'All Languages';

    return (
      <div className="space-y-10 pb-8">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold text-[#F5F5F5]">Explore</h1>
          <p className="text-sm text-[#A0A0A0] mt-1">
            Live Indian & global full-length playback powered by YouTube Data API v3, Supabase tracks, and AURIX Indian releases.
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
                  Regional: India
                </h2>
              </div>
              <p className="text-xs text-[#A0A0A0] mt-1">
                Live full-length Indian music from YouTube Data API v3 (regionCode=IN) across regional genres and languages.
              </p>
            </div>
            <span className="text-xs font-mono-tabular text-[#666666]">
              {loadingRegional
                ? 'Syncing…'
                : `${regionalTracks.length} full-length ${regionalTracks.length === 1 ? 'track' : 'tracks'}`}
            </span>
          </div>

          {/* Tag & Language Filter Bars */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div
              role="tablist"
              aria-label="Regional India tags"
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

            <div
              role="group"
              aria-label="Regional India language filter"
              className="flex items-center gap-1 p-1 rounded-2xl bg-[#0D0D0D]/80 border border-white/10 self-start lg:self-auto overflow-x-auto max-w-full"
            >
              {REGIONAL_INDIA_LANGUAGES.map((lang) => (
                <button
                  key={lang.id}
                  type="button"
                  aria-pressed={regionalLanguage === lang.id}
                  onClick={() => setRegionalLanguage(lang.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap transition-colors ${
                    regionalLanguage === lang.id
                      ? 'bg-[#F5F5F5] text-[#080808]'
                      : 'text-[#A0A0A0] hover:text-[#F5F5F5]'
                  }`}
                >
                  {lang.label}
                </button>
              ))}
            </div>
          </div>

          {loadingRegional ? (
            <div className="p-6 rounded-2xl bg-[#111111]/85 border border-white/10 flex items-center gap-2.5 text-xs text-[#A0A0A0]">
              <Loader2 className="w-4 h-4 animate-spin text-[#F5F5F5]" />
              <span>
                Fetching full-length {activeTagLabel}
                {regionalLanguage !== 'all' ? ` · ${activeLangLabel}` : ''} tracks from YouTube Data API v3…
              </span>
            </div>
          ) : regionalError ? (
            <div
              role="alert"
              className="p-5 rounded-2xl bg-[#171111] border border-red-400/30 flex items-start gap-3 text-left"
            >
              <AlertCircle className="w-4 h-4 text-red-300 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="text-xs font-semibold text-[#F5F5F5]">
                  {formatApiErrorBanner(regionalError)}
                </p>
                <p className="text-xs text-[#A0A0A0]">
                  Verify that <span className="font-mono text-[#F5F5F5]">YOUTUBE_API_KEY</span> in Settings &gt; Secrets has YouTube Data API v3 enabled and allows server requests.
                </p>
              </div>
            </div>
          ) : regionalTracks.length > 0 ? (
            <div className="bg-[#0E0E0E]/85 border border-white/10 rounded-2xl p-2 divide-y divide-white/[0.06]">
              {regionalTracks.map((track, idx) => (
                <TrackRow
                  key={track.id}
                  track={track}
                  index={idx}
                  queueContext={regionalTracks}
                  subtitleExtra={`${track.albumTitle} · YouTube Official`}
                />
              ))}
            </div>
          ) : (
            <div className="p-8 rounded-2xl bg-[#111111]/85 border border-white/10 text-center space-y-2">
              <p className="text-sm font-medium text-[#F5F5F5]">
                No full-length YouTube Music tracks found for {activeTagLabel}
                {regionalLanguage !== 'all' ? ` in ${activeLangLabel}` : ''}.
              </p>
              {(regionalTag !== 'indian' || regionalLanguage !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setRegionalTag('indian');
                    setRegionalLanguage('all');
                  }}
                  className="mt-2 px-4 py-2 rounded-xl bg-[#1C1C1C] border border-white/10 text-xs font-medium text-[#F5F5F5] hover:bg-[#252525] transition-colors"
                >
                  Show Indian · All Languages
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

          {loadingDiscover ? (
            <div className="p-6 rounded-2xl bg-[#111111] border border-white/10 flex items-center gap-2.5 text-xs text-[#A0A0A0]">
              <Loader2 className="w-4 h-4 animate-spin text-[#F5F5F5]" />
              <span>Loading YouTube Music tracks…</span>
            </div>
          ) : discoverError ? (
            <div
              role="alert"
              className="p-5 rounded-2xl bg-[#171111] border border-red-400/30 flex items-start gap-3 text-left"
            >
              <AlertCircle className="w-4 h-4 text-red-300 shrink-0 mt-0.5" />
              <p className="text-xs font-medium text-[#F5F5F5]">
                {formatApiErrorBanner(discoverError)}
              </p>
            </div>
          ) : discoverTracks.length > 0 ? (
            <div className="bg-[#111111] border border-white/10 rounded-2xl p-2 divide-y divide-white/[0.06]">
              {discoverTracks.map((track, idx) => (
                <TrackRow
                  key={track.id}
                  track={track}
                  index={idx}
                  queueContext={discoverTracks}
                  subtitleExtra={`${track.albumTitle} · YouTube Official`}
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
            {artists.map((artist) => (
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
                  {artist.languages?.length
                    ? artist.languages.slice(0, 3).join(' · ')
                    : `${artist.region} · ${artist.followerCount.toLocaleString()} followers`}
                </p>
              </button>
            ))}
          </div>
        </section>
      </div>
    );
  }

  const matchedSongs = mergedSearch.songs;
  const matchedArtists = mergedSearch.artists;
  const matchedAlbums = mergedSearch.albums;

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

  const activeYouTubeError =
    serverSettledForQuery && globalSearchResult?.youtubeError
      ? globalSearchResult.youtubeError
      : null;

  const visibleFilterEmpty =
    serverSettledForQuery &&
    ((filter === 'songs' && matchedSongs.length === 0) ||
      (filter === 'artists' && matchedArtists.length === 0) ||
      (filter === 'albums' && matchedAlbums.length === 0) ||
      (filter === 'playlists' && matchedPlaylists.length === 0) ||
      (filter === 'jam' && matchedRooms.length === 0));

  return (
    <div className="space-y-8 pb-8">
      <div>
        <h1 className="text-2xl sm:text-3xl font-semibold text-[#F5F5F5]">Search</h1>
        <p className="text-sm text-[#A0A0A0] mt-1">
          Live search powered by YouTube Data API v3 (India) merged with Supabase tracks — grouped into Songs, Artists, and Albums with YouTube IFrame playback.
        </p>
      </div>

      {/* Floating Glass Search Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (trimmedQuery) addRecentSearch(trimmedQuery);
        }}
        className="liquid-glass rounded-2xl flex items-center gap-3 px-4 py-3"
      >
        <SearchIcon className="w-5 h-5 text-[#A0A0A0] shrink-0" />
        <label htmlFor="global-search-input" className="sr-only">
          Search Indian and global songs, artists, or albums via YouTube Data API v3
        </label>
        <input
          id="global-search-input"
          type="text"
          role="searchbox"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search songs, Indian artists, or albums via YouTube Music…"
          className="flex-1 bg-transparent text-sm text-[#F5F5F5] placeholder-[#666666] focus:outline-none"
        />
        {searchingGlobal && (
          <Loader2 className="w-4 h-4 animate-spin text-[#A0A0A0] shrink-0" aria-label="Searching" />
        )}
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label="Clear search query"
            className="w-8 h-8 flex items-center justify-center rounded-lg text-[#A0A0A0] hover:text-[#F5F5F5]"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </form>

      {/* Filter Tabs with live counts */}
      {q && (
        <div className="flex items-center gap-1 p-1 rounded-xl bg-[#111111] border border-white/10 overflow-x-auto max-w-full">
          {(
            [
              ['all', 'All', matchedSongs.length + matchedArtists.length + matchedAlbums.length],
              ['songs', 'Songs', matchedSongs.length],
              ['artists', 'Artists', matchedArtists.length],
              ['albums', 'Albums', matchedAlbums.length],
              ['playlists', 'Playlists', matchedPlaylists.length],
              ['jam', 'Jam Rooms', matchedRooms.length],
            ] as const
          ).map(([id, label, count]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors flex items-center gap-1.5 ${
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
      )}

      {/* Initial Discovery State */}
      {!q && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="bg-[#111111] border border-white/10 rounded-2xl p-5">
            <h2 className="text-sm font-semibold text-[#F5F5F5] mb-3">Recent Searches</h2>
            <div className="flex flex-wrap gap-2">
              {recentSearches.map((term) => (
                <button
                  key={term}
                  type="button"
                  onClick={() => setQuery(term)}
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
                  onClick={() => {
                    setQuery(term);
                    addRecentSearch(term);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-[#171717] border border-white/10 text-xs text-[#A0A0A0] hover:text-[#F5F5F5] hover:bg-[#202020]"
                >
                  {term}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Unified Merged & De-Duplicated Search Results */}
      {q && (
        <div className="space-y-8">
          {searchingGlobal && !hasAnyResults && (
            <div className="bg-[#111111] border border-white/10 rounded-2xl p-6 flex items-center gap-2.5 text-xs text-[#A0A0A0]">
              <Loader2 className="w-4 h-4 animate-spin text-[#F5F5F5]" />
              <span>Searching YouTube Data API v3 (India) and Supabase tracks…</span>
            </div>
          )}

          {/* Actual YouTube API Error Banner */}
          {activeYouTubeError && (
            <div
              role="alert"
              className="rounded-2xl bg-[#1A1111] border border-red-400/35 p-5 flex items-start gap-3"
            >
              <AlertCircle className="w-5 h-5 text-red-300 shrink-0 mt-0.5" />
              <div className="space-y-1 min-w-0">
                <p className="text-sm font-semibold text-[#F5F5F5]">
                  {formatApiErrorBanner(activeYouTubeError)}
                </p>
                <p className="text-xs text-[#B5B5B5]">
                  {!youtubeReady
                    ? 'Add a valid YOUTUBE_API_KEY in Settings > Secrets with YouTube Data API v3 enabled.'
                    : 'Check your YOUTUBE_API_KEY in Settings > Secrets and ensure YouTube Data API v3 is enabled in Google Cloud Console without browser-only referrer restrictions.'}
                </p>
              </div>
            </div>
          )}

          {serverSettledForQuery && !hasAnyResults && !activeYouTubeError && (
            <div
              role="status"
              className="liquid-glass rounded-2xl p-8 text-center space-y-2"
            >
              <p className="text-sm font-medium text-[#F5F5F5]">
                No results for &apos;{trimmedQuery}&apos; across YouTube Music and Supabase tracks.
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
                      track.source === 'youtube'
                        ? `${track.albumTitle} · YouTube Official`
                        : track.albumTitle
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
                      {artist.languages?.length
                        ? artist.languages.slice(0, 3).join(' · ')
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
      )}
    </div>
  );
};
