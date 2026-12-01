import { generateQuest, recommendBadges, type QuestContext } from "@/lib/ai";
import {
  DEFAULT_HOBBIES,
  QUEST_ACCEPT_DEADLINE_HOURS,
} from "@/lib/constants";
import {
  formatMonthLabel,
  isDateKey,
  localDateKey,
  localMonthRange,
  monthCalendarDateKeys,
  normalizeMonthKey,
  normalizeTimeZone,
} from "@/lib/dates";
import { validateCustomHobbyName } from "@/lib/hobby-validation";
import { type LevelUpCelebration, parseLevelFromNotificationMessage } from "@/lib/level-up";
import { getLevelDefinition, levelFromXp, titleForLevel } from "@/lib/leveling";
import {
  CalendarDaySummary,
  CalendarQuestCompletion,
  FeedPost,
  FriendRequest,
  FriendStatus,
  LeaderboardEntry,
  MonthlyQuestCalendar,
  Notification,
  ProfileSummary,
  QuestStatus,
  UserProfile,
} from "@/lib/types";
import { meetsApprovalThreshold, percentFromVotes, tallyFriendVotes } from "@/lib/utils";

const DB_NAME = "qst_local_db";
const DB_VERSION = 1;

type StoredUser = UserProfile & {
  created_at: string;
  updated_at: string;
  is_companion?: boolean;
};

type StoredHobby = {
  id: number;
  name: string;
};

type StoredUserHobby = {
  id: string;
  user_id: string;
  hobby_id: number;
};

type StoredQuest = {
  id: string;
  title: string;
  description: string;
  difficulty: "easy" | "medium" | "hard";
  xp_reward: number;
  badge_reward: string | null;
  estimated_time: string;
  category: string;
  created_at: string;
};

type StoredUserQuest = {
  id: string;
  user_id: string;
  quest_id: string;
  status: QuestStatus;
  accepted_at: string | null;
  completed_at: string | null;
  created_at: string;
};

type StoredPost = {
  id: string;
  user_id: string;
  quest_id: string;
  user_quest_id: string;
  caption: string;
  image_url: string;
  created_at: string;
  edited_at: string | null;
  edit_count: number;
};

type StoredPostVote = {
  id: string;
  post_id: string;
  user_id: string;
  vote: boolean;
  created_at: string;
};

type StoredFriendship = {
  id: string;
  user_id: string;
  friend_id: string;
  created_at: string;
};

type StoredBadge = {
  id: string;
  name: string;
  icon: string | null;
};

type StoredUserBadge = {
  id: string;
  user_id: string;
  badge_id: string;
  earned_at: string;
};

type MetaEntry = {
  key: string;
  value: unknown;
};

const STORE_NAMES = [
  "meta",
  "users",
  "hobbies",
  "user_hobbies",
  "quests",
  "user_quests",
  "posts",
  "post_votes",
  "friendships",
  "friend_requests",
  "badges",
  "user_badges",
  "notifications",
] as const;

type StoreName = (typeof STORE_NAMES)[number];

let dbPromise: Promise<IDBDatabase> | null = null;
let seedPromise: Promise<void> | null = null;
const changeListeners = new Set<() => void>();

export function subscribeLocalDb(listener: () => void): () => void {
  changeListeners.add(listener);
  return () => {
    changeListeners.delete(listener);
  };
}

function emitDbChange() {
  for (const listener of changeListeners) {
    listener();
  }
}

function openDb(): Promise<IDBDatabase> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("IndexedDB is only available in the browser."));
  }
  if (dbPromise) {
    return dbPromise;
  }

  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = () => {
      const db = req.result;
      for (const name of STORE_NAMES) {
        if (!db.objectStoreNames.contains(name)) {
          const keyPath = name === "meta" ? "key" : "id";
          db.createObjectStore(name, { keyPath });
        }
      }
    };

    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Failed to open local database"));
  });

  return dbPromise;
}

function txDone<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB request failed"));
  });
}

async function getAll<T>(storeName: StoreName): Promise<T[]> {
  const db = await openDb();
  const tx = db.transaction(storeName, "readonly");
  return txDone(tx.objectStore(storeName).getAll() as IDBRequest<T[]>);
}

async function getByKey<T>(storeName: StoreName, key: IDBValidKey): Promise<T | undefined> {
  const db = await openDb();
  const tx = db.transaction(storeName, "readonly");
  return txDone(tx.objectStore(storeName).get(key) as IDBRequest<T | undefined>);
}

async function putItem<T>(storeName: StoreName, item: T): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(storeName, "readwrite");
  await txDone(tx.objectStore(storeName).put(item));
}

async function putMany<T>(storeName: StoreName, items: T[]): Promise<void> {
  if (items.length === 0) return;
  const db = await openDb();
  const tx = db.transaction(storeName, "readwrite");
  const store = tx.objectStore(storeName);
  for (const item of items) {
    store.put(item);
  }
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB batch write failed"));
  });
}

async function deleteByKey(storeName: StoreName, key: IDBValidKey): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(storeName, "readwrite");
  await txDone(tx.objectStore(storeName).delete(key));
}

async function clearAllStores(): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([...STORE_NAMES], "readwrite");
  for (const name of STORE_NAMES) {
    tx.objectStore(name).clear();
  }
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Failed to clear local database"));
  });
}

