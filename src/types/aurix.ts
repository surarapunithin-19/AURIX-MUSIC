export type UserRole = 'listener' | 'artist' | 'admin';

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
  bio: string;
  favouriteGenres: string[];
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
  languages?: string[];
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

export interface Track {
  id: string;
  externalId?: string;
  source?: 'aurix' | 'youtube';
  youtubeVideoId?: string;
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
  language?: string;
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
  skipped: boolean;
  playedAt: string;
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
  addedByUserId: string;
  addedByName: string;
  voterIds: string[];
  addedAt: string;
}

export interface JamMessage {
  id: string;
  roomId: string;
  userId: string;
  userName: string;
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
  queue: JamQueueItem[];
  messages: JamMessage[];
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
