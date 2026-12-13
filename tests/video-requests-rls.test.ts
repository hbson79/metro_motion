import { beforeAll, afterAll, it, expect } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';

let db: PGlite;
const admin = '00000000-0000-0000-0000-000000000001';
const regular = '00000000-0000-0000-0000-000000000002';
let existing: unknown[];
let videoId: string;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated;
    alter default privileges in schema public grant all on tables to anon,authenticated;
    create schema auth; create schema storage;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
    $$;
    grant usage on schema auth,storage to anon,authenticated;
    grant execute on function auth.uid() to anon,authenticated;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(id uuid default gen_random_uuid() primary key,bucket_id text,name text);
    alter table storage.objects enable row level security;
    grant select,insert,update,delete on storage.objects to anon,authenticated;
    insert into auth.users values ('${admin}'),('${regular}');
  `);
  for (const file of [
    '001_initial.sql',
    '002_categories.sql',
    '003_document_images.sql',
    '004_slides.sql',
  ])
    await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'));
  videoId = (
    await db.query<{ id: string }>(`
      insert into videos(title,category,storage_path,original_name,mime_type,size_bytes,published)
        values('기존 영상','도시','existing.mp4','existing.mp4','video/mp4',10,true) returning id`)
  ).rows[0].id;
  await db.exec(`
    insert into admin_users(user_id) values('${admin}');
    insert into slides(title,category,storage_path,original_name,mime_type,size_bytes,published)
      values('기존 슬라이드','도시','existing.html','existing.html','text/html',10,true);
    insert into storage.objects(bucket_id,name) values
      ('metro-videos','existing.mp4'),('metro-slides','existing.html');
  `);
  existing = await snapshot();
  await db.exec(readFileSync('supabase/migrations/005_video_requests.sql', 'utf8'));
  // Stand-in for the server route (service role bypasses RLS in Supabase).
  await db.exec(`
    insert into video_requests(id,requester,note,photo_paths) values
      ('10000000-0000-0000-0000-000000000001','홍길동','메모',
       array['10000000-0000-0000-0000-000000000001/1.jpg']);
    insert into storage.objects(bucket_id,name) values
      ('metro-requests','10000000-0000-0000-0000-000000000001/1.jpg');
  `);
}, 20000);

afterAll(async () => {
  await db?.close();
});

async function as(role: string, id = '') {
  await db.exec(`reset role;set request.jwt.claim.sub='${id}';set role ${role};`);
}

async function snapshot() {
  const rows = [];
  for (const table of [
    'videos',
    'documents',
    'slides',
    'categories',
    'admin_users',
    'storage.buckets',
    'storage.objects',
  ])
    rows.push((await db.query(`select * from ${table} order by 1`)).rows);
  rows.push(
    (
      await db.query(
        `select tablename,policyname,cmd,roles,qual,with_check from pg_policies order by 1,2`,
      )
    ).rows,
  );
  return rows;
}

const request = '10000000-0000-0000-0000-000000000001';

it('creates the exact requested table and a private bucket without changing existing objects', async () => {
  await db.exec('reset role');
  const columns = await db.query(`
    select column_name,data_type,is_nullable,column_default from information_schema.columns
    where table_schema='public' and table_name='video_requests' order by ordinal_position`);
  expect(columns.rows).toEqual([
    {
      column_name: 'id',
      data_type: 'uuid',
      is_nullable: 'NO',
      column_default: 'gen_random_uuid()',
    },
    {
      column_name: 'created_at',
      data_type: 'timestamp with time zone',
      is_nullable: 'NO',
      column_default: 'now()',
    },
    {
      column_name: 'updated_at',
      data_type: 'timestamp with time zone',
      is_nullable: 'NO',
      column_default: 'now()',
    },
    { column_name: 'requester', data_type: 'text', is_nullable: 'NO', column_default: null },
    { column_name: 'note', data_type: 'text', is_nullable: 'NO', column_default: "''::text" },
    { column_name: 'photo_paths', data_type: 'ARRAY', is_nullable: 'NO', column_default: null },
    {
      column_name: 'status',
      data_type: 'text',
      is_nullable: 'NO',
      column_default: "'pending'::text",
    },
    { column_name: 'video_id', data_type: 'uuid', is_nullable: 'YES', column_default: null },
    { column_name: 'error', data_type: 'text', is_nullable: 'YES', column_default: null },
  ]);
  expect((await db.query(`select * from storage.buckets where id='metro-requests'`)).rows).toEqual([
    {
      id: 'metro-requests',
      name: 'metro-requests',
      public: false,
      file_size_limit: 10485760,
      allowed_mime_types: ['image/jpeg', 'image/png', 'image/webp', 'image/heic'],
    },
  ]);
  const after = await snapshot();
  const strip = (rows: unknown[], index: number, key: string, value: string) =>
    (rows[index] as Record<string, unknown>[]).filter((row) => row[key] !== value);
  expect(strip(after, 5, 'id', 'metro-requests')).toEqual(existing[5]);
  expect(strip(after, 6, 'bucket_id', 'metro-requests')).toEqual(existing[6]);
  expect(
    (after[7] as Record<string, unknown>[]).filter(
      (row) =>
        row.tablename !== 'video_requests' &&
        !String(row.policyname).startsWith('metro_requests_objects_'),
    ),
  ).toEqual(existing[7]);
  expect(after.slice(0, 5)).toEqual(existing.slice(0, 5));
  expect(
    (
      await db.query(
        `select relrowsecurity from pg_class where oid='public.video_requests'::regclass`,
      )
    ).rows,
  ).toEqual([{ relrowsecurity: true }]);
});

it('blocks anonymous and ordinary users from inserting, reading, changing or truncating requests', async () => {
  for (const [role, id] of [
    ['anon', ''],
    ['authenticated', regular],
  ]) {
    await as(role, id);
    await expect(
      db.exec(`insert into video_requests(requester,photo_paths) values('공격',array['x/1.jpg'])`),
    ).rejects.toThrow();
    if (role === 'anon') {
      await expect(db.query('select * from video_requests')).rejects.toThrow();
      await expect(db.query(`update video_requests set status='done'`)).rejects.toThrow();
    } else {
      expect((await db.query('select * from video_requests')).rows).toHaveLength(0);
      expect(
        (await db.query(`update video_requests set status='done' returning id`)).rows,
      ).toHaveLength(0);
    }
    await expect(db.query(`delete from video_requests returning id`)).rejects.toThrow();
    await expect(db.exec('truncate video_requests')).rejects.toThrow();
  }
});

it('lets admins select and update but never insert, delete or truncate requests', async () => {
  await as('authenticated', admin);
  expect((await db.query('select requester,status from video_requests')).rows).toEqual([
    { requester: '홍길동', status: 'pending' },
  ]);
  const claimed = await db.query(
    `update video_requests set status='processing' where id=$1 and status='pending' returning status`,
    [request],
  );
  expect(claimed.rows).toEqual([{ status: 'processing' }]);
  await expect(
    db.exec(`insert into video_requests(requester,photo_paths) values('관리자',array['x/1.jpg'])`),
  ).rejects.toThrow();
  await expect(db.query(`delete from video_requests returning id`)).rejects.toThrow();
  await expect(db.exec('truncate video_requests')).rejects.toThrow();
});

it('touches updated_at on every update for daily limits and stale-job timeouts', async () => {
  await as('authenticated', admin);
  await db.query(`update video_requests set updated_at='2000-01-01',status='pending' where id=$1`, [
    request,
  ]);
  expect(
    (
      await db.query(
        `select updated_at > '2000-01-02'::timestamptz as touched from video_requests where id=$1`,
        [request],
      )
    ).rows,
  ).toEqual([{ touched: true }]);
});

it('links completed videos and clears the link when the video is deleted', async () => {
  await as('authenticated', admin);
  await db.query(`update video_requests set status='done',video_id=$1 where id=$2`, [
    videoId,
    request,
  ]);
  await db.query(`delete from videos where id=$1`, [videoId]);
  expect(
    (await db.query(`select status,video_id from video_requests where id=$1`, [request])).rows,
  ).toEqual([{ status: 'done', video_id: null }]);
});

it('enforces requester, note, photo count and status constraints', async () => {
  await db.exec('reset role');
  const valid = { requester: "'요청자'", note: "''", photo_paths: "array['a/1.jpg']" };
  const invalid: [keyof typeof valid | 'status', string][] = [
    ['requester', "''"],
    ['requester', "'   '"],
    ['requester', `'${'가'.repeat(41)}'`],
    ['requester', 'null'],
    ['note', `'${'가'.repeat(1001)}'`],
    ['note', 'null'],
    ['photo_paths', 'array[]::text[]'],
    ['photo_paths', "array['1','2','3','4','5','6']"],
    ['photo_paths', 'null'],
    ['status', "'unknown'"],
  ];
  for (const [column, value] of invalid) {
    const row = { ...valid, [column]: value } as Record<string, string>;
    const columns = Object.keys(row);
    await expect(
      db.exec(
        `insert into video_requests(${columns.join(',')}) values(${columns.map((c) => row[c]).join(',')})`,
      ),
    ).rejects.toThrow();
  }
  await db.exec(
    `insert into video_requests(requester,note,photo_paths) values('${'가'.repeat(40)}','${'가'.repeat(1000)}',array['1','2','3','4','5'])`,
  );
  for (const status of ['pending', 'processing', 'done', 'failed'])
    await db.query(`update video_requests set status=$1 where id=$2`, [status, request]);
});

it('allows only admin select and delete on request photos in that bucket alone', async () => {
  for (const [role, id] of [
    ['anon', ''],
    ['authenticated', regular],
  ]) {
    await as(role, id);
    expect(
      (await db.query(`select name from storage.objects where bucket_id='metro-requests'`)).rows,
    ).toHaveLength(0);
    await expect(
      db.exec(`insert into storage.objects(bucket_id,name) values('metro-requests','x/1.jpg')`),
    ).rejects.toThrow();
    expect(
      (await db.query(`delete from storage.objects where bucket_id='metro-requests' returning id`))
        .rows,
    ).toHaveLength(0);
  }
  await as('authenticated', admin);
  await expect(
    db.exec(`insert into storage.objects(bucket_id,name) values('metro-requests','x/2.jpg')`),
  ).rejects.toThrow();
  expect(
    (
      await db.query(
        `update storage.objects set name='moved.jpg' where bucket_id='metro-requests' returning id`,
      )
    ).rows,
  ).toHaveLength(0);
  expect(
    (await db.query(`select name from storage.objects where bucket_id='metro-requests'`)).rows,
  ).toEqual([{ name: `${request}/1.jpg` }]);
  expect(
    (await db.query(`delete from storage.objects where bucket_id='metro-requests' returning name`))
      .rows,
  ).toEqual([{ name: `${request}/1.jpg` }]);
});