function makeCompanionArt(title: string, subtitle: string, hueA: string, hueB: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500" viewBox="0 0 800 500">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${hueA}"/>
        <stop offset="100%" stop-color="${hueB}"/>
      </linearGradient>
    </defs>
    <rect width="800" height="500" fill="url(#g)"/>
    <circle cx="640" cy="120" r="90" fill="rgba(255,255,255,0.12)"/>
    <circle cx="160" cy="390" r="130" fill="rgba(255,255,255,0.08)"/>
    <text x="56" y="235" fill="#f8fafc" font-family="system-ui, sans-serif" font-size="38" font-weight="700">${title.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</text>
    <text x="56" y="285" fill="rgba(248,250,252,0.82)" font-family="system-ui, sans-serif" font-size="22">${subtitle.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

async function ensureSeeded(): Promise<void> {
  if (typeof window === "undefined") return;
  if (seedPromise) return seedPromise;

  seedPromise = (async () => {
    const seededMeta = await getByKey<MetaEntry>("meta", "seeded_v1");
    if (seededMeta?.value === true) {
      return;
    }

    const now = new Date().toISOString();

    const hobbies: StoredHobby[] = DEFAULT_HOBBIES.map((name, idx) => ({
      id: idx + 1,
      name,
    }));

    const companions: StoredUser[] = [
      {
        id: "companion-aria",
        email: "aria@local.qst",
        name: "Aria Vance",
        avatar: null,
        bio: "Chasing golden hour trails and street textures.",
        level: 4,
        xp: 360,
        timezone: "UTC",
        location_enabled: true,
        latitude: 37.7749,
        longitude: -122.4194,
        created_at: now,
        updated_at: now,
        is_companion: true,
      },
      {
        id: "companion-kai",
        email: "kai@local.qst",
        name: "Kai Mercer",
        avatar: null,
        bio: "Two wheels, cast iron, and weekend side quests.",
        level: 3,
        xp: 250,
        timezone: "UTC",
        location_enabled: true,
        latitude: 37.78,
        longitude: -122.41,
        created_at: now,
        updated_at: now,
        is_companion: true,
      },
      {
        id: "companion-nova",
        email: "nova@local.qst",
        name: "Nova Lin",
        avatar: null,
        bio: "Mapping constellations and pocket-sized ink studies.",
        level: 5,
        xp: 480,
        timezone: "UTC",
        location_enabled: true,
        latitude: 37.77,
        longitude: -122.43,
        created_at: now,
        updated_at: now,
        is_companion: true,
      },
      {
        id: "companion-theo",
        email: "theo@local.qst",
        name: "Theo Brooks",
        avatar: null,
        bio: "5k mornings and balcony herb experiments.",
        level: 2,
        xp: 140,
        timezone: "UTC",
        location_enabled: true,
        latitude: 37.76,
        longitude: -122.42,
        created_at: now,
        updated_at: now,
        is_companion: true,
      },
    ];

    const seedQuests: StoredQuest[] = [
      {
        id: "seed-quest-1",
        title: "Golden Hour Geometry",
        description: "Find three architectural shadows in your neighborhood and frame them in a single walk.",
        difficulty: "medium",
        xp_reward: 140,
        badge_reward: "Shadow Hunter",
        estimated_time: "35 min",
        category: "Street Photography",
        created_at: now,
      },
      {
        id: "seed-quest-2",
        title: "One-Pan Spice Trail",
        description: "Cook a quick dish using a spice or herb you rarely reach for.",
        difficulty: "easy",
        xp_reward: 90,
        badge_reward: "Campfire Chef",
        estimated_time: "25 min",
        category: "Cooking",
        created_at: now,
      },
    ];

    const seedUserQuests: StoredUserQuest[] = [
      {
        id: "seed-uq-1",
        user_id: "companion-aria",
        quest_id: "seed-quest-1",
        status: "completed",
        accepted_at: new Date(Date.now() - 86_400_000).toISOString(),
        completed_at: new Date(Date.now() - 72_000_000).toISOString(),
        created_at: new Date(Date.now() - 86_400_000).toISOString(),
      },
      {
        id: "seed-uq-2",
        user_id: "companion-kai",
        quest_id: "seed-quest-2",
        status: "completed",
        accepted_at: new Date(Date.now() - 50_000_000).toISOString(),
        completed_at: new Date(Date.now() - 40_000_000).toISOString(),
        created_at: new Date(Date.now() - 50_000_000).toISOString(),
      },
    ];

    const seedPosts: StoredPost[] = [
      {
        id: "seed-post-1",
        user_id: "companion-aria",
        quest_id: "seed-quest-1",
        user_quest_id: "seed-uq-1",
        caption: "Caught crisp diagonal shadows along the brick alley right before sunset.",
        image_url: makeCompanionArt("Golden Hour Geometry", "Aria Vance · Street Photography", "#1e1b4b", "#0f766e"),
        created_at: new Date(Date.now() - 72_000_000).toISOString(),
        edited_at: null,
        edit_count: 0,
      },
      {
        id: "seed-post-2",
        user_id: "companion-kai",
        quest_id: "seed-quest-2",
        user_quest_id: "seed-uq-2",
        caption: "Smoked paprika + toasted cumin skillet. Zero leftovers.",
        image_url: makeCompanionArt("One-Pan Spice Trail", "Kai Mercer · Cooking", "#431407", "#b45309"),
        created_at: new Date(Date.now() - 40_000_000).toISOString(),
        edited_at: null,
        edit_count: 0,
      },
    ];

    const seedBadges: StoredBadge[] = [
      { id: "badge-shadow", name: "Shadow Hunter", icon: "📸" },
      { id: "badge-chef", name: "Campfire Chef", icon: "🍳" },
    ];

    const seedUserBadges: StoredUserBadge[] = [
      { id: "ub-1", user_id: "companion-aria", badge_id: "badge-shadow", earned_at: now },
      { id: "ub-2", user_id: "companion-kai", badge_id: "badge-chef", earned_at: now },
    ];

    await Promise.all([
      putMany("hobbies", hobbies),
      putMany("users", companions),
      putMany("quests", seedQuests),
      putMany("user_quests", seedUserQuests),
      putMany("posts", seedPosts),
      putMany("badges", seedBadges),
      putMany("user_badges", seedUserBadges),
      putItem("meta", { key: "seeded_v1", value: true } satisfies MetaEntry),
    ]);
  })();

  try {
    await seedPromise;
  } catch (err) {
    seedPromise = null;
    throw err;
  }
}

export async function getActiveUser(): Promise<UserProfile | null> {
  await ensureSeeded();
  const active = await getByKey<MetaEntry>("meta", "active_user_id");
  if (!active || typeof active.value !== "string") {
    return null;
  }
  const user = await getByKey<StoredUser>("users", active.value);
  return user ?? null;
}

export async function listLocalProfiles(): Promise<UserProfile[]> {
  await ensureSeeded();
  const users = await getAll<StoredUser>("users");
  return users.filter((u) => !u.is_companion);
}

export async function switchLocalProfile(userId: string): Promise<UserProfile | null> {
  await ensureSeeded();
  const user = await getByKey<StoredUser>("users", userId);
  if (!user) return null;
  await putItem("meta", { key: "active_user_id", value: userId } satisfies MetaEntry);
  emitDbChange();
  return user;
}

export async function createLocalProfile(input: { name: string; bio?: string }): Promise<UserProfile> {
  await ensureSeeded();
  const now = new Date().toISOString();
  const id = `local-${crypto.randomUUID()}`;
  const cleanName = input.name.trim() || "Adventurer";
  const timezone =
    typeof Intl !== "undefined"
      ? normalizeTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone)
      : "UTC";

  const newUser: StoredUser = {
    id,
    email: `${cleanName.toLowerCase().replace(/[^a-z0-9]/g, "") || "adventurer"}@local.qst`,
    name: cleanName,
    avatar: null,
    bio: input.bio?.trim() || null,
    level: 1,
    xp: 0,
    timezone,
    location_enabled: false,
    latitude: null,
    longitude: null,
    created_at: now,
    updated_at: now,
    is_companion: false,
  };

  // Seed 2 local companions as initial party friends so offline social voting works immediately
  const initialFriendships: StoredFriendship[] = [
    { id: `fs-${id}-aria-1`, user_id: id, friend_id: "companion-aria", created_at: now },
    { id: `fs-${id}-aria-2`, user_id: "companion-aria", friend_id: id, created_at: now },
    { id: `fs-${id}-kai-1`, user_id: id, friend_id: "companion-kai", created_at: now },
    { id: `fs-${id}-kai-2`, user_id: "companion-kai", friend_id: id, created_at: now },
  ];

  // Plus 1 incoming request from Nova Lin so the Requests tab has something to try
  const incomingReq: FriendRequest = {
    id: `fr-nova-${id}`,
    senderId: "companion-nova",
    receiverId: id,
    status: "pending",
    createdAt: now,
  };

  const welcomeNotif: Notification = {
    id: `notif-welcome-${id}`,
    user_id: id,
    type: "friend_request",
    actor_id: "companion-nova",
    entity_id: incomingReq.id,
    entity_type: "friend_request",
    message: "Nova Lin wants to join your local adventuring party.",
    read: false,
    created_at: now,
  };

  await Promise.all([
    putItem("users", newUser),
    putMany("friendships", initialFriendships),
    putItem("friend_requests", incomingReq),
    putItem("notifications", welcomeNotif),
    putItem("meta", { key: "active_user_id", value: id } satisfies MetaEntry),
  ]);

  emitDbChange();
  return newUser;
}

export async function signOutLocal(): Promise<void> {
  await deleteByKey("meta", "active_user_id");
  emitDbChange();
}

export async function deleteLocalAccount(): Promise<void> {
  await clearAllStores();
  seedPromise = null;
  await ensureSeeded();
  emitDbChange();
}

export async function getProfile(userId: string): Promise<UserProfile | null> {
  await ensureSeeded();
  const user = await getByKey<StoredUser>("users", userId);
  return user ?? null;
}

export async function updateProfileBio(userId: string, bio: string): Promise<void> {
  const user = await getByKey<StoredUser>("users", userId);
  if (!user) return;
  await putItem("users", {
    ...user,
    bio: bio.trim() || null,
    updated_at: new Date().toISOString(),
  });
  emitDbChange();
}

export async function updateTimezone(userId: string, timezone: string): Promise<void> {
  const user = await getByKey<StoredUser>("users", userId);
  if (!user) return;
  const normalized = normalizeTimeZone(timezone);
  if (user.timezone === normalized) return;
  await putItem("users", {
    ...user,
    timezone: normalized,
    updated_at: new Date().toISOString(),
  });
}

export async function listHobbies(): Promise<StoredHobby[]> {
  await ensureSeeded();
  const hobbies = await getAll<StoredHobby>("hobbies");
  return hobbies.sort((a, b) => a.name.localeCompare(b.name));
}

export async function addCustomHobby(
  rawName: string,
): Promise<{ ok: true; hobby: StoredHobby } | { ok: false; message: string }> {
  await ensureSeeded();
  const check = validateCustomHobbyName(rawName);
  if (!check.ok) {
    return { ok: false, message: check.message };
  }
  const all = await getAll<StoredHobby>("hobbies");
  const existing = all.find((h) => h.name.toLowerCase() === check.name.toLowerCase());
  if (existing) {
    return { ok: true, hobby: existing };
  }
  const nextId = all.reduce((max, h) => Math.max(max, h.id), 0) + 1;
  const created: StoredHobby = { id: nextId, name: check.name };
  await putItem("hobbies", created);
  emitDbChange();
  return { ok: true, hobby: created };
}

export async function getOnboardingState(userId: string) {
  await ensureSeeded();
  const [user, userHobbies, allHobbies] = await Promise.all([
    getByKey<StoredUser>("users", userId),
    getAll<StoredUserHobby>("user_hobbies"),
    getAll<StoredHobby>("hobbies"),
  ]);

  const hobbyById = new Map(allHobbies.map((h) => [h.id, h.name]));
  const mine = userHobbies.filter((uh) => uh.user_id === userId);
  const selectedHobbyIds = mine.map((m) => m.hobby_id);
  const selectedHobbyNames = mine
    .map((m) => hobbyById.get(m.hobby_id))
    .filter((name): name is string => Boolean(name));

  return {
    selectedHobbyIds,
    selectedHobbyNames,
    locationEnabled: Boolean(user?.location_enabled),
    latitude: user?.latitude ?? null,
    longitude: user?.longitude ?? null,
    complete: selectedHobbyIds.length > 0 && Boolean(user?.location_enabled),
  };
}

export async function completeOnboarding(
  userId: string,
  input: {
    hobbyIds: number[];
    customHobbies: string[];
    locationEnabled: boolean;
    latitude: number | null;
    longitude: number | null;
  },
): Promise<{ ok: boolean; error?: string }> {
  await ensureSeeded();
  const allHobbies = await getAll<StoredHobby>("hobbies");
  let nextId = allHobbies.reduce((max, h) => Math.max(max, h.id), 0) + 1;
  const resolvedIds = new Set<number>(input.hobbyIds);

  for (const rawName of input.customHobbies) {
    const check = validateCustomHobbyName(rawName);
    if (!check.ok) {
      return { ok: false, error: check.message };
    }
    const existing = allHobbies.find((h) => h.name.toLowerCase() === check.name.toLowerCase());
    if (existing) {
      resolvedIds.add(existing.id);
    } else {
      const created: StoredHobby = { id: nextId++, name: check.name };
      allHobbies.push(created);
      await putItem("hobbies", created);
      resolvedIds.add(created.id);
    }
  }

  if (resolvedIds.size === 0) {
    return { ok: false, error: "Select at least one hobby." };
  }

  const existingUserHobbies = await getAll<StoredUserHobby>("user_hobbies");
  for (const uh of existingUserHobbies) {
    if (uh.user_id === userId) {
      await deleteByKey("user_hobbies", uh.id);
    }
  }

  const newEntries: StoredUserHobby[] = [...resolvedIds].map((hobbyId) => ({
    id: `${userId}-${hobbyId}`,
    user_id: userId,
    hobby_id: hobbyId,
  }));
  await putMany("user_hobbies", newEntries);

  const user = await getByKey<StoredUser>("users", userId);
  if (user) {
    await putItem("users", {
      ...user,
      location_enabled: input.locationEnabled,
      latitude: input.latitude,
      longitude: input.longitude,
      updated_at: new Date().toISOString(),
    });
  }

  emitDbChange();
  return { ok: true };
}

export async function getFriendCount(userId: string): Promise<number> {
  const friendships = await getAll<StoredFriendship>("friendships");
  return friendships.filter((f) => f.user_id === userId).length;
}

export async function getFriends(userId: string): Promise<UserProfile[]> {
  const [friendships, users] = await Promise.all([
    getAll<StoredFriendship>("friendships"),
    getAll<StoredUser>("users"),
  ]);
  const friendIds = new Set(friendships.filter((f) => f.user_id === userId).map((f) => f.friend_id));
  return users.filter((u) => friendIds.has(u.id)).sort((a, b) => a.name.localeCompare(b.name));
}

export async function getFriendRequests(userId: string) {
  const [requests, users] = await Promise.all([
    getAll<FriendRequest>("friend_requests"),
    getAll<StoredUser>("users"),
  ]);
  const userMap = new Map(users.map((u) => [u.id, u]));

  const pending = requests.filter((r) => r.status === "pending");
  const incoming = pending
    .filter((r) => r.receiverId === userId)
    .map((r) => ({
      ...r,
      senderName: userMap.get(r.senderId)?.name ?? "Adventurer",
      senderAvatar: userMap.get(r.senderId)?.avatar ?? null,
    }));

  const outgoing = pending
    .filter((r) => r.senderId === userId)
    .map((r) => ({
      ...r,
      receiverName: userMap.get(r.receiverId)?.name ?? "Adventurer",
      receiverAvatar: userMap.get(r.receiverId)?.avatar ?? null,
    }));

  return { incoming, outgoing };
}

export async function getFriendRelationship(
  userId: string,
  otherId: string,
): Promise<{ status: FriendStatus; requestId?: string }> {
  const [friendships, requests] = await Promise.all([
    getAll<StoredFriendship>("friendships"),
    getAll<FriendRequest>("friend_requests"),
  ]);

  if (friendships.some((f) => f.user_id === userId && f.friend_id === otherId)) {
    return { status: "friends" };
  }

  const sent = requests.find(
    (r) => r.status === "pending" && r.senderId === userId && r.receiverId === otherId,
  );
  if (sent) return { status: "pending_sent", requestId: sent.id };

  const received = requests.find(
    (r) => r.status === "pending" && r.senderId === otherId && r.receiverId === userId,
  );
  if (received) return { status: "pending_received", requestId: received.id };

  return { status: "none" };
}

export async function searchUsers(userId: string, query: string): Promise<Array<UserProfile & { status: FriendStatus; requestId?: string }>> {
  const users = await getAll<StoredUser>("users");
  const q = query.trim().toLowerCase();
  const candidates = users.filter(
    (u) =>
      u.id !== userId &&
      (!q || u.name.toLowerCase().includes(q) || (u.bio ?? "").toLowerCase().includes(q)),
  );

  return Promise.all(
    candidates.map(async (u) => {
      const rel = await getFriendRelationship(userId, u.id);
      return { ...u, status: rel.status, requestId: rel.requestId };
    }),
  );
}

export async function sendFriendRequest(userId: string, targetId: string): Promise<void> {
  const target = await getByKey<StoredUser>("users", targetId);
  if (!target) return;
  const now = new Date().toISOString();

  // Local companions accept immediately so offline parties work seamlessly
  if (target.is_companion) {
    await putMany("friendships", [
      { id: `fs-${userId}-${targetId}-1`, user_id: userId, friend_id: targetId, created_at: now },
      { id: `fs-${userId}-${targetId}-2`, user_id: targetId, friend_id: userId, created_at: now },
    ]);
    await putItem("notifications", {
      id: `notif-fa-${crypto.randomUUID()}`,
      user_id: userId,
      type: "friend_accepted",
      actor_id: targetId,
      entity_id: targetId,
      entity_type: "user",
      message: `${target.name} joined your local party!`,
      read: false,
      created_at: now,
    } satisfies Notification);
    emitDbChange();
    return;
  }

  const req: FriendRequest = {
    id: `fr-${crypto.randomUUID()}`,
    senderId: userId,
    receiverId: targetId,
    status: "pending",
    createdAt: now,
  };
  await putItem("friend_requests", req);
  emitDbChange();
}

export async function acceptFriendRequest(userId: string, requestId: string): Promise<void> {
  const req = await getByKey<FriendRequest>("friend_requests", requestId);
  if (!req || req.receiverId !== userId) return;
  const now = new Date().toISOString();

  await putItem("friend_requests", { ...req, status: "accepted" });
  await putMany("friendships", [
    { id: `fs-${req.senderId}-${req.receiverId}-1`, user_id: req.senderId, friend_id: req.receiverId, created_at: now },
    { id: `fs-${req.senderId}-${req.receiverId}-2`, user_id: req.receiverId, friend_id: req.senderId, created_at: now },
  ]);
  emitDbChange();
}

export async function rejectFriendRequest(userId: string, requestId: string): Promise<void> {
  const req = await getByKey<FriendRequest>("friend_requests", requestId);
  if (!req || req.receiverId !== userId) return;
  await putItem("friend_requests", { ...req, status: "rejected" });
  emitDbChange();
}

export async function cancelFriendRequest(userId: string, requestId: string): Promise<void> {
  const req = await getByKey<FriendRequest>("friend_requests", requestId);
  if (!req || req.senderId !== userId) return;
  await deleteByKey("friend_requests", requestId);
  emitDbChange();
}

export async function removeFriend(userId: string, friendId: string): Promise<void> {
  const friendships = await getAll<StoredFriendship>("friendships");
  for (const f of friendships) {
    if (
      (f.user_id === userId && f.friend_id === friendId) ||
      (f.user_id === friendId && f.friend_id === userId)
    ) {
      await deleteByKey("friendships", f.id);
    }
  }
  emitDbChange();
}

export type DiscoveryAssignment = {
  id: string;
  quest_id: string;
  status: QuestStatus;
  quests: StoredQuest;
};

export async function getDiscoveryQuest(userId: string): Promise<{
  assignments: DiscoveryAssignment[];
  model: string;
}> {
  await ensureSeeded();
  const [user, userQuests, quests, onboarding] = await Promise.all([
    getByKey<StoredUser>("users", userId),
    getAll<StoredUserQuest>("user_quests"),
    getAll<StoredQuest>("quests"),
    getOnboardingState(userId),
  ]);

  const questMap = new Map(quests.map((q) => [q.id, q]));
  const mine = userQuests.filter((uq) => uq.user_id === userId);
  const existingSuggested = mine
    .filter((uq) => uq.status === "generated")
    .map((uq) => ({ id: uq.id, quest_id: uq.quest_id, status: uq.status, quests: questMap.get(uq.quest_id)! }))
    .filter((a) => Boolean(a.quests));

  if (existingSuggested.length > 0) {
    return { assignments: existingSuggested, model: "local-cache" };
  }

  const context: QuestContext = {
    hobbies: onboarding.selectedHobbyNames,
    location: { latitude: onboarding.latitude, longitude: onboarding.longitude },
    level: user?.level ?? 1,
    previousQuestTitles: mine.map((uq) => questMap.get(uq.quest_id)?.title ?? "").filter(Boolean),
    completedQuests: mine
      .filter((uq) => uq.status === "completed")
      .map((uq) => questMap.get(uq.quest_id)?.title ?? "")
      .filter(Boolean),
    rejectedQuests: mine
      .filter((uq) => uq.status === "rejected")
      .map((uq) => questMap.get(uq.quest_id)?.title ?? "")
      .filter(Boolean),
  };

  const generated = await generateQuest(context);
  const now = new Date().toISOString();
  const newQuests: StoredQuest[] = [];
  const newAssignments: StoredUserQuest[] = [];
  const assignments: DiscoveryAssignment[] = [];

  for (const def of generated.quests) {
    const qId = `q-${crypto.randomUUID()}`;
    const uqId = `uq-${crypto.randomUUID()}`;
    const q: StoredQuest = { id: qId, ...def, created_at: now };
    const uq: StoredUserQuest = {
      id: uqId,
      user_id: userId,
      quest_id: qId,
      status: "generated",
      accepted_at: null,
      completed_at: null,
      created_at: now,
    };
    newQuests.push(q);
    newAssignments.push(uq);
    assignments.push({ id: uqId, quest_id: qId, status: "generated", quests: q });
  }

  await Promise.all([putMany("quests", newQuests), putMany("user_quests", newAssignments)]);
  emitDbChange();
  return { assignments, model: generated.model };
}

export async function swipeQuest(
  userId: string,
  userQuestId: string,
  action: "accept" | "reject",
): Promise<void> {
  const uq = await getByKey<StoredUserQuest>("user_quests", userQuestId);
  if (!uq || uq.user_id !== userId) return;
  const now = new Date().toISOString();
  await putItem("user_quests", {
    ...uq,
    status: action === "accept" ? "accepted" : "rejected",
    accepted_at: action === "accept" ? now : null,
  });
  emitDbChange();
}

export async function expireOverdueQuests(userId: string): Promise<void> {
  const userQuests = await getAll<StoredUserQuest>("user_quests");
  const cutoff = Date.now() - QUEST_ACCEPT_DEADLINE_HOURS * 3600 * 1000;
  let changed = false;

  for (const uq of userQuests) {
    if (uq.user_id === userId && uq.status === "accepted" && uq.accepted_at) {
      if (new Date(uq.accepted_at).getTime() < cutoff) {
        await putItem("user_quests", { ...uq, status: "incomplete" });
        changed = true;
      }
    }
  }
  if (changed) emitDbChange();
}

export async function listUserQuests(userId: string) {
  await expireOverdueQuests(userId);
  const [userQuests, quests] = await Promise.all([
    getAll<StoredUserQuest>("user_quests"),
    getAll<StoredQuest>("quests"),
  ]);
  const questMap = new Map(quests.map((q) => [q.id, q]));

  return userQuests
    .filter((uq) => uq.user_id === userId && uq.status !== "generated" && uq.status !== "rejected")
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .map((uq) => ({
      id: uq.id,
      status: uq.status,
      accepted_at: uq.accepted_at,
      completed_at: uq.completed_at,
      quests: questMap.get(uq.quest_id)!,
    }))
    .filter((row) => Boolean(row.quests));
}

export async function abandonQuest(userId: string, userQuestId: string): Promise<void> {
  const uq = await getByKey<StoredUserQuest>("user_quests", userQuestId);
  if (!uq || uq.user_id !== userId) return;
  await deleteByKey("user_quests", userQuestId);
  emitDbChange();
}

async function awardQuestCompletion(post: StoredPost): Promise<void> {
  const [uq, quest, user, existingUserBadges, allBadges] = await Promise.all([
    getByKey<StoredUserQuest>("user_quests", post.user_quest_id),
    getByKey<StoredQuest>("quests", post.quest_id),
    getByKey<StoredUser>("users", post.user_id),
    getAll<StoredUserBadge>("user_badges"),
    getAll<StoredBadge>("badges"),
  ]);

  if (!uq || !quest || !user || uq.status === "completed") return;

  const now = new Date().toISOString();
  await putItem("user_quests", { ...uq, status: "completed", completed_at: now });

  const oldLevel = user.level;
  const newXp = user.xp + quest.xp_reward;
  const newLevel = levelFromXp(newXp);

  await putItem("users", {
    ...user,
    xp: newXp,
    level: newLevel,
    updated_at: now,
  });

  // Award quest badge if any
  const userBadgeIds = new Set(
    existingUserBadges.filter((ub) => ub.user_id === user.id).map((ub) => ub.badge_id),
  );
  const badgeNames = allBadges.filter((b) => userBadgeIds.has(b.id)).map((b) => b.name);

  const toAward = quest.badge_reward
    ? [quest.badge_reward]
    : await recommendBadges({
        questTitle: quest.title,
        category: quest.category,
        level: newLevel,
        existingBadges: badgeNames,
      });

  for (const badgeName of toAward.slice(0, 1)) {
    let badge = allBadges.find((b) => b.name.toLowerCase() === badgeName.toLowerCase());
    if (!badge) {
      badge = { id: `badge-${crypto.randomUUID()}`, name: badgeName, icon: "🏅" };
      await putItem("badges", badge);
    }
    if (!userBadgeIds.has(badge.id)) {
      await putItem("user_badges", {
        id: `ub-${crypto.randomUUID()}`,
        user_id: user.id,
        badge_id: badge.id,
        earned_at: now,
      } satisfies StoredUserBadge);
      await putItem("notifications", {
        id: `notif-badge-${crypto.randomUUID()}`,
        user_id: user.id,
        type: "approval",
        actor_id: null,
        entity_id: badge.id,
        entity_type: "badge",
        message: `Badge unlocked: ${badge.name}!`,
        read: false,
        created_at: now,
      } satisfies Notification);
    }
  }

  await putItem("notifications", {
    id: `notif-xp-${crypto.randomUUID()}`,
    user_id: user.id,
    type: "approval",
    actor_id: null,
    entity_id: post.id,
    entity_type: "post",
    message: `+${quest.xp_reward} XP awarded for "${quest.title}"!`,
    read: false,
    created_at: now,
  } satisfies Notification);

  if (newLevel > oldLevel) {
    const def = getLevelDefinition(newLevel);
    await putItem("notifications", {
      id: `notif-lvl-${crypto.randomUUID()}`,
      user_id: user.id,
      type: "level_up",
      actor_id: null,
      entity_id: String(newLevel),
      entity_type: "level",
      message: `Level ${newLevel} reached! You are now ${def?.displayName ?? titleForLevel(newLevel)}.`,
      read: false,
      created_at: now,
    } satisfies Notification);
  }
}

export async function submitQuestProof(
  userId: string,
  userQuestId: string,
  input: { caption: string; imageDataUrl: string },
): Promise<void> {
  const uq = await getByKey<StoredUserQuest>("user_quests", userQuestId);
  if (!uq || uq.user_id !== userId) return;

  const now = new Date().toISOString();
  const post: StoredPost = {
    id: `post-${crypto.randomUUID()}`,
    user_id: userId,
    quest_id: uq.quest_id,
    user_quest_id: uq.id,
    caption: input.caption.trim() || "Quest completed!",
    image_url: input.imageDataUrl,
    created_at: now,
    edited_at: null,
    edit_count: 0,
  };

  await Promise.all([
    putItem("posts", post),
    putItem("user_quests", { ...uq, status: "pending_approval" }),
  ]);
  emitDbChange();

  // Trigger automatic local companion verification after a short realistic delay
  if (typeof window !== "undefined") {
    setTimeout(() => {
      void runLocalCompanionReview(userId, post.id);
    }, 1200);
  }
}

export async function runLocalCompanionReview(userId: string, postId: string): Promise<void> {
  const [post, friends, votes] = await Promise.all([
    getByKey<StoredPost>("posts", postId),
    getFriends(userId),
    getAll<StoredPostVote>("post_votes"),
  ]);
  if (!post || post.user_id !== userId) return;

  const companions = friends.filter((f) => (f as StoredUser).is_companion);
  if (companions.length === 0) return;

  const now = new Date().toISOString();
  const existingVotes = votes.filter((v) => v.post_id === postId);
  const votedIds = new Set(existingVotes.map((v) => v.user_id));

  for (const companion of companions) {
    if (!votedIds.has(companion.id)) {
      await putItem("post_votes", {
        id: `vote-${postId}-${companion.id}`,
        post_id: postId,
        user_id: companion.id,
        vote: true,
        created_at: now,
      } satisfies StoredPostVote);
    }
  }

  const updatedVotes = (await getAll<StoredPostVote>("post_votes")).filter((v) => v.post_id === postId);
  const tally = tallyFriendVotes(updatedVotes, post.user_id);
  if (meetsApprovalThreshold(tally.approved, friends.length)) {
    await awardQuestCompletion(post);
  }
  emitDbChange();
}

export async function getFeed(userId: string): Promise<FeedPost[]> {
  await ensureSeeded();
  const [posts, users, quests, votes, friends] = await Promise.all([
    getAll<StoredPost>("posts"),
    getAll<StoredUser>("users"),
    getAll<StoredQuest>("quests"),
    getAll<StoredPostVote>("post_votes"),
    getFriends(userId),
  ]);

  const friendIds = new Set(friends.map((f) => f.id));
  const userMap = new Map(users.map((u) => [u.id, u]));
  const questMap = new Map(quests.map((q) => [q.id, q]));

  return posts
    .filter((p) => p.user_id === userId || friendIds.has(p.user_id))
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .map((p) => {
      const postVotes = votes.filter((v) => v.post_id === p.id);
      const tally = tallyFriendVotes(postVotes, p.user_id);
      const myVote = postVotes.find((v) => v.user_id === userId);
      const owner = userMap.get(p.user_id);
      const quest = questMap.get(p.quest_id);
      const friendsTotal = p.user_id === userId ? friends.length : Math.max(friends.length, tally.total);
      const approvalPercent = Math.round(percentFromVotes(tally.approved, friendsTotal));

      return {
        id: p.id,
        caption: p.caption,
        image_url: p.image_url,
        created_at: p.created_at,
        edited_at: p.edited_at,
        edit_count: p.edit_count,
        user_id: p.user_id,
        quest_id: p.quest_id,
        users: owner ? { id: owner.id, name: owner.name, avatar: owner.avatar } : null,
        quests: quest
          ? {
              id: quest.id,
              title: quest.title,
              difficulty: quest.difficulty,
              xp_reward: quest.xp_reward,
              category: quest.category,
            }
          : null,
        approvalsCount: tally.approved,
        friendsTotal,
        approvalPercent,
        votedByUser: myVote ? myVote.vote : null,
      };
    });
}

export async function voteOnPost(userId: string, postId: string, vote: boolean): Promise<void> {
  const post = await getByKey<StoredPost>("posts", postId);
  if (!post || post.user_id === userId) return;

  await putItem("post_votes", {
    id: `vote-${postId}-${userId}`,
    post_id: postId,
    user_id: userId,
    vote,
    created_at: new Date().toISOString(),
  } satisfies StoredPostVote);
  emitDbChange();
}

export async function editPostCaption(userId: string, postId: string, caption: string): Promise<void> {
  const post = await getByKey<StoredPost>("posts", postId);
  if (!post || post.user_id !== userId) return;
  await putItem("posts", {
    ...post,
    caption: caption.trim(),
    edited_at: new Date().toISOString(),
    edit_count: post.edit_count + 1,
  });
  emitDbChange();
}

export async function updatePostImage(userId: string, postId: string, imageUrl: string): Promise<void> {
  const post = await getByKey<StoredPost>("posts", postId);
  if (!post || post.user_id !== userId) return;
  await putItem("posts", {
    ...post,
    image_url: imageUrl,
    edited_at: new Date().toISOString(),
    edit_count: post.edit_count + 1,
  });
  emitDbChange();
}

export async function deletePost(userId: string, postId: string): Promise<void> {
  const post = await getByKey<StoredPost>("posts", postId);
  if (!post || post.user_id !== userId) return;
  await deleteByKey("posts", postId);
  emitDbChange();
}

export async function getProfileSummary(userId: string): Promise<ProfileSummary> {
  await ensureSeeded();
  const [profile, userBadges, badges, userQuests, quests, posts, friendsCount] = await Promise.all([
    getByKey<StoredUser>("users", userId),
    getAll<StoredUserBadge>("user_badges"),
    getAll<StoredBadge>("badges"),
    getAll<StoredUserQuest>("user_quests"),
    getAll<StoredQuest>("quests"),
    getAll<StoredPost>("posts"),
    getFriendCount(userId),
  ]);

  const badgeMap = new Map(badges.map((b) => [b.id, b]));
  const questMap = new Map(quests.map((q) => [q.id, q]));

  return {
    profile: profile ?? null,
    badges: userBadges
      .filter((ub) => ub.user_id === userId)
      .map((ub) => badgeMap.get(ub.badge_id))
      .filter((b): b is StoredBadge => Boolean(b)),
    completedQuests: userQuests
      .filter((uq) => uq.user_id === userId && uq.status === "completed")
      .map((uq) => ({ id: uq.id, quests: (questMap.get(uq.quest_id) as Record<string, unknown>) ?? null })),
    posts: posts
      .filter((p) => p.user_id === userId)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()),
    friendsCount,
  };
}

export async function getFriendLeaderboard(userId: string): Promise<LeaderboardEntry[]> {
  const [me, friends, userQuests, votes] = await Promise.all([
    getByKey<StoredUser>("users", userId),
    getFriends(userId),
    getAll<StoredUserQuest>("user_quests"),
    getAll<StoredPostVote>("post_votes"),
  ]);

  const party = me ? [me, ...friends] : friends;
  const entries = party.map((member) => ({
    userId: member.id,
    name: member.name,
    avatar: member.avatar,
    level: member.level,
    xp: member.xp,
    completedCount: userQuests.filter((uq) => uq.user_id === member.id && uq.status === "completed").length,
    approvalsGiven: votes.filter((v) => v.user_id === member.id && v.vote).length,
    rank: 1,
  }));

  entries.sort((a, b) => b.xp - a.xp || b.completedCount - a.completedCount);
  return entries.map((e, i) => ({ ...e, rank: i + 1 }));
}

export async function getNotifications(userId: string): Promise<Notification[]> {
  const [notifs, users] = await Promise.all([
    getAll<Notification>("notifications"),
    getAll<StoredUser>("users"),
  ]);
  const userMap = new Map(users.map((u) => [u.id, u]));

  return notifs
    .filter((n) => n.user_id === userId)
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .slice(0, 30)
    .map((n) => {
      const actor = n.actor_id ? userMap.get(n.actor_id) : null;
      return {
        ...n,
        actor: actor ? { id: actor.id, name: actor.name, avatar: actor.avatar } : null,
      };
    });
}

export async function getUnreadNotificationCount(userId: string): Promise<number> {
  const notifs = await getAll<Notification>("notifications");
  return notifs.filter((n) => n.user_id === userId && !n.read).length;
}

export async function markNotificationsRead(userId: string): Promise<void> {
  const notifs = await getAll<Notification>("notifications");
  for (const n of notifs) {
    if (n.user_id === userId && !n.read) {
      await putItem("notifications", { ...n, read: true });
    }
  }
  emitDbChange();
}

export async function getPendingLevelUp(userId: string): Promise<LevelUpCelebration | null> {
  const notifs = await getAll<Notification>("notifications");
  const lvlNotif = notifs
    .filter((n) => n.user_id === userId && n.type === "level_up" && !n.read)
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())[0];

  if (!lvlNotif) return null;
  const level = Number(lvlNotif.entity_id) || parseLevelFromNotificationMessage(lvlNotif.message);
  if (!level) return null;
  const def = getLevelDefinition(level);
  if (!def) return null;

  return {
    notificationId: lvlNotif.id,
    level: def.level,
    previousLevel: Math.max(1, def.level - 1),
    title: def.title,
    rank: def.rank,
    rarity: def.rarity,
    displayName: def.displayName,
  };
}

