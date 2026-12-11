export type UserRole = 'listener' | 'artist' | 'admin';

export type FilmIndustry = 'tollywood' | 'bollywood' | 'kollywood' | 'sandalwood';
export type IndustryFilter = 'all' | FilmIndustry;

export interface UserPreferences {
  showListeningActivity: 'everyone' | 'friends' | 'nobody';
  allowFriendRequests: 'everyone' | 'nobody';
  allowJamInvites: 'everyone' | 'friends' | 'nobody';
  publicPlaylistsDefault: boolean;
  appearOnline: boolean;
  notifyFriendRequests: boolean;
  notifyJamInvites: boolean;
  notifyArtistReleases: boolean;
}

export interface UserProfile {
  id: string;
  email: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  avatarId?: string | null;
  avatarUpdatedAt?: number;
  bio: string;
  favouriteGenres: string[];
  preferredArtists?: string[];
  tasteOnboardingCompleted?: boolean;
  notInterestedTrackIds?: string[];
  notInterestedArtists?: string[];
  roles: UserRole[];
  isSuspended: boolean;
  isOnline: boolean;
  currentTrackId?: string | null;
  preferences: UserPreferences;
  createdAt: string;
}

export interface Artist {
  id: string;
  name: string;
  slug: string;
  avatarUrl: string;
  bio: string;
  verified: boolean;
  region: string;
  industries?: FilmIndustry[];
  genres: string[];
  followerCount: number;
  monthlyListeners: number;
  ownerUserId?: string;
}

export interface Album {
  id: string;
  artistId: string;
  artistName: string;
  title: string;
  coverUrl: string;
  releaseYear: number;
  releaseType: 'album' | 'single' | 'ep';
  genre: string;
}

export interface TrackRights {
  licenseType: string;
  licenseUrl?: string;
  rightsHolder: string;
  territories: string[];
  verified: boolean;
}

export type AudioMatchTier = 'topic' | 'official-audio' | 'label-audio' | 'video-fallback';

export interface Track {
  id: string;
  externalId?: string;
  source?: 'aurix' | 'youtube' | 'itunes';
  youtubeVideoId?: string;
  needsVideoResolution?: boolean;
  itunesTrackId?: string;
  itunesCollectionId?: string;
  audioMatchTier?: AudioMatchTier;
  isAudioFallback?: boolean;
  albumId: string;
  albumTitle: string;
  artistId: string;
  artistName: string;
  title: string;
  durationSeconds: number;
  audioUrl: string;
  coverUrl: string;
  genre: string;
  moods: string[];
  region: string;
  industry?: FilmIndustry;
  playCount: number;
  isTrending?: boolean;
  approvalStatus: 'pending' | 'approved' | 'rejected';
  isExternal?: boolean;
  externalSource?: string;
  rights: TrackRights;
  createdAt: string;
}

export interface LyricLine {
  timeSeconds: number;
  text: string;
}

export interface TrackLyrics {
  trackId: string;
  provider: string;
  isSynced: boolean;
  lrcContent: string;
  lines: LyricLine[];
}

