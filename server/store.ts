import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type {
  AdminAuditLog,
  Album,
  Artist,
  FriendRequest,
  JamRoom,
  ListeningHistoryEntry,
  ModerationReport,
  NotificationItem,
  Playlist,
  Track,
  TrackLyrics,
  UserPreferences,
  UserProfile,
} from '../src/types/aurix.ts';
import { parseLrcLyrics } from '../src/utils/audioSync.ts';
import {
  isSupabaseConfigured,
  loadAppStateFromSupabase,
  saveAppStateToSupabase,
} from './supabaseSync.ts';

export interface StoredUser extends UserProfile {
  passwordHash: string;
}

export interface DatabaseSchema {
  users: StoredUser[];
  artists: Artist[];
  albums: Album[];
  tracks: Track[];
  lyrics: Record<string, TrackLyrics>;
  playlists: Playlist[];
  favourites: Record<string, string[]>; // userId -> trackIds[]
  likedPlaylists: Record<string, string[]>; // userId -> playlistIds[]
  follows: Record<string, string[]>; // userId -> artistIds[]
  listeningHistory: ListeningHistoryEntry[];
  friendRequests: FriendRequest[];
  friendships: Array<{ userA: string; userB: string; createdAt: string }>;
  jamRooms: JamRoom[];
  notifications: NotificationItem[];
  reports: ModerationReport[];
  adminAuditLogs: AdminAuditLog[];
  adminPasscodeHash: string | null;
}

let activeDataDir = process.env.AURIX_DATA_DIR
  ? path.resolve(process.env.AURIX_DATA_DIR)
  : path.resolve('.aurix-data');
const getDbPath = () => path.join(activeDataDir, 'aurix-db.json');