export async function dismissLevelUp(userId: string, notificationId: string): Promise<void> {
  const notif = await getByKey<Notification>("notifications", notificationId);
  if (!notif || notif.user_id !== userId) return;
  await putItem("notifications", { ...notif, read: true });
  emitDbChange();
}

export async function getMonthlyQuestCalendar(
  userId: string,
  options?: { month?: string; day?: string },
): Promise<MonthlyQuestCalendar> {
  const [user, userQuests, quests] = await Promise.all([
    getByKey<StoredUser>("users", userId),
    getAll<StoredUserQuest>("user_quests"),
    getAll<StoredQuest>("quests"),
  ]);

  const timeZone = normalizeTimeZone(user?.timezone);
  const now = new Date();
  const today = localDateKey(timeZone, now);
  const month = normalizeMonthKey(options?.month, timeZone, now);
  const { previousMonth, nextMonth } = localMonthRange(timeZone, month);
  const selectedDay = options?.day && isDateKey(options.day) ? options.day : today;

  const questMap = new Map(quests.map((q) => [q.id, q]));
  const completedByDate = new Map<string, CalendarQuestCompletion[]>();

  for (const uq of userQuests) {
    if (uq.user_id !== userId || uq.status !== "completed" || !uq.completed_at) continue;
    const quest = questMap.get(uq.quest_id);
    if (!quest) continue;
    const key = localDateKey(timeZone, new Date(uq.completed_at));
    const list = completedByDate.get(key) ?? [];
    list.push({
      id: uq.id,
      userQuestId: uq.id,
      questId: quest.id,
      title: quest.title,
      category: quest.category,
      difficulty: quest.difficulty,
      xpReward: quest.xp_reward,
      completedAt: uq.completed_at,
    });
    completedByDate.set(key, list);
  }

  const keys = monthCalendarDateKeys(month);
  let totalCompleted = 0;
  const days: CalendarDaySummary[] = keys.map((date) => {
    const dayQuests = completedByDate.get(date) ?? [];
    const inCurrentMonth = date.startsWith(`${month}-`);
    if (inCurrentMonth) totalCompleted += dayQuests.length;
    return {
      date,
      day: Number(date.slice(8, 10)),
      inCurrentMonth,
      isToday: date === today,
      isSelected: date === selectedDay,
      count: dayQuests.length,
      quests: dayQuests,
    };
  });

  return {
    month,
    monthLabel: formatMonthLabel(month),
    timeZone,
    today,
    selectedDay,
    previousMonth,
    nextMonth,
    totalCompleted,
    days,
  };
}
