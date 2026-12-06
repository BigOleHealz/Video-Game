import postgres from 'postgres';
import { isRole, type Role } from '@game/shared';
import { FEATURE_AUTO_MIGRATION, FEATURE_BOARD_MIGRATION, FEATURE_INBOX_MIGRATION, FEATURE_PLEDGES_MIGRATION, FEATURE_PREVIEW_MIGRATION, FEATURE_REQUESTS_MIGRATION, PostgresFeatureRequestStore } from '../feature-requests/postgres';
import type { FeatureRequestStore } from '../feature-requests/store';
import { EMPTY_PROGRESS, type Account, type BefriendResult, type BlockedAccount, type FriendLink, type Progress, type Store } from './store';

/**
 * Schema changes, oldest first. Each runs once, in a transaction, recorded in `game_migrations`. Append only: never
 * edit one that has shipped. Row-level security is on with no policies: only the tables' owner (the server's own
 * connection) can read or write them, even if the database is ever put behind an API.
 */
export const MIGRATIONS: readonly string[] = [
  `create table accounts (
     id uuid primary key default gen_random_uuid(),
     google_sub text not null unique,
     username text,
     username_changed_at timestamptz,
     role text not null default 'player' check (role in ('player', 'tester', 'admin', 'owner')),
     free_requests_per_month integer,
     created_at timestamptz not null default now()
   );
   create unique index accounts_username_lower on accounts (lower(username));
   create table progress (
     account_id uuid primary key references accounts (id) on delete cascade,
     cash bigint not null default 0 check (cash >= 0),
     kills integer not null default 0,
     deaths integer not null default 0,
     seconds_played integer not null default 0,
     unlocks text[] not null default '{}',
     version integer not null default 0,
     updated_at timestamptz not null default now()
   );
   create table role_audit (
     id bigserial primary key,
     by_account text not null,
     account uuid not null,
     from_role text not null,
     to_role text not null,
     at timestamptz not null default now()
   );
   alter table accounts enable row level security;
   alter table progress enable row level security;
   alter table role_audit enable row level security;`,
  // O3: friends. One row per pair, whoever asked first; accepted_at is set once the other accepts.
  `create table friend_links (
     from_account uuid not null references accounts (id) on delete cascade,
     to_account uuid not null references accounts (id) on delete cascade,
     created_at timestamptz not null default now(),
     accepted_at timestamptz,
     primary key (from_account, to_account),
     check (from_account <> to_account)
   );
   create unique index friend_links_pair on friend_links (least(from_account, to_account), greatest(from_account, to_account));
   create index friend_links_to on friend_links (to_account);
   create table blocks (
     account uuid not null references accounts (id) on delete cascade,
     blocked uuid not null references accounts (id) on delete cascade,
     created_at timestamptz not null default now(),
     primary key (account, blocked)
   );
   alter table friend_links enable row level security;
   alter table blocks enable row level security;`,
  // O5: player feature requests (docs/FEATURE-REQUESTS.md).
  FEATURE_REQUESTS_MIGRATION,
  // Character customization: the look, as 16 hex characters (shared/look.ts).
  `alter table progress add column look text`,
  // Sign out everywhere: session tokens issued before this are refused.
  `alter table accounts add column sessions_valid_after timestamptz`,
  // O5 Part 2: the public board, votes and reports (docs/FEATURE-REQUESTS.md, FR6).
  FEATURE_BOARD_MIGRATION,
  // O5 Part 2: the automatic build queue, funding and owner toggles (FR7).
  FEATURE_AUTO_MIGRATION,
  // O5 Part 2: the in-game inbox (FR8).
  FEATURE_INBOX_MIGRATION,
  // O5 Part 2: the shared preview and players' thumbs on it (FR9).
  FEATURE_PREVIEW_MIGRATION,
  // O5 Part 2: pledges toward a request's price, charged at ship (FR10).
  FEATURE_PLEDGES_MIGRATION,
];

interface AccountRow {
  id: string;
  google_sub: string;
  username: string | null;
  username_changed_at: Date | null;
  role: string;
  free_requests_per_month: number | null;
  created_at: Date;
  sessions_valid_after: Date | null;
}

const toAccount = (row: AccountRow): Account => ({
  id: row.id,
  googleSub: row.google_sub,
  username: row.username,
  usernameChangedAt: row.username_changed_at ? row.username_changed_at.getTime() : null,
  role: isRole(row.role) ? row.role : 'player',
  freeRequestsPerMonth: row.free_requests_per_month,
  createdAt: row.created_at.getTime(),
  sessionsValidAfter: row.sessions_valid_after ? row.sessions_valid_after.getTime() : null,
});

/** A Postgres error code for a unique-index clash. */
const UNIQUE_VIOLATION = '23505';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The store over Postgres (Render Postgres in production: DATABASE_URL, the internal connection string). Never called from the
 * tick: joins, leaves, the HTTP API and the write-behind saver call it.
 */
export class PostgresStore implements Store {
  private readonly requests: PostgresFeatureRequestStore;