export function hashSecret(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifySecret(password: string, stored: string): boolean {
  const [salt, expectedHex] = stored.split(':');
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function defaultPreferences(): UserPreferences {
  return {
    showListeningActivity: 'friends',
    allowFriendRequests: 'everyone',
    allowJamInvites: 'friends',
    publicPlaylistsDefault: true,
    appearOnline: true,
    notifyFriendRequests: true,
    notifyJamInvites: true,
    notifyArtistReleases: true,
  };
}

const ART_NOCTURNE = '/src/assets/images/album_nocturne_glass_1796450253769.jpg';
const ART_HORIZON = '/src/assets/images/album_silver_horizon_1796450254826.jpg';
const ART_STATIC = '/src/assets/images/album_velvet_static_1796450255841.jpg';
const ART_SILENCE = '/src/assets/images/album_kinetic_silence_1796450256335.jpg';
const PORTRAIT_KAITO = '/src/assets/images/artist_portrait_kaito_1796450257151.jpg';
const PORTRAIT_ELENA = '/src/assets/images/artist_portrait_elena_1796450256884.jpg';
const PORTRAIT_AARAV = '/src/assets/images/artist_portrait_aarav_1796454131710.jpg';
const PORTRAIT_MEERA = '/src/assets/images/artist_portrait_meera_1796454132504.jpg';
const PORTRAIT_KABIR = '/src/assets/images/artist_portrait_kabir_1796454133137.jpg';
const ART_MONSOON = '/src/assets/images/album_monsoon_raga_1796454147203.jpg';
const PORTRAIT_ANANYA = '/src/assets/images/artist_portrait_ananya_1796455063071.jpg';
const PORTRAIT_VIKRAM = '/src/assets/images/artist_portrait_vikram_1796455097157.jpg';
const PORTRAIT_DEVIKA = '/src/assets/images/artist_portrait_devika_1796455065927.jpg';
const PORTRAIT_ARJUN = '/src/assets/images/artist_portrait_arjun_1796455098291.jpg';
const PORTRAIT_SIDDHARTH = '/src/assets/images/artist_portrait_siddharth_1796455839273.jpg';
const PORTRAIT_KAVYA = '/src/assets/images/artist_portrait_kavya_1796455837524.jpg';
const PORTRAIT_SUBHAM = '/src/assets/images/artist_portrait_subham_1796455837885.jpg';
const PORTRAIT_PRITAM = '/src/assets/images/artist_portrait_pritam_1796455839340.jpg';
const PORTRAIT_ZOYA = '/src/assets/images/artist_portrait_zoya_1796455854139.jpg';

function buildIndianCatalogSeed(now: string) {
  const makeLyrics = (trackId: string, lrcContent: string): TrackLyrics => ({
    trackId,
    provider: 'AURIX Verified Originals (CC-BY 4.0)',
    isSynced: true,
    lrcContent,
    lines: parseLrcLyrics(lrcContent),
  });

  const artists: Artist[] = [
    {
      id: 'yt-art-anirudh-ravichander',
      name: 'Anirudh Ravichander',
      slug: 'anirudh-ravichander',
      avatarUrl: PORTRAIT_ARJUN,
      bio: 'Chennai-born Indian film composer, playback singer, and live performer celebrated across Tamil, Hindi, and Telugu cinema for high-energy anthems and atmospheric melodies.',
      verified: true,
      region: 'India',
      languages: ['Tamil', 'Hindi', 'Telugu'],
      genres: ['Tamil Film', 'Indian Pop', 'Bollywood'],
      followerCount: 9420000,
      monthlyListeners: 24800000,
    },
    {
      id: 'yt-art-ar-rahman',
      name: 'A.R. Rahman',
      slug: 'ar-rahman',
      avatarUrl: PORTRAIT_VIKRAM,
      bio: 'Academy and Grammy Award-winning Indian composer uniting Carnatic & Hindustani traditions, electronic sound design, and grand orchestral cinema scores.',
      verified: true,
      region: 'India',
      languages: ['Tamil', 'Hindi', 'Telugu', 'Malayalam'],
      genres: ['Indian Film', 'Classical Fusion', 'Sufi'],
      followerCount: 14200000,
      monthlyListeners: 31500000,
    },
    {
      id: 'yt-art-arijit-singh',
      name: 'Arijit Singh',
      slug: 'arijit-singh',
      avatarUrl: PORTRAIT_AARAV,
      bio: 'Acclaimed Indian playback vocalist and composer known for deeply expressive Hindi and Bengali film ballads, Sufi renditions, and timeless melodies.',
      verified: true,
      region: 'India',
      languages: ['Hindi', 'Bengali'],
      genres: ['Bollywood', 'Romantic', 'Indian Indie'],
      followerCount: 28600000,
      monthlyListeners: 42400000,
    },
    {
      id: 'yt-art-shreya-ghoshal',
      name: 'Shreya Ghoshal',
      slug: 'shreya-ghoshal',
      avatarUrl: PORTRAIT_ANANYA,
      bio: 'Five-time National Film Award-winning Indian vocalist performing across Hindi, Bengali, Tamil, Telugu, Malayalam, Kannada, and Marathi music.',
      verified: true,
      region: 'India',
      languages: ['Hindi', 'Bengali', 'Tamil', 'Telugu', 'Malayalam', 'Kannada'],
      genres: ['Bollywood', 'Indian Classical', 'Melody'],
      followerCount: 16800000,
      monthlyListeners: 29200000,
    },
    {
      id: 'yt-art-sid-sriram',
      name: 'Sid Sriram',
      slug: 'sid-sriram',
      avatarUrl: PORTRAIT_SIDDHARTH,
      bio: 'Indian-American Carnatic vocalist, songwriter, and playback singer fusing classical ragas with soulful contemporary R&B across Telugu, Tamil, and Malayalam.',
      verified: true,
      region: 'India',
      languages: ['Telugu', 'Tamil', 'Malayalam'],
      genres: ['Telugu Film', 'Tamil Film', 'Carnatic Soul'],
      followerCount: 6850000,
      monthlyListeners: 16900000,
    },
    {
      id: 'yt-art-devi-sri-prasad',
      name: 'Devi Sri Prasad',
      slug: 'devi-sri-prasad',
      avatarUrl: PORTRAIT_KABIR,
      bio: 'National Award-winning Telugu and Tamil film composer (DSP) renowned for chart-topping rhythms, mass anthems, and emotional film soundtracks.',
      verified: true,
      region: 'India',
      languages: ['Telugu', 'Tamil', 'Hindi'],
      genres: ['Telugu Film', 'Tollywood', 'Dance'],
      followerCount: 5940000,
      monthlyListeners: 15600000,
    },
    {
      id: 'yt-art-ilaiyaraaja',
      name: 'Ilaiyaraaja',
      slug: 'ilaiyaraaja',
      avatarUrl: ART_MONSOON,
      bio: 'Legendary Indian maestro who revolutionized South Indian film orchestration by blending Carnatic and folk idioms with Western symphonic harmony.',
      verified: true,
      region: 'India',
      languages: ['Tamil', 'Telugu', 'Malayalam', 'Kannada'],
      genres: ['Tamil Classical', 'Symphonic Film', 'Melody'],
      followerCount: 7400000,
      monthlyListeners: 14800000,
    },
    {
      id: 'yt-art-pritam',
      name: 'Pritam',
      slug: 'pritam',
      avatarUrl: PORTRAIT_PRITAM,
      bio: 'Prolific Mumbai film composer behind iconic contemporary Bollywood albums spanning romantic pop, rock, folk fusion, and Sufi anthems.',
      verified: true,
      region: 'India',
      languages: ['Hindi'],
      genres: ['Bollywood', 'Indian Pop', 'Rock'],
      followerCount: 15100000,
      monthlyListeners: 36400000,
    },
    {
      id: 'yt-art-sonu-nigam',
      name: 'Sonu Nigam',
      slug: 'sonu-nigam',
      avatarUrl: PORTRAIT_SUBHAM,
      bio: 'Virtuosic Indian playback singer and live performer celebrated for versatile classics across Hindi, Kannada, Marathi, and Bengali cinema.',
      verified: true,
      region: 'India',
      languages: ['Hindi', 'Kannada', 'Marathi'],
      genres: ['Bollywood', 'Melody', 'Classical'],
      followerCount: 9800000,
      monthlyListeners: 21500000,
    },
    {
      id: 'yt-art-diljit-dosanjh',
      name: 'Diljit Dosanjh',
      slug: 'diljit-dosanjh',
      avatarUrl: PORTRAIT_ARJUN,
      bio: 'Global Punjabi superstar blending bhangra, contemporary pop, hip-hop grooves, and Hindi film hits across sold-out arenas worldwide.',
      verified: true,
      region: 'India',
      languages: ['Punjabi', 'Hindi'],
      genres: ['Punjabi Pop', 'Bhangra', 'Hip-Hop'],
      followerCount: 13400000,
      monthlyListeners: 26800000,
    },
    {
      id: 'yt-art-yuvan-shankar-raja',
      name: 'Yuvan Shankar Raja',
      slug: 'yuvan-shankar-raja',
      avatarUrl: PORTRAIT_VIKRAM,
      bio: 'Pioneering Chennai composer celebrated for moody electronic textures, hip-hop influences, and unforgettable Tamil and Telugu film soundtracks.',
      verified: true,
      region: 'India',
      languages: ['Tamil', 'Telugu'],
      genres: ['Tamil Film', 'Electronic', 'Melody'],
      followerCount: 6250000,
      monthlyListeners: 14200000,
    },
    {
      id: 'yt-art-thaman-s',
      name: 'S. Thaman',
      slug: 'thaman-s',
      avatarUrl: PORTRAIT_KABIR,
      bio: 'Acclaimed Telugu and Tamil music director crafting grand percussive film scores, contemporary pop melodies, and blockbuster background themes.',
      verified: true,
      region: 'India',
      languages: ['Telugu', 'Tamil'],
      genres: ['Telugu Film', 'Cinematic', 'Tollywood'],
      followerCount: 5120000,
      monthlyListeners: 13900000,
    },
    {
      id: 'yt-art-sunidhi-chauhan',
      name: 'Sunidhi Chauhan',
      slug: 'sunidhi-chauhan',
      avatarUrl: PORTRAIT_DEVIKA,
      bio: 'Powerhouse Indian playback vocalist known for commanding stage presence and iconic Hindi, Punjabi, and Marathi film tracks.',
      verified: true,
      region: 'India',
      languages: ['Hindi', 'Punjabi', 'Marathi'],
      genres: ['Bollywood', 'Indian Pop', 'Dance'],
      followerCount: 8400000,
      monthlyListeners: 18600000,
    },
    {
      id: 'yt-art-armaan-malik',
      name: 'Armaan Malik',
      slug: 'armaan-malik',
      avatarUrl: PORTRAIT_AARAV,
      bio: 'Contemporary Indian pop and playback vocalist recording smooth romantic ballads and international collaborations in Hindi, Telugu, and English.',
      verified: true,
      region: 'India',
      languages: ['Hindi', 'Telugu', 'English'],
      genres: ['Indian Pop', 'Romantic', 'Bollywood'],
      followerCount: 7900000,
      monthlyListeners: 17400000,
    },
    {
      id: 'art-aarav',
      name: 'Aarav Menon',
      slug: 'aarav-menon',
      avatarUrl: PORTRAIT_AARAV,
      bio: 'Mumbai-based Hindi indie singer-songwriter blending acoustic minimalism, poetic phrasing, and warm evening harmonies.',
      verified: true,
      region: 'India',
      languages: ['Hindi'],
      genres: ['Hindi Indie', 'Acoustic', 'Romantic'],
      followerCount: 312400,
      monthlyListeners: 1420000,
    },
    {
      id: 'art-ananya',
      name: 'Ananya Sharma',
      slug: 'ananya-sharma',
      avatarUrl: PORTRAIT_ANANYA,
      bio: 'Jaipur Hindi and Rajasthani acoustic folk and Sufi vocalist pairing fingerpicked guitar with desert poetry.',
      verified: true,
      region: 'India',
      languages: ['Hindi', 'Rajasthani'],
      genres: ['Hindi Folk', 'Sufi Acoustic', 'Indie'],
      followerCount: 289600,
      monthlyListeners: 1295000,
    },
    {
      id: 'art-vikram',
      name: 'Vikramaditya Rao',
      slug: 'vikramaditya-rao',
      avatarUrl: PORTRAIT_VIKRAM,
      bio: 'Hyderabad Telugu film composer and orchestral pianist blending grand cinematic melodies with classical strings.',
      verified: true,
      region: 'India',
      languages: ['Telugu'],
      genres: ['Telugu Cinematic', 'Piano', 'Melody'],
      followerCount: 342800,
      monthlyListeners: 1640000,
    },
    {
      id: 'art-meera',
      name: 'Meera Krishnan',
      slug: 'meera-krishnan',
      avatarUrl: PORTRAIT_MEERA,
      bio: 'Chennai Tamil contemporary classical composer weaving Carnatic ragas, bansuri resonance, and meditative ambient vocals.',
      verified: true,
      region: 'India',
      languages: ['Tamil'],
      genres: ['Tamil Classical', 'Ambient', 'Calm Evening'],
      followerCount: 248900,
      monthlyListeners: 985000,
    },
    {
      id: 'art-devika',
      name: 'Devika Nair',
      slug: 'devika-nair',
      avatarUrl: PORTRAIT_DEVIKA,
      bio: 'Kochi Malayalam indie and dream-pop singer crafting serene coastal vocal harmonies over analog reverb.',
      verified: true,
      region: 'India',
      languages: ['Malayalam'],
      genres: ['Malayalam Indie', 'Dream Pop', 'Ambient'],
      followerCount: 218400,
      monthlyListeners: 932000,
    },
    {
      id: 'art-arjun',
      name: 'Arjun Malhotra',
      slug: 'arjun-malhotra',
      avatarUrl: PORTRAIT_ARJUN,
      bio: 'Chandigarh Punjabi producer fusing midnight basslines, warm synthesizers, and crisp urban chill percussion.',
      verified: true,
      region: 'India',
      languages: ['Punjabi'],
      genres: ['Punjabi Chill', 'Indian Electronic', 'Lo-Fi'],
      followerCount: 368200,
      monthlyListeners: 1790000,
    },
    {
      id: 'art-kabir',
      name: 'Kabir Deshmukh',
      slug: 'kabir-deshmukh',
      avatarUrl: PORTRAIT_KABIR,
      bio: 'Pune and Mumbai Marathi electronic score producer pairing analog warmth, tabla grooves, and monsoon lo-fi soundscapes.',
      verified: true,
      region: 'India',
      languages: ['Marathi'],
      genres: ['Marathi Indie', 'Lo-Fi', 'Deep Focus'],
      followerCount: 276500,
      monthlyListeners: 1180000,
    },
    {
      id: 'art-rohan',
      name: 'Rohan Chatterjee',
      slug: 'rohan-chatterjee',
      avatarUrl: ART_MONSOON,
      bio: 'Kolkata Bengali sitar virtuoso and modern Rabindra-inspired arranger recording spatial monsoon raga sessions.',
      verified: true,
      region: 'India',
      languages: ['Bengali'],
      genres: ['Bengali Classical', 'Raga', 'Focus'],
      followerCount: 194300,
      monthlyListeners: 810400,
    },
    {
      id: 'art-siddharth',
      name: 'Siddharth Kulkarni',
      slug: 'siddharth-kulkarni',
      avatarUrl: PORTRAIT_SIDDHARTH,
      bio: 'Bengaluru Kannada indie acoustic singer-songwriter crafting warm guitar ballads inspired by garden-city evenings.',
      verified: true,
      region: 'India',
      languages: ['Kannada'],
      genres: ['Kannada Indie', 'Acoustic', 'Soulful'],
      followerCount: 204500,
      monthlyListeners: 890000,
    },
    {
      id: 'art-kavya',
      name: 'Kavya Patel',
      slug: 'kavya-patel',
      avatarUrl: PORTRAIT_KAVYA,
      bio: 'Ahmedabad Gujarati folk-contemporary vocalist blending gentle ektara resonance with lyrical evening melodies.',
      verified: true,
      region: 'India',
      languages: ['Gujarati'],
      genres: ['Gujarati Folk', 'Acoustic', 'Indie'],
      followerCount: 186200,
      monthlyListeners: 764000,
    },
    {
      id: 'art-subham',
      name: 'Subham Mohanty',
      slug: 'subham-mohanty',
      avatarUrl: PORTRAIT_SUBHAM,
      bio: 'Bhubaneswar Odia flutist and contemporary classical composer bringing coastal bamboo bansuri melodies to modern acoustics.',
      verified: true,
      region: 'India',
      languages: ['Odia'],
      genres: ['Odia Classical', 'Bansuri', 'Ambient'],
      followerCount: 152800,
      monthlyListeners: 625000,
    },
    {
      id: 'art-pritam',
      name: 'Pritam Baruah',
      slug: 'pritam-baruah',
      avatarUrl: PORTRAIT_PRITAM,
      bio: 'Guwahati Assamese folk-ambient musician weaving dotara plucks and Brahmaputra valley soundscapes into calm songs.',
      verified: true,
      region: 'India',
      languages: ['Assamese'],
      genres: ['Assamese Folk', 'Ambient', 'Indie'],
      followerCount: 144600,
      monthlyListeners: 598000,
    },
    {
      id: 'art-zoya',
      name: 'Zoya Dar',
      slug: 'zoya-dar',
      avatarUrl: PORTRAIT_ZOYA,
      bio: 'Srinagar Kashmiri santoor virtuoso and Urdu ghazal vocalist recording luminous alpine chamber sessions.',
      verified: true,
      region: 'India',
      languages: ['Kashmiri', 'Urdu'],
      genres: ['Kashmiri Santoor', 'Urdu Ghazal', 'Classical'],
      followerCount: 229400,
      monthlyListeners: 975000,
    },
  ];

  const albums: Album[] = [
    {
      id: 'alb-monsoon',
      artistId: 'art-rohan',
      artistName: 'Rohan Chatterjee',
      title: 'Monsoon Raga',
      coverUrl: ART_MONSOON,
      releaseYear: 2026,
      releaseType: 'album',
      genre: 'Indian Classical',
    },
    {
      id: 'alb-mumbai',
      artistId: 'art-kabir',
      artistName: 'Kabir Deshmukh',
      title: 'Midnight Mumbai',
      coverUrl: PORTRAIT_KABIR,
      releaseYear: 2026,
      releaseType: 'ep',
      genre: 'Indian Electronic',
    },
    {
      id: 'alb-deccan',
      artistId: 'art-meera',
      artistName: 'Meera Krishnan',
      title: 'Deccan Echoes',
      coverUrl: PORTRAIT_MEERA,
      releaseYear: 2026,
      releaseType: 'album',
      genre: 'Indian Classical',
    },
    {
      id: 'alb-shyam',
      artistId: 'art-aarav',
      artistName: 'Aarav Menon',
      title: 'Shyam Velvet',
      coverUrl: PORTRAIT_AARAV,
      releaseYear: 2026,
      releaseType: 'single',
      genre: 'Indian Indie',
    },
    {
      id: 'alb-jaipur',
      artistId: 'art-ananya',
      artistName: 'Ananya Sharma',
      title: 'Jaipur Dusk',
      coverUrl: PORTRAIT_ANANYA,
      releaseYear: 2026,
      releaseType: 'album',
      genre: 'Indian Folk',
    },
    {
      id: 'alb-charminar',
      artistId: 'art-vikram',
      artistName: 'Vikramaditya Rao',
      title: 'Charminar Rain',
      coverUrl: PORTRAIT_VIKRAM,
      releaseYear: 2026,
      releaseType: 'album',
      genre: 'Indian Cinematic',
    },
    {
      id: 'alb-backwater',
      artistId: 'art-devika',
      artistName: 'Devika Nair',
      title: 'Backwater Stillness',
      coverUrl: PORTRAIT_DEVIKA,
      releaseYear: 2026,
      releaseType: 'ep',
      genre: 'Malayalam Indie',
    },
    {
      id: 'alb-chandigarh',
      artistId: 'art-arjun',
      artistName: 'Arjun Malhotra',
      title: 'Chandigarh Midnight',
      coverUrl: PORTRAIT_ARJUN,
      releaseYear: 2026,
      releaseType: 'ep',
      genre: 'Punjabi Chill',
    },
    {
      id: 'alb-bengaluru',
      artistId: 'art-siddharth',
      artistName: 'Siddharth Kulkarni',
      title: 'Bengaluru Neralu',
      coverUrl: PORTRAIT_SIDDHARTH,
      releaseYear: 2026,
      releaseType: 'album',
      genre: 'Kannada Indie',
    },
    {
      id: 'alb-sabarmati',
      artistId: 'art-kavya',
      artistName: 'Kavya Patel',
      title: 'Sabarmati Saanj',
      coverUrl: PORTRAIT_KAVYA,
      releaseYear: 2026,
      releaseType: 'ep',
      genre: 'Gujarati Folk',
    },
    {
      id: 'alb-konark',
      artistId: 'art-subham',
      artistName: 'Subham Mohanty',
      title: 'Konark Lahari',
      coverUrl: PORTRAIT_SUBHAM,
      releaseYear: 2026,
      releaseType: 'album',
      genre: 'Odia Classical',
    },
    {
      id: 'alb-brahmaputra',
      artistId: 'art-pritam',
      artistName: 'Pritam Baruah',
      title: 'Brahmaputra Kuoli',
      coverUrl: PORTRAIT_PRITAM,
      releaseYear: 2026,
      releaseType: 'ep',
      genre: 'Assamese Folk',
    },
    {
      id: 'alb-dallake',
      artistId: 'art-zoya',
      artistName: 'Zoya Dar',
      title: 'Dal Lake Khamoshi',
      coverUrl: PORTRAIT_ZOYA,
      releaseYear: 2026,
      releaseType: 'album',
      genre: 'Kashmiri Santoor',
    },
  ];

  const tracks: Track[] = [
    {
      id: 'trk-in-1',
      albumId: 'alb-monsoon',
      albumTitle: 'Monsoon Raga',
      artistId: 'art-rohan',
      artistName: 'Rohan Chatterjee',
      title: 'Monsoon Raga (Yaman)',
      durationSeconds: 60,
      audioUrl: '/audio/monsoon-raga.mp3',
      coverUrl: ART_MONSOON,
      genre: 'Bengali Classical',
      moods: ['indian', 'bengali', 'calm evening', 'focus'],
      region: 'India',
      language: 'Bengali',
      playCount: 94200,
      isTrending: true,
      approvalStatus: 'approved',
      rights: {
        licenseType: 'AURIX Original — CC-BY 4.0',
        rightsHolder: 'Rohan Chatterjee / AURIX India',
        territories: ['WORLDWIDE'],
        verified: true,
      },
      createdAt: now,
    },
    {
      id: 'trk-in-2',
      albumId: 'alb-mumbai',
      albumTitle: 'Midnight Mumbai',
      artistId: 'art-kabir',
      artistName: 'Kabir Deshmukh',
      title: 'Midnight Mumbai',
      durationSeconds: 60,
      audioUrl: '/audio/midnight-mumbai.mp3',
      coverUrl: PORTRAIT_KABIR,
      genre: 'Marathi Indie',
      moods: ['indian', 'marathi', 'travel', 'lofi'],
      region: 'India',
      language: 'Marathi',
      playCount: 112400,
      isTrending: true,
      approvalStatus: 'approved',
      rights: {
        licenseType: 'AURIX Original — CC-BY 4.0',
        rightsHolder: 'Kabir Deshmukh / AURIX India',
        territories: ['WORLDWIDE'],
        verified: true,
      },
      createdAt: now,
    },
    {
      id: 'trk-in-3',
      albumId: 'alb-deccan',
      albumTitle: 'Deccan Echoes',
      artistId: 'art-meera',
      artistName: 'Meera Krishnan',
      title: 'Deccan Echoes',
      durationSeconds: 60,
      audioUrl: '/audio/deccan-echoes.mp3',
      coverUrl: PORTRAIT_MEERA,
      genre: 'Tamil Classical',
      moods: ['indian', 'tamil', 'relaxing', 'calm evening'],
      region: 'India',
      language: 'Tamil',
      playCount: 86500,
      isTrending: true,
      approvalStatus: 'approved',
      rights: {
        licenseType: 'AURIX Original — CC-BY 4.0',
        rightsHolder: 'Meera Krishnan / AURIX India',
        territories: ['WORLDWIDE'],
        verified: true,
      },
      createdAt: now,
    },
    {
      id: 'trk-in-4',
      albumId: 'alb-shyam',
      albumTitle: 'Shyam Velvet',
      artistId: 'art-aarav',
      artistName: 'Aarav Menon',
      title: 'Shyam Velvet',
      durationSeconds: 60,
      audioUrl: '/audio/shyam-velvet.mp3',
      coverUrl: PORTRAIT_AARAV,
      genre: 'Hindi Indie',
      moods: ['indian', 'hindi', 'emotional', 'acoustic'],
      region: 'India',
      language: 'Hindi',
      playCount: 128900,
      isTrending: true,
      approvalStatus: 'approved',
      rights: {
        licenseType: 'AURIX Original — CC-BY 4.0',
        rightsHolder: 'Aarav Menon / AURIX India',
        territories: ['WORLDWIDE'],
        verified: true,
      },
      createdAt: now,
    },
    {
      id: 'trk-in-5',
      albumId: 'alb-jaipur',
      albumTitle: 'Jaipur Dusk',
      artistId: 'art-ananya',
      artistName: 'Ananya Sharma',
      title: 'Jaipur Dusk (Shaam-e-Jaipur)',
      durationSeconds: 68,
      audioUrl: '/audio/jaipur-dusk.mp3',
      coverUrl: PORTRAIT_ANANYA,
      genre: 'Hindi Folk',
      moods: ['indian', 'hindi', 'acoustic', 'sufi'],
      region: 'India',
      language: 'Hindi',
      playCount: 141200,
      isTrending: true,
      approvalStatus: 'approved',
      rights: {
        licenseType: 'AURIX Original — CC-BY 4.0',
        rightsHolder: 'Ananya Sharma / AURIX India',
        territories: ['WORLDWIDE'],
        verified: true,
      },
      createdAt: now,
    },
    {
      id: 'trk-in-6',
      albumId: 'alb-charminar',
      albumTitle: 'Charminar Rain',
      artistId: 'art-vikram',
      artistName: 'Vikramaditya Rao',
      title: 'Charminar Rain',
      durationSeconds: 74,
      audioUrl: '/audio/charminar-rain.mp3',
      coverUrl: PORTRAIT_VIKRAM,
      genre: 'Telugu Cinematic',
      moods: ['indian', 'telugu', 'cinematic', 'piano'],
      region: 'India',
      language: 'Telugu',
      playCount: 164800,
      isTrending: true,
      approvalStatus: 'approved',
      rights: {
        licenseType: 'AURIX Original — CC-BY 4.0',
        rightsHolder: 'Vikramaditya Rao / AURIX India',
        territories: ['WORLDWIDE'],
        verified: true,
      },
      createdAt: now,
    },
    {
      id: 'trk-in-7',
      albumId: 'alb-backwater',
      albumTitle: 'Backwater Stillness',
      artistId: 'art-devika',
      artistName: 'Devika Nair',
      title: 'Backwater Stillness',
      durationSeconds: 70,
      audioUrl: '/audio/backwater-stillness.mp3',
      coverUrl: PORTRAIT_DEVIKA,
      genre: 'Malayalam Indie',
      moods: ['indian', 'malayalam', 'ambient', 'relaxing'],
      region: 'India',
      language: 'Malayalam',
      playCount: 118900,
      isTrending: true,
      approvalStatus: 'approved',
      rights: {
        licenseType: 'AURIX Original — CC-BY 4.0',
        rightsHolder: 'Devika Nair / AURIX India',
        territories: ['WORLDWIDE'],
        verified: true,
      },
      createdAt: now,
    },
    {
      id: 'trk-in-8',
      albumId: 'alb-chandigarh',
      albumTitle: 'Chandigarh Midnight',
      artistId: 'art-arjun',
      artistName: 'Arjun Malhotra',
      title: 'Chandigarh Midnight',
      durationSeconds: 66,
      audioUrl: '/audio/chandigarh-midnight.mp3',
      coverUrl: PORTRAIT_ARJUN,
      genre: 'Punjabi Chill',
      moods: ['indian', 'punjabi', 'lofi', 'night drive'],
      region: 'India',
      language: 'Punjabi',
      playCount: 178500,
      isTrending: true,
      approvalStatus: 'approved',
      rights: {
        licenseType: 'AURIX Original — CC-BY 4.0',
        rightsHolder: 'Arjun Malhotra / AURIX India',
        territories: ['WORLDWIDE'],
        verified: true,
      },
      createdAt: now,
    },
    {
      id: 'trk-in-9',
      albumId: 'alb-shyam',
      albumTitle: 'Shyam Velvet',
      artistId: 'art-aarav',
      artistName: 'Aarav Menon',
      title: 'Khamosh Barish',
      durationSeconds: 68,
      audioUrl: '/audio/khamosh-barish.mp3',
      coverUrl: PORTRAIT_AARAV,
      genre: 'Hindi Indie',
      moods: ['indian', 'hindi', 'romantic', 'rain'],
      region: 'India',
      language: 'Hindi',
      playCount: 152300,
      isTrending: true,
      approvalStatus: 'approved',
      rights: {
        licenseType: 'AURIX Original — CC-BY 4.0',
        rightsHolder: 'Aarav Menon / AURIX India',
        territories: ['WORLDWIDE'],
        verified: true,
      },
      createdAt: now,
    },
    {
      id: 'trk-in-10',
      albumId: 'alb-jaipur',
      albumTitle: 'Jaipur Dusk',
      artistId: 'art-ananya',
      artistName: 'Ananya Sharma',
      title: 'Sufi Hawayein',
      durationSeconds: 70,
      audioUrl: '/audio/sufi-hawayein.mp3',
      coverUrl: PORTRAIT_ANANYA,
      genre: 'Hindi Folk',
      moods: ['indian', 'hindi', 'sufi', 'calm evening'],
      region: 'India',
      language: 'Hindi',
      playCount: 136400,
      isTrending: true,
      approvalStatus: 'approved',
      rights: {
        licenseType: 'AURIX Original — CC-BY 4.0',
        rightsHolder: 'Ananya Sharma / AURIX India',
        territories: ['WORLDWIDE'],
        verified: true,
      },
      createdAt: now,
    },
    {
      id: 'trk-in-11',
      albumId: 'alb-charminar',
      albumTitle: 'Charminar Rain',
      artistId: 'art-vikram',
      artistName: 'Vikramaditya Rao',
      title: 'Vennela Raagam',
      durationSeconds: 74,
      audioUrl: '/audio/vennela-raagam.mp3',
      coverUrl: PORTRAIT_VIKRAM,
      genre: 'Telugu Cinematic',
      moods: ['indian', 'telugu', 'melody', 'romantic'],
      region: 'India',
      language: 'Telugu',
      playCount: 184200,
      isTrending: true,
      approvalStatus: 'approved',
      rights: {
        licenseType: 'AURIX Original — CC-BY 4.0',
        rightsHolder: 'Vikramaditya Rao / AURIX India',
        territories: ['WORLDWIDE'],
        verified: true,
      },
      createdAt: now,
    },
    {
      id: 'trk-in-12',
      albumId: 'alb-deccan',
      albumTitle: 'Deccan Echoes',
      artistId: 'art-meera',
      artistName: 'Meera Krishnan',
      title: 'Mazhai Kaatru',
      durationSeconds: 72,
      audioUrl: '/audio/mazhai-kaatru.mp3',
      coverUrl: PORTRAIT_MEERA,
      genre: 'Tamil Classical',
      moods: ['indian', 'tamil', 'rain', 'melody'],
      region: 'India',
      language: 'Tamil',
      playCount: 147900,
      isTrending: true,
      approvalStatus: 'approved',
      rights: {
        licenseType: 'AURIX Original — CC-BY 4.0',
        rightsHolder: 'Meera Krishnan / AURIX India',
        territories: ['WORLDWIDE'],
        verified: true,
      },
      createdAt: now,
    },
    {
      id: 'trk-in-13',
      albumId: 'alb-backwater',
      albumTitle: 'Backwater Stillness',
      artistId: 'art-devika',
      artistName: 'Devika Nair',
      title: 'Nilavu Ozhukunnu',
      durationSeconds: 68,
      audioUrl: '/audio/nilavu-ozhukunnu.mp3',
      coverUrl: PORTRAIT_DEVIKA,
      genre: 'Malayalam Indie',
      moods: ['indian', 'malayalam', 'dream pop', 'calm evening'],
      region: 'India',
      language: 'Malayalam',
      playCount: 129600,
      isTrending: true,
      approvalStatus: 'approved',
      rights: {
        licenseType: 'AURIX Original — CC-BY 4.0',
        rightsHolder: 'Devika Nair / AURIX India',
        territories: ['WORLDWIDE'],
        verified: true,
      },
      createdAt: now,
    },
    {
      id: 'trk-in-14',
      albumId: 'alb-chandigarh',
      albumTitle: 'Chandigarh Midnight',
      artistId: 'art-arjun',
      artistName: 'Arjun Malhotra',
      title: 'Raat Di Roshni',
      durationSeconds: 66,
      audioUrl: '/audio/raat-di-roshni.mp3',
      coverUrl: PORTRAIT_ARJUN,
      genre: 'Punjabi Chill',
      moods: ['indian', 'punjabi', 'night drive', 'electronic'],
      region: 'India',
      language: 'Punjabi',
      playCount: 192400,
      isTrending: true,
      approvalStatus: 'approved',
      rights: {
        licenseType: 'AURIX Original — CC-BY 4.0',
        rightsHolder: 'Arjun Malhotra / AURIX India',
        territories: ['WORLDWIDE'],
        verified: true,
      },
      createdAt: now,
    },
    {
      id: 'trk-in-15',
      albumId: 'alb-mumbai',
      albumTitle: 'Midnight Mumbai',
      artistId: 'art-kabir',
      artistName: 'Kabir Deshmukh',
      title: 'Pausachi Dhun',
      durationSeconds: 64,
      audioUrl: '/audio/pausachi-dhun.mp3',
      coverUrl: PORTRAIT_KABIR,
      genre: 'Marathi Indie',
      moods: ['indian', 'marathi', 'rain', 'lofi'],
      region: 'India',
      language: 'Marathi',
      playCount: 121800,
      isTrending: true,
      approvalStatus: 'approved',
      rights: {
        licenseType: 'AURIX Original — CC-BY 4.0',
        rightsHolder: 'Kabir Deshmukh / AURIX India',
        territories: ['WORLDWIDE'],
        verified: true,
      },
      createdAt: now,
    },
    {
      id: 'trk-in-16',
      albumId: 'alb-monsoon',
      albumTitle: 'Monsoon Raga',
      artistId: 'art-rohan',
      artistName: 'Rohan Chatterjee',
      title: 'Brishtir Gaan',
      durationSeconds: 72,
      audioUrl: '/audio/brishtir-gaan.mp3',
      coverUrl: ART_MONSOON,
      genre: 'Bengali Classical',
      moods: ['indian', 'bengali', 'rain', 'acoustic'],
      region: 'India',
      language: 'Bengali',
      playCount: 114300,
      isTrending: true,
      approvalStatus: 'approved',
      rights: {
        licenseType: 'AURIX Original — CC-BY 4.0',
        rightsHolder: 'Rohan Chatterjee / AURIX India',
        territories: ['WORLDWIDE'],
        verified: true,
      },
      createdAt: now,
    },
    {
      id: 'trk-in-17',
      albumId: 'alb-bengaluru',
      albumTitle: 'Bengaluru Neralu',
      artistId: 'art-siddharth',
      artistName: 'Siddharth Kulkarni',
      title: 'Bengaluru Neralu',
      durationSeconds: 70,
      audioUrl: '/audio/bengaluru-neralu.mp3',
      coverUrl: PORTRAIT_SIDDHARTH,
      genre: 'Kannada Indie',
      moods: ['indian', 'kannada', 'acoustic', 'calm evening'],
      region: 'India',
      language: 'Kannada',
      playCount: 138700,
      isTrending: true,
      approvalStatus: 'approved',
      rights: {
        licenseType: 'AURIX Original — CC-BY 4.0',
        rightsHolder: 'Siddharth Kulkarni / AURIX India',
        territories: ['WORLDWIDE'],
        verified: true,
      },
      createdAt: now,
    },
    {
      id: 'trk-in-18',
      albumId: 'alb-sabarmati',
      albumTitle: 'Sabarmati Saanj',
      artistId: 'art-kavya',
      artistName: 'Kavya Patel',
      title: 'Sabarmati Saanj',
      durationSeconds: 68,
      audioUrl: '/audio/sabarmati-saanj.mp3',
      coverUrl: PORTRAIT_KAVYA,
      genre: 'Gujarati Folk',
      moods: ['indian', 'gujarati', 'folk', 'calm evening'],
      region: 'India',
      language: 'Gujarati',
      playCount: 109500,
      isTrending: true,
      approvalStatus: 'approved',
      rights: {
        licenseType: 'AURIX Original — CC-BY 4.0',
        rightsHolder: 'Kavya Patel / AURIX India',
        territories: ['WORLDWIDE'],
        verified: true,
      },
      createdAt: now,
    },
    {
      id: 'trk-in-19',
      albumId: 'alb-konark',
      albumTitle: 'Konark Lahari',
      artistId: 'art-subham',
      artistName: 'Subham Mohanty',
      title: 'Konark Lahari',
      durationSeconds: 72,
      audioUrl: '/audio/konark-lahari.mp3',
      coverUrl: PORTRAIT_SUBHAM,
      genre: 'Odia Classical',
      moods: ['indian', 'odia', 'bansuri', 'relaxing'],
      region: 'India',
      language: 'Odia',
      playCount: 96400,
      isTrending: true,
      approvalStatus: 'approved',
      rights: {
        licenseType: 'AURIX Original — CC-BY 4.0',
        rightsHolder: 'Subham Mohanty / AURIX India',
        territories: ['WORLDWIDE'],
        verified: true,
      },
      createdAt: now,
    },
    {
      id: 'trk-in-20',
      albumId: 'alb-brahmaputra',
      albumTitle: 'Brahmaputra Kuoli',
      artistId: 'art-pritam',
      artistName: 'Pritam Baruah',
      title: 'Brahmaputra Kuoli',
      durationSeconds: 70,
      audioUrl: '/audio/brahmaputra-kuoli.mp3',
      coverUrl: PORTRAIT_PRITAM,
      genre: 'Assamese Folk',
      moods: ['indian', 'assamese', 'folk', 'ambient'],
      region: 'India',
      language: 'Assamese',
      playCount: 91200,
      isTrending: true,
      approvalStatus: 'approved',
      rights: {
        licenseType: 'AURIX Original — CC-BY 4.0',
        rightsHolder: 'Pritam Baruah / AURIX India',
        territories: ['WORLDWIDE'],
        verified: true,
      },
      createdAt: now,
    },
    {
      id: 'trk-in-21',
      albumId: 'alb-dallake',
      albumTitle: 'Dal Lake Khamoshi',
      artistId: 'art-zoya',
      artistName: 'Zoya Dar',
      title: 'Dal Lake Khamoshi',
      durationSeconds: 76,
      audioUrl: '/audio/dal-lake-khamoshi.mp3',
      coverUrl: PORTRAIT_ZOYA,
      genre: 'Kashmiri Santoor',
      moods: ['indian', 'kashmiri', 'urdu', 'ghazal'],
      region: 'India',
      language: 'Kashmiri & Urdu',
      playCount: 158900,
      isTrending: true,
      approvalStatus: 'approved',
      rights: {
        licenseType: 'AURIX Original — CC-BY 4.0',
        rightsHolder: 'Zoya Dar / AURIX India',
        territories: ['WORLDWIDE'],
        verified: true,
      },
      createdAt: now,
    },
  ];

  const lyrics: Record<string, TrackLyrics> = {
    'trk-in-1': makeLyrics(
      'trk-in-1',
      `[00:01.00] Monsoon clouds gather over dark stone
[00:09.50] Tanpura hums beneath the silver rain
[00:19.00] Every note of Yaman opens the dusk
[00:29.00] Sitar strings echo across quiet courtyards
[00:40.00] Evening slows into stillness and light
[00:50.50] Raindrops carry the final chord home`
    ),
    'trk-in-2': makeLyrics(
      'trk-in-2',
      `[00:01.20] Marine Drive glowing in monochrome mist
[00:10.50] Soft Bhupali keys above the sea breeze
[00:20.00] Midnight traffic fades into gentle rhythm
[00:31.00] Warm analog waves across the bay
[00:42.50] City lights shimmer in liquid glass
[00:52.00] Quiet focus until the sunrise arrives`
    ),
    'trk-in-3': makeLyrics(
      'trk-in-3',
      `[00:01.50] Morning mist rises over the Deccan hills
[00:11.00] Flute harmonics drift through ancient stone
[00:22.00] Hamsadhwani unfolds without hurry
[00:33.50] Breath and resonance move in harmony
[00:45.00] Peace remains in every open silence`
    ),
    'trk-in-4': makeLyrics(
      'trk-in-4',
      `[00:01.00] Shaam dhalti hai khamosh sheeshe par
[00:10.00] Soft evening light settles on the room
[00:20.50] Acoustic strings hold the unspoken melody
[00:31.50] Chandni floats over quiet rooftops
[00:43.00] One calm refrain across the night
[00:52.50] Stillness lingers past the final note`
    ),
    'trk-in-5': makeLyrics(
      'trk-in-5',
      `[00:01.00] Sandstone arches cool beneath the amber dusk
[00:12.00] Desert wind hums along acoustic strings
[00:24.00] Jaipur rooftops fade into silver silence
[00:36.00] Bhupali notes linger in courtyard air
[00:48.00] Twilight turns to glass and quiet song`
    ),
    'trk-in-6': makeLyrics(
      'trk-in-6',
      `[00:01.50] Monsoon clouds open above old Hyderabad
[00:14.00] Grand piano chords mirror falling rain
[00:28.00] Strings rise slowly across marble halls
[00:42.00] Distant thunder softens into stillness
[00:56.00] One luminous cadence closes the night`
    ),
    'trk-in-7': makeLyrics(
      'trk-in-7',
      `[00:01.20] Still water reflects the Kerala moon
[00:13.00] Soft coastal breeze drifts through palms
[00:26.00] Gentle voices echo across calm backwaters
[00:39.50] Time slows down to an ocean breath
[00:53.00] Serenity stays until the morning light`
    ),
    'trk-in-8': makeLyrics(
      'trk-in-8',
      `[00:01.00] Midnight boulevards shine after rain
[00:12.50] Warm synth chords glide through Sector 17
[00:25.00] Deep bass pulse meets subtle dholak groove
[00:38.00] City lights blur across tinted glass
[00:51.00] Late-night rhythm carries us till dawn`
    ),
    'trk-in-9': makeLyrics(
      'trk-in-9',
      `[00:01.00] Khamosh barish boondein geet gaaye
[00:13.00] Sheeshe par shaam ki roshni thehar jaaye
[00:26.00] Dheere dheere dil mein ek sur jage
[00:39.00] Raat ki chaadar mein sukoon mil jaaye
[00:52.00] Har boond mein tera hi naam rahe`
    ),
    'trk-in-10': makeLyrics(
      'trk-in-10',
      `[00:01.20] Sufi hawayein chali ret ke paar
[00:14.00] Jharokhon se aaye madhur sitar
[00:27.50] Shaam-e-Jaipur mein roshni ghul jaaye
[00:41.00] Ruhani naghma chupke se gaaye
[00:55.00] Ishq aur khamoshi ek ho jaaye`
    ),
    'trk-in-11': makeLyrics(
      'trk-in-11',
      `[00:01.20] Vennela raagam nadiche ee reyi
[00:14.50] Challani gaali palike madhuramai
[00:28.00] Neeli aakasam lo merise taaralu
[00:42.00] Hrudayam paade prashantha geetham
[00:57.00] Kalalu virise ee vennela velalo`
    ),
    'trk-in-12': makeLyrics(
      'trk-in-12',
      `[00:01.20] Mazhai kaatru veesum indha maalaiyil
[00:14.00] Pullanguzhal isai ketkum nilavoli
[00:28.00] Megangal thazhuvum kadarkarai oram
[00:42.50] Manam amaithiyil midhakkum neram
[00:56.00] Iniya raagam thodarum iravu muzhudhum`
    ),
    'trk-in-13': makeLyrics(
      'trk-in-13',
      `[00:01.00] Nilavu ozhukunnu kayalin theerathu
[00:13.50] Melle veeshunnu thengin kaattu
[00:26.50] Mazhathullikal paadum raathri paattu
[00:40.00] Hridayam thazhukum sneha sangeetham
[00:53.00] Shaanthamaayi ozhukum ee raavu`
    ),
    'trk-in-14': makeLyrics(
      'trk-in-14',
      `[00:01.00] Raat di roshni chamke shehar vich
[00:13.00] Hawa vich ghuldi mithi si dhun
[00:25.50] Dil di gal sunave eh sannata
[00:38.50] Sitaareyan thalle chaldi kahani
[00:51.00] Chandigarh di raat te sukoon da rang`
    ),
    'trk-in-15': makeLyrics(
      'trk-in-15',
      `[00:01.00] Pausachi dhun vaajate khidkivar
[00:12.50] Sahyadri chya dhukyat haravale man
[00:25.00] Mand vaaryavar tarangate gaane
[00:38.00] Shant sandhyakal rangate suraat
[00:50.50] Pratyek themb bolato ek kavita`
    ),
    'trk-in-16': makeLyrics(
      'trk-in-16',
      `[00:01.20] Brishtir gaan bheshe aashe bikel bela
[00:14.50] Megher aarale shurjer shesh alo
[00:28.00] Sitarer taare baje nirjon shur
[00:42.00] Moner kotha bole jai shanto haowa
[00:56.00] Kolkatar sandhyay bheshe jaay gaan`
    ),
    'trk-in-17': makeLyrics(
      'trk-in-17',
      `[00:01.20] Bengaluru neralu tampada sanje
[00:14.00] Male hani haaduve mellage manake
[00:27.50] Beladingala belaku maragala naduve
[00:41.00] Shanthiya raaga thumbide hrudayadi
[00:55.00] Ee sanje kadimeyagade irali`
    ),
    'trk-in-18': makeLyrics(
      'trk-in-18',
      `[00:01.00] Sabarmati saanj dhalati jaaye dheere
[00:13.50] Ektara na soor goonje chhe pawan ma
[00:26.50] Chandni utare chhe shant paani par
[00:40.00] Mann ma vahe chhe meethu lokgeet
[00:53.00] Raat ni shanti ma geet jhume chhe`
    ),
    'trk-in-19': makeLyrics(
      'trk-in-19',
      `[00:01.20] Konark lahari bahe sagara teere
[00:14.50] Bansi ra swara bhasai madhura bela
[00:28.00] Nila aakasha tale shanta sandhya
[00:42.00] Prana re bharai amaithira geeta
[00:56.00] Dheu tale tale chalai naba raaga`
    ),
    'trk-in-20': makeLyrics(
      'trk-in-20',
      `[00:01.20] Brahmaputra kuoli bhaahi jaai dhire
[00:14.00] Dotarar xurot baaje maati r gaan
[00:27.50] Pahoror pora ahe xital botaah
[00:41.00] Monor majot baje xantir raagini
[00:55.00] Xondhiyar pohorot jilikise nodi`
    ),
    'trk-in-21': makeLyrics(
      'trk-in-21',
      `[00:01.50] Dal Lake khamoshi mein santoor gungunaye
[00:15.00] Chinar ke saaye mein shaam utar aaye
[00:29.50] Barf ki hawaon mein ghazal ki narmi
[00:44.00] Paani ke aaine mein chand muskuraaye
[00:59.00] Wadi-e-Kashmir sukoon mein kho jaaye`
    ),
  };

  const playlist: Playlist = {
    id: 'pl-india-monsoon',
    ownerId: 'usr-sora',
    ownerName: 'AURIX India Curated',
    title: 'All India Languages · Curated',
    description:
      'Full-length songs across Hindi, Telugu, Tamil, Malayalam, Punjabi, Marathi, Bengali, Kannada, Gujarati, Odia, Assamese, and Kashmiri & Urdu.',
    coverUrl: ART_MONSOON,
    isPublic: true,
    isCollaborative: true,
    likeCount: 3420,
    trackIds: [
      'trk-in-9',
      'trk-in-11',
      'trk-in-12',
      'trk-in-13',
      'trk-in-14',
      'trk-in-15',
      'trk-in-16',
      'trk-in-17',
      'trk-in-18',
      'trk-in-19',
      'trk-in-20',
      'trk-in-21',
    ],
    createdAt: now,
    updatedAt: now,
  };

  return { artists, albums, tracks, lyrics, playlist };
}

function buildSeedData(): DatabaseSchema {
  const now = new Date().toISOString();
  const indian = buildIndianCatalogSeed(now);

  const artists: Artist[] = [
    {
      id: 'art-kaito',
      name: 'Kaito Sorel',
      slug: 'kaito-sorel',
      avatarUrl: PORTRAIT_KAITO,
      bio: 'Tokyo-born minimal electronic composer crafting architectural ambient rhythms, analog synthesis, and nocturnal soundscapes.',
      verified: true,
      region: 'East Asia',
      genres: ['Minimal Electronic', 'Ambient', 'Deep Focus'],
      followerCount: 148200,
      monthlyListeners: 612400,
      ownerUserId: 'usr-kaito',
    },
    {
      id: 'art-elena',
      name: 'Elena Vance',
      slug: 'elena-vance',
      avatarUrl: PORTRAIT_ELENA,
      bio: 'Contemporary classical pianist and acoustic arranger blending felt-hammer grand piano intimacy with spacious Nordic acoustics.',
      verified: true,
      region: 'Northern Europe',
      genres: ['Modern Classical', 'Piano', 'Calm Evening'],
      followerCount: 214500,
      monthlyListeners: 890100,
      ownerUserId: 'usr-elena',
    },
    {
      id: 'art-monolith',
      name: 'Monolith Ensemble',
      slug: 'monolith-ensemble',
      avatarUrl: ART_NOCTURNE,
      bio: 'Berlin acoustic-electronic collective recording spatial late-night sessions engineered for focused listening.',
      verified: true,
      region: 'Europe',
      genres: ['Ambient', 'Lo-Fi', 'Downtempo'],
      followerCount: 96400,
      monthlyListeners: 412300,
    },
    {
      id: 'art-vespera',
      name: 'Vespera',
      slug: 'vespera',
      avatarUrl: ART_STATIC,
      bio: 'Kinetic minimalist percussion and monochrome synth architecture designed for motion, travel, and midnight momentum.',
      verified: true,
      region: 'North America',
      genres: ['Minimal Electronic', 'Workout', 'Synth'],
      followerCount: 183900,
      monthlyListeners: 745000,
    },
  ];

  const albums: Album[] = [
    {
      id: 'alb-nocturne',
      artistId: 'art-elena',
      artistName: 'Elena Vance',
      title: 'Nocturne in Glass',
      coverUrl: ART_NOCTURNE,
      releaseYear: 2026,
      releaseType: 'album',
      genre: 'Modern Classical',
    },
    {
      id: 'alb-horizon',
      artistId: 'art-monolith',
      artistName: 'Monolith Ensemble',
      title: 'Silver Horizon',
      coverUrl: ART_HORIZON,
      releaseYear: 2026,
      releaseType: 'album',
      genre: 'Ambient',
    },
    {
      id: 'alb-static',
      artistId: 'art-kaito',
      artistName: 'Kaito Sorel',
      title: 'Velvet Static',
      coverUrl: ART_STATIC,
      releaseYear: 2025,
      releaseType: 'ep',
      genre: 'Minimal Electronic',
    },
    {
      id: 'alb-silence',
      artistId: 'art-vespera',
      artistName: 'Vespera',
      title: 'Kinetic Silence',
      coverUrl: ART_SILENCE,
      releaseYear: 2026,
      releaseType: 'album',
      genre: 'Minimal Electronic',
    },
  ];

  const tracks: Track[] = [
    {
      id: 'trk-1',
      albumId: 'alb-nocturne',
      albumTitle: 'Nocturne in Glass',
      artistId: 'art-elena',
      artistName: 'Elena Vance',
      title: 'Nocturne in Glass',
      durationSeconds: 36,
      audioUrl: '/audio/nocturne-in-glass.mp3',
      coverUrl: ART_NOCTURNE,
      genre: 'Modern Classical',
      moods: ['calm evening', 'relaxing', 'focus', 'emotional'],
      region: 'Northern Europe',
      playCount: 48210,
      approvalStatus: 'approved',
      rights: {
        licenseType: 'AURIX Original — CC-BY 4.0',
        rightsHolder: 'Elena Vance / AURIX Editions',
        territories: ['WORLDWIDE'],
        verified: true,
      },
      createdAt: now,
    },
    {
      id: 'trk-2',
      albumId: 'alb-static',
      albumTitle: 'Velvet Static',
      artistId: 'art-kaito',
      artistName: 'Kaito Sorel',
      title: 'Monolith Drift',
      durationSeconds: 36,
      audioUrl: '/audio/monolith-drift.mp3',
      coverUrl: ART_STATIC,
      genre: 'Minimal Electronic',
      moods: ['focus', 'travel', 'calm evening'],
      region: 'East Asia',
      playCount: 62940,
      approvalStatus: 'approved',
      rights: {
        licenseType: 'AURIX Original — CC-BY 4.0',
        rightsHolder: 'Kaito Sorel',
        territories: ['WORLDWIDE'],
        verified: true,
      },
      createdAt: now,
    },
    {
      id: 'trk-3',
      albumId: 'alb-horizon',
      albumTitle: 'Silver Horizon',
      artistId: 'art-monolith',
      artistName: 'Monolith Ensemble',
      title: 'Basalt Mist',
      durationSeconds: 36,
      audioUrl: '/audio/basalt-mist.mp3',
      coverUrl: ART_HORIZON,
      genre: 'Ambient',
      moods: ['relaxing', 'calm evening', 'focus'],
      region: 'Europe',
      playCount: 39150,
      approvalStatus: 'approved',
      rights: {
        licenseType: 'AURIX Original — CC-BY 4.0',
        rightsHolder: 'Monolith Ensemble',
        territories: ['WORLDWIDE'],
        verified: true,
      },
      createdAt: now,
    },
    {
      id: 'trk-4',
      albumId: 'alb-silence',
      albumTitle: 'Kinetic Silence',
      artistId: 'art-vespera',
      artistName: 'Vespera',
      title: 'Silver Frequency',
      durationSeconds: 36,
      audioUrl: '/audio/silver-frequency.mp3',
      coverUrl: ART_SILENCE,
      genre: 'Minimal Electronic',
      moods: ['workout', 'party', 'travel'],
      region: 'North America',
      playCount: 71400,
      approvalStatus: 'approved',
      rights: {
        licenseType: 'AURIX Original — CC-BY 4.0',
        rightsHolder: 'Vespera Audio',
        territories: ['WORLDWIDE'],
        verified: true,
      },
      createdAt: now,
    },
    {
      id: 'trk-5',
      albumId: 'alb-static',
      albumTitle: 'Velvet Static',
      artistId: 'art-kaito',
      artistName: 'Kaito Sorel',
      title: 'Velvet Static',
      durationSeconds: 36,
      audioUrl: '/audio/velvet-static.mp3',
      coverUrl: ART_STATIC,
      genre: 'Lo-Fi',
      moods: ['focus', 'calm evening', 'relaxing'],
      region: 'East Asia',
      playCount: 54880,
      approvalStatus: 'approved',
      rights: {
        licenseType: 'AURIX Original — CC-BY 4.0',
        rightsHolder: 'Kaito Sorel',
        territories: ['WORLDWIDE'],
        verified: true,
      },
      createdAt: now,
    },
    {
      id: 'trk-6',
      albumId: 'alb-nocturne',
      albumTitle: 'Nocturne in Glass',
      artistId: 'art-elena',
      artistName: 'Elena Vance',
      title: 'Still Water Etude',
      durationSeconds: 36,
      audioUrl: '/audio/still-water-etude.mp3',
      coverUrl: ART_SILENCE,
      genre: 'Modern Classical',
      moods: ['emotional', 'relaxing', 'calm evening'],
      region: 'Northern Europe',
      playCount: 44310,
      approvalStatus: 'approved',
      rights: {
        licenseType: 'AURIX Original — CC-BY 4.0',
        rightsHolder: 'Elena Vance / AURIX Editions',
        territories: ['WORLDWIDE'],
        verified: true,
      },
      createdAt: now,
    },
    {
      id: 'trk-7',
      albumId: 'alb-horizon',
      albumTitle: 'Silver Horizon',
      artistId: 'art-vespera',
      artistName: 'Vespera',
      title: 'Obsidian Horizon',
      durationSeconds: 36,
      audioUrl: '/audio/obsidian-horizon.mp3',
      coverUrl: ART_HORIZON,
      genre: 'Minimal Electronic',
      moods: ['workout', 'travel', 'party'],
      region: 'North America',
      playCount: 58920,
      approvalStatus: 'approved',
      rights: {
        licenseType: 'AURIX Original — CC-BY 4.0',
        rightsHolder: 'Vespera Audio',
        territories: ['WORLDWIDE'],
        verified: true,
      },
      createdAt: now,
    },
    {
      id: 'trk-8',
      albumId: 'alb-silence',
      albumTitle: 'Kinetic Silence',
      artistId: 'art-monolith',
      artistName: 'Monolith Ensemble',
      title: 'Kinetic Silence',
      durationSeconds: 36,
      audioUrl: '/audio/kinetic-silence.mp3',
      coverUrl: ART_NOCTURNE,
      genre: 'Ambient',
      moods: ['focus', 'travel', 'emotional'],
      region: 'Europe',
      playCount: 35600,
      approvalStatus: 'approved',
      rights: {
        licenseType: 'AURIX Original — CC-BY 4.0',
        rightsHolder: 'Monolith Ensemble',
        territories: ['WORLDWIDE'],
        verified: true,
      },
      createdAt: now,
    },
  ];

  const makeLyrics = (trackId: string, lrcContent: string): TrackLyrics => ({
    trackId,
    provider: 'AURIX Verified Originals (CC-BY 4.0)',
    isSynced: true,
    lrcContent,
    lines: parseLrcLyrics(lrcContent),
  });

  const lyrics: Record<string, TrackLyrics> = {
    'trk-1': makeLyrics(
      'trk-1',
      `[00:00.50] Pale silver rests on quiet stone
[00:05.20] Three panes of glass reflect the tide
[00:10.40] Every echo slows to a breath
[00:15.80] In obsidian light we stay awake
[00:21.50] Soft felt strings hold the room in place
[00:27.20] Music without borders, midnight without noise
[00:32.00] Still water keeps the final chord`
    ),
    'trk-2': makeLyrics(
      'trk-2',
      `[00:01.00] Drift across the concrete skyline
[00:06.00] Low pulse moving through the mist
[00:11.50] Analog warmth in monochrome frames
[00:17.00] Every signal finds its quiet center
[00:22.80] Late hours bend into silver lines
[00:28.40] Hold the tempo, let the static clear`
    ),
    'trk-3': makeLyrics(
      'trk-3',
      `[00:01.20] Basalt cliffs emerge from silver fog
[00:07.50] Cold ocean air across the horizon
[00:14.00] Nothing hurried, nothing loud
[00:20.50] Distant harmonics rise with the dawn
[00:27.50] Rest inside the open quiet`
    ),
    'trk-4': makeLyrics(
      'trk-4',
      `[00:00.80] Clean pulse cuts the midnight static
[00:05.40] Footsteps locked to a hundred twelve
[00:10.80] Brushed metal catches winter light
[00:16.20] Forward motion without distraction
[00:22.00] Silver frequency through every room
[00:28.00] Keep the rhythm steady to the close`
    ),
    'trk-5': makeLyrics(
      'trk-5',
      `[00:01.00] Rain traces glass above the desk
[00:06.50] Warm keys soften every edge
[00:12.40] Velvet static fills the quiet hour
[00:18.50] Focus stays unbroken through the night
[00:25.00] One calm measure after another`
    ),
    'trk-7': makeLyrics(
      'trk-7',
      `[00:00.90] Highway lights stretch into silver wire
[00:06.40] Night air humming past the window
[00:12.20] Obsidian horizon pulls us forward
[00:18.00] Stereo shadows move in sync
[00:24.50] Keep listening until morning breaks`
    ),
  };

  const users: StoredUser[] = [
    {
      id: 'usr-kaito',
      email: 'kaito@aurix.audio',
      username: 'kaitosorel',
      displayName: 'Kaito Sorel',
      avatarUrl: PORTRAIT_KAITO,
      bio: 'Sound architect & minimal electronic producer.',
      favouriteGenres: ['Minimal Electronic', 'Ambient'],
      roles: ['listener', 'artist'],
      isSuspended: false,
      isOnline: true,
      currentTrackId: 'trk-2',
      preferences: defaultPreferences(),
      passwordHash: hashSecret(crypto.randomBytes(24).toString('hex')),
      createdAt: now,
    },
    {
      id: 'usr-elena',
      email: 'elena@aurix.audio',
      username: 'elenavance',
      displayName: 'Elena Vance',
      avatarUrl: PORTRAIT_ELENA,
      bio: 'Contemporary classical pianist & composer.',
      favouriteGenres: ['Modern Classical', 'Ambient'],
      roles: ['listener', 'artist'],
      isSuspended: false,
      isOnline: true,
      currentTrackId: 'trk-1',
      preferences: defaultPreferences(),
      passwordHash: hashSecret(crypto.randomBytes(24).toString('hex')),
      createdAt: now,
    },
    {
      id: 'usr-sora',
      email: 'sora@aurix.audio',
      username: 'soralin',
      displayName: 'Sora Lin',
      avatarUrl: ART_HORIZON,
      bio: 'Late-night curator & spatial audio enthusiast.',
      favouriteGenres: ['Lo-Fi', 'Ambient', 'Minimal Electronic'],
      roles: ['listener'],
      isSuspended: false,
      isOnline: true,
      currentTrackId: 'trk-5',
      preferences: defaultPreferences(),
      passwordHash: hashSecret(crypto.randomBytes(24).toString('hex')),
      createdAt: now,
    },
  ];

  const playlists: Playlist[] = [
    {
      id: 'pl-midnight',
      ownerId: 'usr-sora',
      ownerName: 'Sora Lin',
      title: 'Midnight Monochrome',
      description: 'Architectural ambient and felt-piano selections curated for unhurried late-night focus.',
      coverUrl: ART_NOCTURNE,
      isPublic: true,
      isCollaborative: true,
      likeCount: 1248,
      trackIds: ['trk-1', 'trk-3', 'trk-5', 'trk-6'],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'pl-kinetic',
      ownerId: 'usr-kaito',
      ownerName: 'Kaito Sorel',
      title: 'Kinetic Minimal',
      description: 'Crisp electronic momentum and low-end pulse for deep work, travel, and night runs.',
      coverUrl: ART_STATIC,
      isPublic: true,
      isCollaborative: false,
      likeCount: 932,
      trackIds: ['trk-4', 'trk-2', 'trk-7', 'trk-8'],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'pl-nordic',
      ownerId: 'usr-elena',
      ownerName: 'Elena Vance',
      title: 'Nordic Stillness',
      description: 'Sparse acoustic spaces and resonant chords recorded for calm evenings.',
      coverUrl: ART_HORIZON,
      isPublic: true,
      isCollaborative: false,
      likeCount: 785,
      trackIds: ['trk-6', 'trk-1', 'trk-3', 'trk-8'],
      createdAt: now,
      updatedAt: now,
    },
  ];

  const jamRooms: JamRoom[] = [
    {
      id: 'jam-obsidian',
      name: 'Obsidian Lounge',
      roomCode: 'AURX-01',
      hostId: 'usr-kaito',
      hostName: 'Kaito Sorel',
      isPublic: true,
      allowParticipantControls: true,
      isActive: true,
      participants: [
        {
          userId: 'usr-kaito',
          displayName: 'Kaito Sorel',
          username: 'kaitosorel',
          avatarUrl: PORTRAIT_KAITO,
          isHost: true,
          joinedAt: now,
        },
        {
          userId: 'usr-sora',
          displayName: 'Sora Lin',
          username: 'soralin',
          avatarUrl: ART_HORIZON,
          isHost: false,
          joinedAt: now,
        },
      ],
      playback: {
        currentTrackId: 'trk-2',
        isPlaying: false,
        positionSeconds: 0,
        startedAtMs: Date.now(),
        serverTimeMs: Date.now(),
      },
      queue: [
        {
          id: 'jq-1',
          trackId: 'trk-5',
          addedByUserId: 'usr-sora',
          addedByName: 'Sora Lin',
          voterIds: ['usr-kaito', 'usr-sora'],
          addedAt: now,
        },
        {
          id: 'jq-2',
          trackId: 'trk-1',
          addedByUserId: 'usr-kaito',
          addedByName: 'Kaito Sorel',
          voterIds: ['usr-kaito'],
          addedAt: now,
        },
      ],
      messages: [
        {
          id: 'jm-1',
          roomId: 'jam-obsidian',
          userId: 'usr-kaito',
          userName: 'Kaito Sorel',
          content: 'Welcome to Obsidian Lounge. Queue any calm electronic or ambient track to vote.',
          createdAt: now,
        },
      ],
      createdAt: now,
    },
  ];

  return {
    users,
    artists: [...indian.artists, ...artists],
    albums: [...indian.albums, ...albums],
    tracks: [...indian.tracks, ...tracks],
    lyrics: { ...indian.lyrics, ...lyrics },
    playlists: [indian.playlist, ...playlists],
    favourites: { 'usr-sora': ['trk-in-4', 'trk-1', 'trk-5'] },
    likedPlaylists: {},
    follows: { 'usr-sora': ['art-aarav', 'art-meera', 'art-kaito', 'art-elena'] },
    listeningHistory: [],
    friendRequests: [],
    friendships: [{ userA: 'usr-kaito', userB: 'usr-sora', createdAt: now }],
    jamRooms,
    notifications: [],
    reports: [],
    adminAuditLogs: [],
    adminPasscodeHash: null,
  };
}

class AurixDatabase {
  private data: DatabaseSchema;
  private supabaseSyncTimer: NodeJS.Timeout | null = null;
  private supabaseHydrated = false;

  constructor() {
    this.data = this.load();
    this.ensureIndianCatalogMerged();
  }

  public async hydrateFromSupabase(): Promise<boolean> {
    if (!isSupabaseConfigured()) return false;
    try {
      const remote = await loadAppStateFromSupabase();
      if (remote && Array.isArray(remote.users) && remote.users.length > 0) {
        this.data = {
          ...this.data,
          ...remote,
          likedPlaylists: remote.likedPlaylists ?? {},
          favourites: remote.favourites ?? {},
          follows: remote.follows ?? {},
          listeningHistory: Array.isArray(remote.listeningHistory) ? remote.listeningHistory : [],
          friendRequests: Array.isArray(remote.friendRequests) ? remote.friendRequests : [],
          friendships: Array.isArray(remote.friendships) ? remote.friendships : [],
          jamRooms: Array.isArray(remote.jamRooms) ? remote.jamRooms : this.data.jamRooms,
          notifications: Array.isArray(remote.notifications) ? remote.notifications : [],
          reports: Array.isArray(remote.reports) ? remote.reports : [],
          adminAuditLogs: Array.isArray(remote.adminAuditLogs) ? remote.adminAuditLogs : [],
        };
        this.supabaseHydrated = true;
        this.ensureIndianCatalogMerged();
        return true;
      }
      // First run on an empty Supabase database: seed initial state remotely
      this.supabaseHydrated = true;
      await saveAppStateToSupabase(this.data);
      return true;
    } catch (err) {
      console.warn('Supabase hydration failed; continuing with local .aurix-data store:', err);
      return false;
    }
  }

  private scheduleSupabaseSync(): void {
    if (!isSupabaseConfigured() || !this.supabaseHydrated) return;
    if (this.supabaseSyncTimer) {
      clearTimeout(this.supabaseSyncTimer);
    }
    this.supabaseSyncTimer = setTimeout(() => {
      this.supabaseSyncTimer = null;
      void saveAppStateToSupabase(this.data).catch((err) => {
        console.warn('Background Supabase state sync failed; local backup preserved:', err);
      });
    }, 350);
  }

  private ensureIndianCatalogMerged(): void {
    const indian = buildIndianCatalogSeed(new Date().toISOString());
    let changed = false;

    // Remove any legacy Jamendo records completely from persisted state
    const prevTrackCount = this.data.tracks.length;
    this.data.tracks = this.data.tracks.filter(
      (t) =>
        (t.source as string | undefined) !== 'jamendo' &&
        !t.id.startsWith('jam-') &&
        !t.externalId?.startsWith('jamendo:')
    );
    if (this.data.tracks.length !== prevTrackCount) changed = true;

    const prevAlbumCount = this.data.albums.length;
    this.data.albums = this.data.albums.filter((a) => !a.id.startsWith('jam-alb-'));
    if (this.data.albums.length !== prevAlbumCount) changed = true;

    const prevArtistCount = this.data.artists.length;
    this.data.artists = this.data.artists.filter((a) => !a.id.startsWith('jam-art-'));
    if (this.data.artists.length !== prevArtistCount) changed = true;

    // Migrate legacy uncompressed local .wav track URLs to compressed .mp3 equivalents
    for (const track of this.data.tracks) {
      if (track.audioUrl.startsWith('/audio/') && track.audioUrl.endsWith('.wav')) {
        track.audioUrl = track.audioUrl.replace(/\.wav$/i, '.mp3');
        changed = true;
      }
    }

    for (const artist of [...indian.artists].reverse()) {
      const existing = this.data.artists.find((a) => a.id === artist.id);
      if (!existing) {
        this.data.artists.unshift(artist);
        changed = true;
      } else if (!existing.languages || existing.languages.length === 0) {
        existing.languages = artist.languages;
        existing.genres = artist.genres;
        existing.bio = artist.bio;
        changed = true;
      }
    }
    for (const album of indian.albums) {
      if (!this.data.albums.some((a) => a.id === album.id)) {
        this.data.albums.unshift(album);
        changed = true;
      }
    }
    for (const track of indian.tracks) {
      const existing = this.data.tracks.find((t) => t.id === track.id);
      if (!existing) {
        this.data.tracks.unshift(track);
        changed = true;
      } else if (!existing.language && track.language) {
        existing.language = track.language;
        existing.genre = track.genre;
        existing.title = track.title;
        existing.moods = track.moods;
        changed = true;
      }
    }
    for (const [trackId, lyric] of Object.entries(indian.lyrics)) {
      if (!this.data.lyrics[trackId]) {
        this.data.lyrics[trackId] = lyric;
        changed = true;
      }
    }
    const existingPl = this.data.playlists.find((p) => p.id === indian.playlist.id);
    if (!existingPl) {
      this.data.playlists.unshift(indian.playlist);
      changed = true;
    } else if (existingPl.trackIds.length < indian.playlist.trackIds.length) {
      existingPl.title = indian.playlist.title;
      existingPl.description = indian.playlist.description;
      existingPl.trackIds = indian.playlist.trackIds;
      changed = true;
    }

    if (changed) {
      this.save();
    }
  }

  private load(): DatabaseSchema {
    try {
      const dbPath = getDbPath();
      if (fs.existsSync(dbPath)) {
        const raw = fs.readFileSync(dbPath, 'utf-8');
        const parsed = JSON.parse(raw) as DatabaseSchema;
        if (parsed && Array.isArray(parsed.tracks) && parsed.tracks.length > 0) {
          return parsed;
        }
      }
    } catch (err) {
      console.error('Failed to read existing AURIX database, re-seeding:', err);
    }
    const seed = buildSeedData();
    this.data = seed;
    this.save();
    return seed;
  }

  public get state(): DatabaseSchema {
    return this.data;
  }

  public save(): void {
    const tryWrite = (dir: string) => {
      fs.mkdirSync(dir, { recursive: true });
      const target = path.join(dir, 'aurix-db.json');
      const tmp = `${target}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf-8');
      fs.renameSync(tmp, target);
    };

    try {
      tryWrite(activeDataDir);
    } catch {
      const fallbackDir = path.join(os.tmpdir(), 'aurix-data');
      activeDataDir = fallbackDir;
      try {
        tryWrite(fallbackDir);
      } catch (err) {
        console.warn('Unable to persist AURIX database to disk; continuing in memory:', err);
      }
    }

    this.scheduleSupabaseSync();
  }

  public sanitizeUser(u: StoredUser): UserProfile {
    const { passwordHash: _ignored, ...profile } = u;
    return profile;
  }

  public addAuditLog(
    admin: UserProfile,
    action: string,
    targetType: string,
    targetId: string,
    details: string
  ): AdminAuditLog {
    const log: AdminAuditLog = {
      id: `audit-${crypto.randomUUID().slice(0, 8)}`,
      adminId: admin.id,
      adminName: admin.displayName,
      action,
      targetType,
      targetId,
      details,
      createdAt: new Date().toISOString(),
    };
    this.data.adminAuditLogs.unshift(log);
    if (this.data.adminAuditLogs.length > 200) {
      this.data.adminAuditLogs.length = 200;
    }
    this.save();
    return log;
  }

  public addNotification(
    userId: string,
    category: NotificationItem['category'],
    title: string,
    body: string
  ): NotificationItem {
    const item: NotificationItem = {
      id: `ntf-${crypto.randomUUID().slice(0, 8)}`,
      userId,
      category,
      title,
      body,
      isRead: false,
      createdAt: new Date().toISOString(),
    };
    this.data.notifications.unshift(item);
    this.save();
    return item;
  }
}

export const aurixDb = new AurixDatabase();
