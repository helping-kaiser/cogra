-- That an account's holder passed the age check at registration, and when
-- (auth.md "The age check"). The date of birth is stored nowhere: no
-- column here or elsewhere holds it. Accounts registered before the check
-- existed, and the genesis accounts, have no row.
CREATE TABLE auth_age_checks (
    user_id   UUID        PRIMARY KEY REFERENCES actors(id) ON DELETE CASCADE,
    passed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