export interface Playlist {
  id: string;
  ownerId: string;
  ownerName: string;
  title: string;
  description: string;
  coverUrl: string;
  isPublic: boolean;
  isCollaborative: boolean;
  likeCount: number;
  trackIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface ListeningHistoryEntry {
  id: string;
  userId: string;
  trackId: string;
  progressSeconds: number;
  durationSeconds?: number;
  eventType?: 'play' | 'repeat' | 'like' | 'playlist_add' | 'skip';
  qualified?: boolean;
  skipped: boolean;
  playedAt: string;
  trackSnapshot?: Track;
}

export interface FriendRequest {
  id: string;
  senderId: string;
  senderName: string;
  senderUsername: string;
  senderAvatar: string;
  receiverId: string;
  status: 'pending' | 'accepted' | 'rejected';
  createdAt: string;
}

export interface JamPlaybackState {
  currentTrackId: string | null;
  isPlaying: boolean;
  positionSeconds: number;
  startedAtMs: number;
  serverTimeMs: number;
}

export interface JamQueueItem {
  id: string;
  trackId: string;
  track?: Track;
  addedByUserId: string;
  addedByName: string;
  voterIds: string[];
  addedAt: string;
}

export interface JamFloatingReaction {
  id: string;
  roomId: string;
  userId: string;
  userName: string;
  emoji: string;
  createdAt: string;
}

export interface JamMessage {
  id: string;
  roomId: string;
  userId: string;
  userName: string;
  userAvatar?: string;
  content: string;
  reaction?: string;
  sharedTrackId?: string;
  createdAt: string;
}

export interface JamParticipant {
  userId: string;
  displayName: string;
  username: string;
  avatarUrl: string;
  avatarId?: string | null;
  isHost: boolean;
  joinedAt: string;
}

export interface JamRoom {
  id: string;
  name: string;
  roomCode: string;
  hostId: string;
  hostName: string;
  isPublic: boolean;
  allowParticipantControls: boolean;
  isActive: boolean;
  participants: JamParticipant[];
  playback: JamPlaybackState;
  activeTrack?: Track | null;
  queue: JamQueueItem[];
  messages: JamMessage[];
  skipVotes?: string[];
  connectedCount?: number;
  createdAt: string;
}

export interface NotificationItem {
  id: string;
  userId: string;
  category:
    | 'friend_request'
    | 'friend_accepted'
    | 'jam_invite'
    | 'jam_activity'
    | 'playlist_collab'
    | 'artist_release'
    | 'security';
  title: string;
  body: string;
  isRead: boolean;
  createdAt: string;
}

export interface RecommendationResult {
  title: string;
  summary: string;
  source: 'gemini' | 'metadata-fallback';
  items: Array<{
    track: Track;
    explanation: string;
  }>;
}

export interface AiPlaylistItem {
  id: string;
  suggestedTitle: string;
  suggestedArtist: string;
  track: Track | null;
  coverUrl: string;
  albumTitle: string;
  durationSeconds: number;
  matchSource: 'catalog' | 'youtube' | 'itunes-metadata';
  playable: boolean;
}

export interface AiPlaylistResult {
  title: string;
  description: string;
  prompt: string;
  items: AiPlaylistItem[];
  tracks: Track[];
}

export type SleepTimerMode = 'off' | '15' | '30' | '45' | '60' | 'end-of-song';

export interface ModerationReport {
  id: string;
  reporterId: string;
  reporterName: string;
  targetType: 'track' | 'jam_room' | 'jam_message' | 'user';
  targetId: string;
  reason: string;
  status: 'open' | 'resolved' | 'dismissed';
  createdAt: string;
}

export interface AdminAuditLog {
  id: string;
  adminId: string;
  adminName: string;
  action: string;
  targetType: string;
  targetId: string;
  details: string;
  createdAt: string;
}

export type RepeatMode = 'off' | 'all' | 'one';

export type NavSection =
  | 'home'
  | 'search'
  | 'explore'
  | 'library'
  | 'playlists'
  | 'artists'
  | 'discover-ai'
  | 'jam'
  | 'profile'
  | 'settings'
  | 'notifications'
  | 'admin';

export interface TopArtistSummary {
  artistId: string;
  artistName: string;
  avatarUrl: string;
  playCount: number;
  qualifiedPlayCount: number;
  topIndustry?: FilmIndustry;
}

export interface TasteProfile {
  topArtists: string[];
  topIndustries: FilmIndustry[];
  topGenres: string[];
  topMoods: string[];
  topArtistsByPlays: TopArtistSummary[];
  recentlyPlayedIds24h: string[];
  repeatedlySkippedIds: string[];
  qualifiedPlays: number;
  hasHistory: boolean;
}

export interface MadeForYouSuggestion {
  track: Track;
  reason: string;
}

export interface YouTubeQuotaStatusSummary {
  dateKey: string;
  unitsUsed: number;
  softLimit: number;
  dailyLimit: number;
  remainingSearchUnits: number;
  searchCalls: number;
  videosCalls: number;
  playlistCalls: number;
  quotaLimited: boolean;
  exhaustedByApi: boolean;
  message: string | null;
}

export interface HomeFeedResponse {
  madeForYou: MadeForYouSuggestion[];
  trendingIndia: Track[];
  trendingIndustry: IndustryFilter;
  trendingCachedAt?: string;
  topArtists: TopArtistSummary[];
  tasteProfile: TasteProfile;
  hasHistory: boolean;
  youtubeConfigured: boolean;
  quotaLimited?: boolean;
  notice?: string | null;
}