  private constructor(private readonly sql: postgres.Sql) {
    this.requests = new PostgresFeatureRequestStore(sql);
  }

  featureRequests(): FeatureRequestStore {
    return this.requests;
  }

  /** Connects and brings the schema up to date. */
  static async connect(url: string): Promise<PostgresStore> {
    // Render's internal URL (a bare host on its private network) and local databases take plain connections; anything
    // reached over the internet (Render's external URL, which ends in .render.com, or another provider) needs TLS.
    // `sslmode=` in the URL wins either way.
    const host = (() => { try { return new URL(url).hostname; } catch { return ''; } })();
    const ssl = /sslmode=/.test(url) ? undefined : host.includes('.') && host !== '127.0.0.1' ? 'require' : false;
    const sql = postgres(url, { max: 4, idle_timeout: 60, connect_timeout: 10, ...(ssl === undefined ? {} : { ssl }), onnotice: () => {} });
    const store = new PostgresStore(sql);
    await store.migrate();
    return store;
  }

  private async migrate(): Promise<void> {
    await this.sql`create table if not exists game_migrations (version integer primary key, applied_at timestamptz not null default now())`;
    await this.sql.begin(async (tx) => {
      // One server migrates at a time (two instances booting together during a deploy).
      await tx`select pg_advisory_xact_lock(7224001)`;
      const done = new Set((await tx<{ version: number }[]>`select version from game_migrations`).map((r) => r.version));
      for (let i = 0; i < MIGRATIONS.length; i++) {
        if (done.has(i + 1)) continue;
        await tx.unsafe(MIGRATIONS[i]!);
        await tx`insert into game_migrations (version) values (${i + 1})`;
      }
    });
  }

  async account(id: string): Promise<Account | null> {
    if (!UUID.test(id)) return null;
    const [row] = await this.sql<AccountRow[]>`select * from accounts where id = ${id}`;
    return row ? toAccount(row) : null;
  }

  async accountForGoogle(sub: string, now: number): Promise<Account> {
    const [row] = await this.sql<AccountRow[]>`
      insert into accounts (google_sub, created_at) values (${sub}, ${new Date(now)})
      on conflict (google_sub) do update set google_sub = excluded.google_sub
      returning *`;
    return toAccount(row!);
  }

  async accountByUsername(username: string): Promise<Account | null> {
    const [row] = await this.sql<AccountRow[]>`select * from accounts where lower(username) = lower(${username})`;
    return row ? toAccount(row) : null;
  }

  async setUsername(id: string, username: string, now: number): Promise<'ok' | 'taken'> {
    try {
      const rows = await this.sql`update accounts set username = ${username}, username_changed_at = ${new Date(now)} where id = ${id}`;
      if (rows.count === 0) throw new Error('no such account');
      return 'ok';
    } catch (error) {
      if ((error as { code?: string }).code === UNIQUE_VIOLATION) return 'taken';
      throw error;
    }
  }

  async setRole(id: string, role: Role, by: string, now: number): Promise<void> {
    await this.sql.begin(async (tx) => {
      const [row] = await tx<{ role: string }[]>`select role from accounts where id = ${id} for update`;
      if (!row || row.role === role) return;
      await tx`update accounts set role = ${role} where id = ${id}`;
      await tx`insert into role_audit (by_account, account, from_role, to_role, at) values (${by}, ${id}, ${row.role}, ${role}, ${new Date(now)})`;
    });
  }

  async progress(id: string): Promise<Progress> {
    const [row] = await this.sql<{ cash: string; kills: number; deaths: number; seconds_played: number; unlocks: string[]; look: string | null; version: number }[]>`
      select cash, kills, deaths, seconds_played, unlocks, look, version from progress where account_id = ${id}`;
    if (!row) return { ...EMPTY_PROGRESS, unlocks: [] };
    return { cash: Number(row.cash), kills: row.kills, deaths: row.deaths, secondsPlayed: row.seconds_played, unlocks: row.unlocks, ...(row.look ? { look: row.look } : {}), version: row.version };
  }

  async saveProgress(id: string, p: Progress, now: number): Promise<number | null> {
    const unlocks = [...p.unlocks].sort();
    const at = new Date(now);
    const cash = Math.max(0, Math.floor(p.cash));
    const look = p.look ?? null;
    if (p.version === 0) {
      // The first save makes the row; a clash means another session saved first.
      const rows = await this.sql<{ version: number }[]>`
        insert into progress (account_id, cash, kills, deaths, seconds_played, unlocks, look, version, updated_at)
        select ${id}, ${cash}, ${p.kills}, ${p.deaths}, ${p.secondsPlayed}, ${unlocks}, ${look}, 1, ${at}
        where exists (select 1 from accounts where id = ${id})
        on conflict (account_id) do nothing
        returning version`;
      return rows[0]?.version ?? null;
    }
    const rows = await this.sql<{ version: number }[]>`
      update progress set cash = ${cash}, kills = ${p.kills}, deaths = ${p.deaths}, seconds_played = ${p.secondsPlayed},
        unlocks = ${unlocks}, look = ${look}, version = version + 1, updated_at = ${at}
      where account_id = ${id} and version = ${p.version}
      returning version`;
    return rows[0]?.version ?? null;
  }

