-- TuronUp Omni — Supabase baza tuzilmasi.
-- Supabase → SQL Editor → New query → shu matnni to'liq tashlang → Run.

create table if not exists settings (
  key text primary key,
  value jsonb not null
);

create table if not exists conversations (
  id bigserial primary key,
  channel text not null,                 -- tg, ig, wa, fb, tt, yt, test
  ext_id text not null,                  -- kanal ichidagi mijoz ID (masalan Telegram chat id)
  name text,
  stage text not null default 'yangi',   -- yangi, muloqot, taklif, sotildi, yoq
  handoff boolean not null default false,
  phone text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (channel, ext_id)
);

create table if not exists messages (
  id bigserial primary key,
  conversation_id bigint not null references conversations(id) on delete cascade,
  role text not null,                    -- c = mijoz, a = AI, o = operator
  text text not null,
  status text not null default 'sent',   -- sent, failed, draft
  created_at timestamptz not null default now()
);
create index if not exists messages_conv_idx on messages (conversation_id, created_at);
create index if not exists messages_status_idx on messages (status);

create table if not exists kb (
  id bigserial primary key,
  q text not null,
  a text not null
);

create table if not exists catalog (
  id bigserial primary key,
  name text not null,
  price text,
  details text
);

-- Hech kim brauzerdan to'g'ridan-to'g'ri o'qiy olmasin: faqat server (secret key) kiradi
alter table settings enable row level security;
alter table conversations enable row level security;
alter table messages enable row level security;
alter table kb enable row level security;
alter table catalog enable row level security;

insert into settings (key, value) values ('general', '{"biz":"AbuXay Market","ai_on":true}')
on conflict (key) do nothing;

-- Boshlang'ich bilim bazasi (keyin admin paneldan o'zgartirasiz)
insert into kb (q, a)
select * from (values
  ('Yetkazib berish bormi?', 'Ha. Toshkent bo''ylab 1 kunda yetkazamiz. Narxini operator aniqlashtiradi.'),
  ('To''lov qanday?', 'Naqd, Click, Payme yoki karta orqali.'),
  ('Ish vaqti', 'Har kuni 9:00–21:00.')
) as v(q, a)
where not exists (select 1 from kb);
