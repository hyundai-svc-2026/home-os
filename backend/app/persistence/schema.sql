CREATE TABLE IF NOT EXISTS demo_session (
    id integer PRIMARY KEY CHECK (id = 1),
    clock_at timestamptz NOT NULL,
    wall_at timestamptz NOT NULL,
    metadata jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS households (
    id text PRIMARY KEY,
    data jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS notices (
    id text PRIMARY KEY,
    position integer NOT NULL,
    revision integer NOT NULL CHECK (revision > 0),
    published_at timestamptz,
    original_file bytea,
    data jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS inquiries (
    id text PRIMARY KEY,
    notice_id text REFERENCES notices(id),
    state text NOT NULL,
    data jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS notifications (
    id text PRIMARY KEY,
    household_id text NOT NULL REFERENCES households(id),
    sent_at timestamptz NOT NULL,
    data jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS chats (
    id text PRIMARY KEY,
    household_id text NOT NULL REFERENCES households(id),
    notice_id text REFERENCES notices(id),
    inquiry_id text REFERENCES inquiries(id),
    sent_at timestamptz NOT NULL,
    data jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS proposals (
    id text PRIMARY KEY,
    household_id text NOT NULL REFERENCES households(id),
    notice_id text REFERENCES notices(id),
    state text NOT NULL,
    expires_at timestamptz NOT NULL,
    data jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS proposal_steps (
    proposal_id text NOT NULL REFERENCES proposals(id) ON DELETE CASCADE,
    device_id text NOT NULL,
    command text NOT NULL CHECK (command IN ('off', 'on')),
    position integer NOT NULL,
    run_at timestamptz,
    phase text NOT NULL CHECK (phase IN ('pending', 'running', 'finished', 'canceled')),
    result jsonb,
    PRIMARY KEY (proposal_id, device_id, command)
);