  async activePlayers(since: number, minSeconds: number, createdBefore: number): Promise<number> {
    const [row] = await this.sql<{ n: number }[]>`
      select count(*)::int as n from progress p join accounts a on a.id = p.account_id
      where p.updated_at >= ${new Date(since)} and p.seconds_played >= ${minSeconds} and a.created_at <= ${new Date(createdBefore)}`;
    return row?.n ?? 0;
  }

  async endSessions(id: string, at: number): Promise<void> {
    if (!UUID.test(id)) return;
    await this.sql`update accounts set sessions_valid_after = ${new Date(at)} where id = ${id}`;
  }

  async deleteAccount(id: string): Promise<void> {
    if (!UUID.test(id)) return;
    await this.sql.begin(async (tx) => {
      // Its votes go with it (cascade); the cached counts on what it voted for are recounted.
      const voted = (await tx<{ request_id: string }[]>`select request_id from feature_votes where account_id = ${id}`).map((r) => r.request_id);
      // Pledges not yet charged are released, never charged (the link goes with the account: on delete set null).
      await tx`update feature_pledges set status = 'released', updated_at = now() where account_id = ${id} and status in ('setup', 'active', 'failed')`;
      await tx`delete from accounts where id = ${id}`;
      if (voted.length) await tx`update feature_requests f set vote_count = (select count(*) from feature_votes v where v.request_id = f.id and v.voided_at is null) where f.id = any(${voted}::uuid[])`;
    });
  }

  async friendLinks(id: string): Promise<FriendLink[]> {
    if (!UUID.test(id)) return [];
    const rows = await this.sql<{ other: string; username: string | null; outgoing: boolean; created_at: Date; accepted_at: Date | null }[]>`
      select case when l.from_account = ${id} then l.to_account else l.from_account end as other, a.username,
        l.from_account = ${id} as outgoing, l.created_at, l.accepted_at
      from friend_links l
      join accounts a on a.id = case when l.from_account = ${id} then l.to_account else l.from_account end
      where l.from_account = ${id} or l.to_account = ${id}`;
    return rows.map((r) => ({
      account: r.other,
      username: r.username,
      state: r.accepted_at ? 'friends' : r.outgoing ? 'outgoing' : 'incoming',
      at: (r.accepted_at ?? r.created_at).getTime(),
    }));
  }

  async befriend(from: string, to: string, now: number): Promise<BefriendResult> {
    if (from === to || !UUID.test(from) || !UUID.test(to)) throw new Error('no such account');
    const at = new Date(now);
    // Their request to us, if any, becomes the friendship.
    const accept = () => this.sql`update friend_links set accepted_at = ${at} where from_account = ${to} and to_account = ${from} and accepted_at is null`;
    if ((await accept()).count > 0) return 'friends';
    // Any clash (our own row, or theirs on the pair index) inserts nothing.
    const rows = await this.sql`insert into friend_links (from_account, to_account, created_at) values (${from}, ${to}, ${at}) on conflict do nothing returning 1`;
    if (rows.length > 0) return 'requested';
    // They may have asked us in the same moment: accept theirs.
    return (await accept()).count > 0 ? 'friends' : 'already';
  }

  async unfriend(a: string, b: string): Promise<void> {
    if (!UUID.test(a) || !UUID.test(b)) return;
    await this.sql`delete from friend_links where (from_account = ${a} and to_account = ${b}) or (from_account = ${b} and to_account = ${a})`;
  }

  async block(by: string, target: string, now: number): Promise<void> {
    if (by === target || !UUID.test(by) || !UUID.test(target)) return;
    await this.sql.begin(async (tx) => {
      await tx`delete from friend_links where (from_account = ${by} and to_account = ${target}) or (from_account = ${target} and to_account = ${by})`;
      await tx`insert into blocks (account, blocked, created_at) select ${by}, ${target}, ${new Date(now)} where exists (select 1 from accounts where id = ${target}) on conflict do nothing`;
    });
  }

  async unblock(by: string, target: string): Promise<void> {
    if (!UUID.test(by) || !UUID.test(target)) return;
    await this.sql`delete from blocks where account = ${by} and blocked = ${target}`;
  }

  async blocked(id: string): Promise<BlockedAccount[]> {
    if (!UUID.test(id)) return [];
    const rows = await this.sql<{ blocked: string; username: string | null }[]>`
      select b.blocked, a.username from blocks b join accounts a on a.id = b.blocked where b.account = ${id} order by b.created_at`;
    return rows.map((r) => ({ account: r.blocked, username: r.username }));
  }

  async blockedEither(a: string, b: string): Promise<boolean> {
    if (!UUID.test(a) || !UUID.test(b)) return false;
    const rows = await this.sql`select 1 from blocks where (account = ${a} and blocked = ${b}) or (account = ${b} and blocked = ${a}) limit 1`;
    return rows.length > 0;
  }

  async close(): Promise<void> {
    await this.sql.end({ timeout: 5 });
  }
}
