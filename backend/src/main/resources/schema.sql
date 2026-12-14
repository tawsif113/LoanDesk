CREATE TABLE IF NOT EXISTS loan_application (
    id bigint GENERATED ALWAYS AS IDENTITY (START WITH 1001) PRIMARY KEY,
    request_id uuid NOT NULL UNIQUE,
    applicant varchar(80) NOT NULL,
    purpose varchar(120) NOT NULL,
    amount bigint NOT NULL CHECK (amount BETWEEN 10000 AND 5000000),
    months integer NOT NULL CHECK (months BETWEEN 3 AND 60),
    submitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    process_id varchar(64) UNIQUE,
    task_id varchar(64) UNIQUE,
    stage varchar(32) NOT NULL DEFAULT 'starting',
    CHECK ((stage IN ('verify', 'correct', 'review', 'authorize') AND task_id IS NOT NULL)
        OR (stage IN ('starting', 'approved', 'declined') AND task_id IS NULL))
);

CREATE TABLE IF NOT EXISTS loan_event (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    loan_id bigint NOT NULL REFERENCES loan_application(id),
    actor varchar(24) NOT NULL,
    action varchar(24) NOT NULL,
    note varchar(500) NOT NULL,
    completed_task varchar(64) UNIQUE,
    next_stage varchar(32) NOT NULL,
    occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS events_by_loan ON loan_event(loan_id, id);

-- Versioned studio releases and snapshots are separate from the original loan queue.
CREATE TABLE IF NOT EXISTS studio_definition (
    model_key varchar(36) NOT NULL,
    revision integer NOT NULL CHECK (revision > 0),
    payload text NOT NULL,
    released_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (model_key, revision)
);
CREATE TABLE IF NOT EXISTS studio_run (
    id varchar(36) PRIMARY KEY,
    model_key varchar(36) NOT NULL,
    revision integer NOT NULL,
    payload text NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    FOREIGN KEY (model_key,revision) REFERENCES studio_definition(model_key,revision)
);
