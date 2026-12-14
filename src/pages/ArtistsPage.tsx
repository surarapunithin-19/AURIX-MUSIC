import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BadgeCheck,
  Globe,
  Loader2,
  Play,
  Search,
  Share2,
  Shuffle,
  Upload,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { usePlayer } from '../context/PlayerContext';
import { aurixApi } from '../services/api';
import { useAurixStore } from '../store/useAurixStore';
import type { Artist, FilmIndustry, Track } from '../types/aurix';
import { Artwork } from '../components/common/Artwork';
import { TrackRow } from '../components/music/TrackRow';

const WORLD_REGIONS = [
  { id: 'all', label: 'All World' },
  { id: 'india', label: 'All India' },
  { id: 'tollywood', label: 'Tollywood' },
  { id: 'bollywood', label: 'Bollywood' },
  { id: 'kollywood', label: 'Kollywood' },
  { id: 'sandalwood', label: 'Sandalwood' },
  { id: 'trending', label: 'Global Trending' },
  { id: 'pop', label: 'Pop' },
  { id: 'rock', label: 'Rock' },
  { id: 'hiphop', label: 'Hip-Hop' },
  { id: 'latin', label: 'Latin' },
  { id: 'world', label: 'World Music' },
  { id: 'electronic', label: 'Electronic' },
  { id: 'classical', label: 'Classical' },
  { id: 'jazz', label: 'Jazz' },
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

export const ArtistsPage: React.FC = () => {
  const {
    user,
    artists,
    albums,
    tracks,
    follows,
    selectedArtistId,
    openArtist,
    toggleFollowArtist,
    mergeCatalogTracks,
    setAuthModalOpen,
    pushToast,
  } = useAurixStore();
  const { playTrack, toggleShuffle } = usePlayer();

  const [tab, setTab] = useState<'browse' | 'studio'>('browse');
  const [worldRegion, setWorldRegion] = useState<string>('india');
  const [searchQuery, setSearchQuery] = useState('');
  const [worldArtists, setWorldArtists] = useState<Artist[]>(artists);
  const [loadingWorld, setLoadingWorld] = useState(false);
  const [worldNotice, setWorldNotice] = useState<string | null>(null);

  const [selectedArtistOverride, setSelectedArtistOverride] = useState<Artist | null>(null);
  const [remoteTracks, setRemoteTracks] = useState<Track[]>([]);
  const [remoteAlbums, setRemoteAlbums] = useState<
    Array<{
      id: string;
      title: string;
      artistName: string;
      coverUrl: string;
      trackCount: number;
      tracks: Track[];
    }>
  >([]);
  const [remoteSimilarArtists, setRemoteSimilarArtists] = useState<Artist[]>([]);
  const [loadingArtistTracks, setLoadingArtistTracks] = useState(false);
  const [artistTracksNotice, setArtistTracksNotice] = useState<string | null>(null);

  const [myTracks, setMyTracks] = useState<Track[]>([]);
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadGenre, setUploadGenre] = useState('Indian Indie');
  const [uploadAudioUrl, setUploadAudioUrl] = useState('');
  const [uploadLicense, setUploadLicense] = useState('CC-BY 4.0 Original Master');
  const [uploadRightsHolder, setUploadRightsHolder] = useState('');
  const [uploadLyrics, setUploadLyrics] = useState('');
  const [uploading, setUploading] = useState(false);

  const worldCacheRef = useRef(new Map<string, Artist[]>());

  useEffect(() => {
    if (tab === 'studio' && user) {
      aurixApi
        .getMyArtistTracks()
        .then((res) => setMyTracks(res.tracks))
        .catch(() => {});
    }
  }, [tab, user]);

  // Fast debounced Indian & worldwide artist directory & YouTube live search
  useEffect(() => {
    if (tab !== 'browse') return;
    const cleanQ = searchQuery.trim();
    const cacheKey = `${worldRegion}:${cleanQ.toLowerCase()}`;

    const cached = worldCacheRef.current.get(cacheKey);
    if (cached) {
      setWorldArtists(cached);
      setWorldNotice(null);
      setLoadingWorld(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(
      async () => {
        setLoadingWorld(true);
        setWorldNotice(null);
        try {
          const res = await aurixApi.fetchWorldArtists(
            { query: cleanQ || undefined, region: worldRegion, limit: 36 },
            controller.signal
          );
          if (!res.quotaLimited) {
            worldCacheRef.current.set(cacheKey, res.artists);
          }
          setWorldArtists(res.artists);
          setWorldNotice(
            res.quotaLimited
              ? res.notice || 'Search is limited right now, showing saved results.'
              : null
          );
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          setWorldArtists(artists);
          setWorldNotice('Search is limited right now, showing saved results.');
        } finally {
          setLoadingWorld(false);
        }
      },
      cleanQ ? 140 : 0
    );

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [tab, worldRegion, searchQuery, artists]);

  const displayedArtists = useMemo(() => {
    const source =
      worldArtists.length > 0 ? worldArtists : searchQuery.trim() ? [] : artists;
    const seen = new Set<string>();
    return source.filter((a) => {
      if (!a?.id || seen.has(a.id)) return false;
      seen.add(a.id);
      return true;
    });
  }, [worldArtists, searchQuery, artists]);

  const activeArtist = useMemo(() => {
    if (searchQuery.trim() && displayedArtists.length === 0) {
      return null;
    }
    if (selectedArtistOverride && selectedArtistOverride.id === selectedArtistId) {
      return selectedArtistOverride;
    }
    return (
      displayedArtists.find((a) => a.id === selectedArtistId) ||
      artists.find((a) => a.id === selectedArtistId) ||
      displayedArtists[0] ||
      artists[0] ||
      null
    );
  }, [searchQuery, selectedArtistOverride, selectedArtistId, displayedArtists, artists]);

  // Load tracks, albums & similar artists for any selected artist (cache + iTunes, 0 YouTube Search)
  useEffect(() => {
    if (!activeArtist) {
      setRemoteTracks([]);
      setRemoteAlbums([]);
      setRemoteSimilarArtists([]);
      setArtistTracksNotice(null);
      return;
    }

    const controller = new AbortController();
    setLoadingArtistTracks(true);
    setArtistTracksNotice(null);
    aurixApi
      .fetchArtistTracks(activeArtist.id, controller.signal, activeArtist.name)
      .then((res) => {
        setRemoteTracks(res.tracks || []);
        setRemoteAlbums(Array.isArray(res.albums) ? res.albums : []);
        setRemoteSimilarArtists(Array.isArray(res.similarArtists) ? res.similarArtists : []);
        if (res.tracks.length > 0) mergeCatalogTracks(res.tracks);
        setArtistTracksNotice(
          res.quotaLimited
            ? res.notice || 'Search is limited right now, showing saved results.'
            : null
        );
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setRemoteTracks([]);
        setRemoteAlbums([]);
        setRemoteSimilarArtists([]);
        setArtistTracksNotice('Search is limited right now, showing saved results.');
      })
      .finally(() => setLoadingArtistTracks(false));

    return () => controller.abort();
  }, [activeArtist?.id, activeArtist?.name]);

  const artistTracks = useMemo(() => {
    if (!activeArtist) return [];
    const local = tracks.filter((t) => t.artistId === activeArtist.id);
    const merged = new Map<string, Track>();
    for (const t of [...local, ...remoteTracks]) {
      merged.set(t.id, t);
    }
    return Array.from(merged.values());
  }, [activeArtist, tracks, remoteTracks]);

  const artistAlbums = useMemo(() => {
    if (!activeArtist) return [];
    if (remoteAlbums.length > 0) {
      return remoteAlbums.map((alb) => ({
        id: alb.id,
        title: alb.title,
        coverUrl: alb.coverUrl,
        releaseType: alb.trackCount >= 5 ? 'album' : 'single',
        releaseYear: '',
        tracks: alb.tracks,
      }));
    }
    return albums
      .filter((a) => a.artistId === activeArtist.id)
      .map((alb) => ({
        id: alb.id,
        title: alb.title,
        coverUrl: alb.coverUrl,
        releaseType: alb.releaseType,
        releaseYear: String(alb.releaseYear),
        tracks: artistTracks.filter((t) => t.albumId === alb.id),
      }));
  }, [activeArtist, remoteAlbums, albums, artistTracks]);

  const similarArtists = useMemo(() => {
    if (!activeArtist) return [];
    if (remoteSimilarArtists.length > 0) return remoteSimilarArtists.slice(0, 6);
    return displayedArtists.filter((a) => a.id !== activeArtist.id).slice(0, 4);
  }, [activeArtist, remoteSimilarArtists, displayedArtists]);

  const isFollowing = activeArtist ? follows.includes(activeArtist.id) : false;

  const handleSelectArtist = (artist: Artist) => {
    setSelectedArtistOverride(artist);
    openArtist(artist.id, artist);
  };

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    setUploading(true);
    try {
      const res = await aurixApi.submitArtistTrack({
        title: uploadTitle.trim(),
        genre: uploadGenre,
        audioUrl: uploadAudioUrl.trim(),
        licenseType: uploadLicense.trim(),
        rightsHolder: uploadRightsHolder.trim() || user.displayName,
        lrcContent: uploadLyrics.trim() || undefined,
      });
      setMyTracks((prev) => [res.track, ...prev]);
      setUploadTitle('');
      setUploadLyrics('');
      pushToast(res.message);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Upload failed', 'error');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-8 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-[#A0A0A0]">
            <Globe className="w-3.5 h-3.5" />
            <span>Indian & Worldwide Full-Length Catalog</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-semibold text-[#F5F5F5] mt-1">
            Indian & World Artists
          </h1>
          <p className="text-sm text-[#A0A0A0] mt-1">
            Browse top Indian composers & vocalists (Anirudh Ravichander, A.R. Rahman, Arijit Singh, Shreya Ghoshal, Sid Sriram & more) and stream live via YouTube Music.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-full liquid-glass-floating">
          <button
            type="button"
            onClick={() => setTab('browse')}
            className={`px-4 py-1.5 rounded-full text-xs font-medium transition-colors ${
              tab === 'browse' ? 'bg-[#F5F5F5] text-[#080808]' : 'text-[#A0A0A0] hover:text-[#F5F5F5]'
            }`}
          >
            World Directory
          </button>
          <button
            type="button"
            onClick={() => setTab('studio')}
            className={`px-4 py-1.5 rounded-full text-xs font-medium transition-colors ${
              tab === 'studio' ? 'bg-[#F5F5F5] text-[#080808]' : 'text-[#A0A0A0] hover:text-[#F5F5F5]'
            }`}
          >
            Artist Studio
          </button>
        </div>
      </div>

      {tab === 'studio' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleUpload}
            className="lg:col-span-7 liquid-glass rounded-[28px] p-6 space-y-4"
          >
            <div className="flex items-center gap-2 text-sm font-semibold text-[#F5F5F5]">
              <Upload className="w-4 h-4" />
              <h2>Submit Authorized Release</h2>
            </div>
            <p className="text-xs text-[#A0A0A0]">
              Every track submission undergoes rights verification and review team moderation before entering the public stream catalog.
            </p>

            {!user && (
              <div className="p-4 rounded-2xl bg-[#171717] border border-white/10 flex items-center justify-between gap-3">
                <p className="text-xs text-[#A0A0A0]">Sign in to submit releases under your artist profile.</p>
                <button
                  type="button"
                  onClick={() => setAuthModalOpen(true)}
                  className="px-3.5 py-1.5 rounded-full bg-[#F5F5F5] text-[#080808] text-xs font-semibold whitespace-nowrap"
                >
                  Sign In
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="art-track-title" className="block text-xs text-[#A0A0A0] mb-1.5">
                  Track title
                </label>
                <input
                  id="art-track-title"
                  type="text"
                  required
                  value={uploadTitle}
                  onChange={(e) => setUploadTitle(e.target.value)}
                  placeholder="Evening Acoustic Session"
                  className="w-full rounded-xl liquid-glass-input px-3.5 py-2 text-sm text-[#F5F5F5]"
                />
              </div>
              <div>
                <label htmlFor="art-track-genre" className="block text-xs text-[#A0A0A0] mb-1.5">
                  Genre
                </label>
                <select
                  id="art-track-genre"
                  value={uploadGenre}
                  onChange={(e) => setUploadGenre(e.target.value)}
                  className="w-full rounded-xl bg-[#171717] border border-white/10 px-3.5 py-2 text-sm text-[#F5F5F5]"
                >
                  <option value="Indian Indie">Indian Indie</option>
                  <option value="Indian Classical">Indian Classical</option>
                  <option value="Indian Electronic">Indian Electronic</option>
                  <option value="Ambient">Ambient</option>
                  <option value="Modern Classical">Modern Classical</option>
                  <option value="Minimal Electronic">Minimal Electronic</option>
                  <option value="Lo-Fi">Lo-Fi</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="art-audio-url" className="block text-xs text-[#A0A0A0] mb-1.5">
                Official YouTube Watch URL
              </label>
              <input
                id="art-audio-url"
                type="url"
                required
                value={uploadAudioUrl}
                onChange={(e) => setUploadAudioUrl(e.target.value)}
                placeholder="https://www.youtube.com/watch?v=..."
                className="w-full rounded-xl liquid-glass-input px-3.5 py-2 text-sm text-[#F5F5F5] font-mono-tabular"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="art-license" className="block text-xs text-[#A0A0A0] mb-1.5">
                  License / Rights Declaration
                </label>
                <input
                  id="art-license"
                  type="text"
                  required
                  value={uploadLicense}
                  onChange={(e) => setUploadLicense(e.target.value)}
                  className="w-full rounded-xl bg-[#171717] border border-white/10 px-3.5 py-2 text-sm text-[#F5F5F5]"
                />
              </div>
              <div>
                <label htmlFor="art-rights" className="block text-xs text-[#A0A0A0] mb-1.5">
                  Rights Holder
                </label>
                <input
                  id="art-rights"
                  type="text"
                  value={uploadRightsHolder}
                  onChange={(e) => setUploadRightsHolder(e.target.value)}
                  placeholder={user?.displayName || 'Your Legal / Label Name'}
                  className="w-full rounded-xl bg-[#171717] border border-white/10 px-3.5 py-2 text-sm text-[#F5F5F5]"
                />
              </div>
            </div>

            <div>
              <label htmlFor="art-lyrics" className="block text-xs text-[#A0A0A0] mb-1.5">
                Authorized Timestamped LRC Lyrics (optional)
              </label>
              <textarea
                id="art-lyrics"
                rows={3}
                value={uploadLyrics}
                onChange={(e) => setUploadLyrics(e.target.value)}
                placeholder="[00:02.00] First line of original lyrics"
                className="w-full rounded-xl bg-[#171717] border border-white/10 px-3.5 py-2 text-xs text-[#F5F5F5] font-mono-tabular"
              />
            </div>

            <button
              type="submit"
              disabled={uploading || !user}
              className="px-5 py-2.5 rounded-full bg-[#F5F5F5] text-[#080808] text-xs font-semibold hover:bg-white disabled:opacity-40"
            >
              {uploading ? 'Submitting…' : 'Submit for Rights Verification'}
            </button>
          </form>

          <div className="lg:col-span-5 liquid-glass rounded-[28px] p-6 space-y-4">
            <h2 className="text-sm font-semibold text-[#F5F5F5]">Submission Queue & Status</h2>
            {myTracks.length === 0 ? (
              <p className="text-xs text-[#666666]">
                No studio uploads yet. Tracks you submit will display their moderation status here.
              </p>
            ) : (
              <div className="space-y-3">
                {myTracks.map((t) => (
                  <div
                    key={t.id}
                    className="p-3.5 rounded-2xl bg-[#171717] border border-white/10 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#F5F5F5] truncate">{t.title}</p>
                      <p className="text-xs text-[#666666] truncate">
                        {t.genre} · {t.playCount.toLocaleString()} plays
                      </p>
                    </div>
                    <span className="text-xs font-mono-tabular text-[#A0A0A0] capitalize shrink-0">
                      {t.approvalStatus}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Worldwide Artist Search & Region Filter */}
          <div className="space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 text-[#8E8E8E] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                role="searchbox"
                aria-label="Search any artist in the world"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search any artist in the world (India, Raga, Pop, Rock, Jazz, Electronic, Artist name)…"
                className="w-full rounded-full liquid-glass-floating pl-11 pr-11 py-3 text-sm text-[#F5F5F5] placeholder:text-[#787878] focus:outline-none focus:border-white/30"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear artist search"
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full flex items-center justify-center text-[#A0A0A0] hover:text-white hover:bg-white/10"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {WORLD_REGIONS.map((reg) => {
                const active = worldRegion === reg.id;
                return (
                  <button
                    key={reg.id}
                    type="button"
                    onClick={() => setWorldRegion(reg.id)}
                    className={`glass-tap px-3.5 py-1.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 transition-all ${
                      active
                        ? 'bg-[#F5F5F5] text-[#080808] shadow-sm'
                        : 'liquid-glass-pill text-[#B8B8B8] hover:text-white'
                    }`}
                  >
                    {reg.label}
                  </button>
                );
              })}
              {loadingWorld && (
                <span className="inline-flex items-center gap-1.5 text-xs text-[#8E8E8E] px-2 shrink-0">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Loading…</span>
                </span>
              )}
            </div>
          </div>

          {worldNotice && (
            <div
              role="status"
              className="rounded-2xl bg-[#141416] border border-white/15 px-4 py-3 flex items-center gap-2.5 text-xs text-[#D4D4DC]"
            >
              <AlertCircle className="w-4 h-4 text-[#A0A0A0] shrink-0" />
              <span>{worldNotice}</span>
            </div>
          )}

          {/* Worldwide & Indian Artist Switcher Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
            {displayedArtists.slice(0, 18).map((artist) => {
              const selected = activeArtist?.id === artist.id;
              return (
                <button
                  key={artist.id}
                  type="button"
                  onClick={() => handleSelectArtist(artist)}
                  className={`glass-tap p-3 rounded-[22px] text-left flex items-center gap-3 transition-all ${
                    selected
                      ? 'liquid-glass-floating border-white/30 bg-white/[0.12]'
                      : 'liquid-glass hover:border-white/20'
                  }`}
                >
                  <Artwork
                    src={artist.avatarUrl}
                    alt={artist.name}
                    className="w-11 h-11 shrink-0"
                    rounded="full"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-[#F5F5F5] truncate">{artist.name}</p>
                    <p className="text-[11px] text-[#8E8E8E] truncate">
                      {artist.industries?.length
                        ? artist.industries
                            .slice(0, 2)
                            .map((ind) => formatIndustryLabel(ind))
                            .filter(Boolean)
                            .join(' · ')
                        : `${artist.region} · ${artist.genres[0] || 'Music'}`}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>

          {displayedArtists.length === 0 && !loadingWorld && searchQuery.trim() && (
            <div role="status" className="liquid-glass rounded-[24px] p-6 text-center space-y-1.5">
              <p className="text-sm font-medium text-[#F5F5F5]">
                No artists found for &apos;{searchQuery.trim()}&apos;.
              </p>
              <p className="text-xs text-[#8E8E8E]">
                Try another artist name, film industry filter, or clear your search.
              </p>
            </div>
          )}

          {activeArtist && (
            <div className="space-y-8">
              {/* Artist Hero */}
              <div className="liquid-glass-floating rounded-[32px] p-6 sm:p-8 flex flex-col sm:flex-row gap-6 items-start sm:items-center">
                <Artwork
                  src={activeArtist.avatarUrl}
                  alt={activeArtist.name}
                  className="w-28 h-28 sm:w-36 sm:h-36 ring-1 ring-white/20"
                  rounded="full"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-xs text-[#B5B5B5]">
                    {activeArtist.verified && <BadgeCheck className="w-4 h-4 text-[#F5F5F5]" />}
                    <span>
                      {activeArtist.verified ? 'Verified Artist' : 'Independent Artist'} ·{' '}
                      {activeArtist.region}
                      {activeArtist.industries?.length
                        ? ` · ${activeArtist.industries
                            .map((ind) => formatIndustryLabel(ind))
                            .filter(Boolean)
                            .join(' / ')}`
                        : ''}
                    </span>
                  </div>
                  <h2 className="text-3xl font-semibold text-[#F5F5F5] mt-1">
                    {activeArtist.name}
                  </h2>
                  <p className="text-sm text-[#B5B5B5] mt-2 max-w-2xl leading-relaxed">
                    {activeArtist.bio}
                  </p>
                  <p className="text-xs text-[#8E8E8E] mt-2 font-mono-tabular">
                    {activeArtist.followerCount.toLocaleString()} followers ·{' '}
                    {activeArtist.monthlyListeners.toLocaleString()} monthly listeners ·{' '}
                    {activeArtist.genres.join(' / ')}
                  </p>

                  <div className="mt-5 flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      disabled={artistTracks.length === 0}
                      onClick={() => artistTracks[0] && playTrack(artistTracks[0], artistTracks)}
                      className="glass-tap flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#F5F5F5] text-[#080808] text-xs font-semibold hover:bg-white disabled:opacity-40"
                    >
                      <Play className="w-3.5 h-3.5 fill-[#080808]" />
                      <span>Play All</span>
                    </button>
                    <button
                      type="button"
                      disabled={artistTracks.length === 0}
                      onClick={() => {
                        if (artistTracks.length === 0) return;
                        toggleShuffle();
                        playTrack(artistTracks[0], artistTracks);
                      }}
                      className="glass-tap flex items-center gap-2 px-4 py-2.5 rounded-full liquid-glass-pill text-xs text-[#F5F5F5] hover:bg-white/20 disabled:opacity-40"
                    >
                      <Shuffle className="w-3.5 h-3.5" />
                      <span>Shuffle</span>
                    </button>
                    <button
                      type="button"
                      data-testid="artist-follow-btn"
                      onClick={() =>
                        void toggleFollowArtist(activeArtist.id, {
                          artistName: activeArtist.name,
                          avatarUrl: activeArtist.avatarUrl,
                          region: activeArtist.region,
                          genres: activeArtist.genres,
                        })
                      }
                      className={`glass-tap flex items-center gap-2 px-4 py-2.5 rounded-full border text-xs font-medium transition-colors ${
                        isFollowing
                          ? 'bg-white/15 border-white/30 text-[#F5F5F5]'
                          : 'liquid-glass-pill text-[#B5B5B5] hover:text-[#F5F5F5]'
                      }`}
                    >
                      {isFollowing ? <UserCheck className="w-3.5 h-3.5" /> : <UserPlus className="w-3.5 h-3.5" />}
                      <span>{isFollowing ? 'Following' : 'Follow'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(
                            `${window.location.origin}/?artist=${activeArtist.slug}`
                          );
                          pushToast('Artist profile link copied');
                        } catch {
                          pushToast(`Profile: ${activeArtist.name}`);
                        }
                      }}
                      className="glass-tap flex items-center gap-2 px-4 py-2.5 rounded-full liquid-glass-pill text-xs text-[#B5B5B5] hover:text-[#F5F5F5]"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      <span>Share</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Popular Tracks */}
              <section>
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-base font-semibold text-[#F5F5F5]">
                    Popular Full-Length Tracks
                  </h3>
                  {loadingArtistTracks && (
                    <span className="inline-flex items-center gap-1.5 text-xs text-[#8E8E8E]">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Loading discography…</span>
                    </span>
                  )}
                </div>
                {artistTracksNotice && (
                  <div
                    role="status"
                    className="mb-3 rounded-2xl bg-[#141416] border border-white/15 px-4 py-3 flex items-center gap-2.5 text-xs text-[#D4D4DC]"
                  >
                    <AlertCircle className="w-4 h-4 text-[#A0A0A0] shrink-0" />
                    <span>{artistTracksNotice}</span>
                  </div>
                )}
                <div className="liquid-glass rounded-[24px] p-2 divide-y divide-white/[0.06]">
                  {artistTracks.length > 0 ? (
                    artistTracks.map((t, i) => (
                      <TrackRow
                        key={t.id}
                        track={t}
                        index={i}
                        queueContext={artistTracks}
                        subtitleExtra={
                          formatIndustryLabel(t.industry)
                            ? `${formatIndustryLabel(t.industry)} · ${t.playCount.toLocaleString()} plays`
                            : `${t.playCount.toLocaleString()} plays`
                        }
                      />
                    ))
                  ) : !loadingArtistTracks ? (
                    <p className="p-4 text-xs text-[#8E8E8E]">
                      No full-length tracks available for {activeArtist.name} right now.
                    </p>
                  ) : null}
                </div>
              </section>

              {/* Discography & Similar Artists */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
                <section className="lg:col-span-7">
                  <h3 className="text-base font-semibold text-[#F5F5F5] mb-3">Albums & Singles</h3>
                  {artistAlbums.length > 0 ? (
                    <div className="grid grid-cols-2 gap-4">
                      {artistAlbums.map((alb) => {
                        const albTracks = alb.tracks.length > 0 ? alb.tracks : artistTracks;
                        return (
                          <button
                            key={alb.id}
                            type="button"
                            onClick={() => albTracks[0] && playTrack(albTracks[0], albTracks)}
                            className="p-3.5 rounded-[24px] liquid-glass hover:-translate-y-0.5 hover:border-white/20 transition-all text-left"
                          >
                            <Artwork src={alb.coverUrl} alt={alb.title} className="w-full aspect-square mb-2.5" rounded="xl" />
                            <p className="text-sm font-medium text-[#F5F5F5] truncate">{alb.title}</p>
                            <p className="text-xs text-[#8E8E8E] capitalize">
                              {alb.releaseType}
                              {alb.releaseYear ? ` · ${alb.releaseYear}` : alb.tracks.length > 0 ? ` · ${alb.tracks.length} songs` : ''}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="liquid-glass rounded-[24px] p-5 text-xs text-[#8E8E8E]">
                      Full-length singles and albums stream directly from the Popular Tracks list above.
                    </div>
                  )}
                </section>

                <section className="lg:col-span-5">
                  <h3 className="text-base font-semibold text-[#F5F5F5] mb-3">Similar Artists</h3>
                  <div className="space-y-2.5">
                    {similarArtists.map((sim) => (
                      <button
                        key={sim.id}
                        type="button"
                        onClick={() => handleSelectArtist(sim)}
                        className="w-full flex items-center gap-3 p-3 rounded-[22px] liquid-glass hover:border-white/20 transition-all text-left"
                      >
                        <Artwork src={sim.avatarUrl} alt={sim.name} className="w-12 h-12" rounded="full" />
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#F5F5F5] truncate">{sim.name}</p>
                          <p className="text-xs text-[#8E8E8E] truncate">
                            {sim.region} · {sim.genres.join(' · ')}
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                </section>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
