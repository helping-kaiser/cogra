-- The server re-sends an approval it relayed (data-model.md "Staged
-- writes", architecture.md "The write path" step 4).
--
-- The approval bytes of a send are stored in the statement that marks the
-- send (approval_sends_open), so no crash leaves a mark without the bytes
-- the server needs to ask the host again. The ingestion pass re-sends
-- them until the stop rule ends it — today: the host answered, the write
-- landed, expired or was reaped — and the bytes are deleted at the stop.
--
-- A column of its own, not the held admission's: a hold is an approval
-- not yet sent, selected by its author's settled funding, in `relaying`;
-- these are the bytes of a send already made, selected by their due time,
-- on a write that still reads awaiting_approval.
ALTER TABLE staged_writes
    ADD COLUMN sent_approval_signature BYTEA,
    ADD COLUMN approval_resend_at TIMESTAMPTZ,
    ADD COLUMN approval_resend_delay_secs INTEGER,
    ADD CONSTRAINT staged_writes_approval_resend_whole
        CHECK ((sent_approval_signature IS NULL) = (approval_resend_at IS NULL)
               AND (approval_resend_at IS NULL) = (approval_resend_delay_secs IS NULL)),
    ADD CONSTRAINT staged_writes_approval_resend_delay_positive
        CHECK (approval_resend_delay_secs > 0);

COMMENT ON COLUMN staged_writes.sent_approval_signature IS
    'The approval signature of a send whose outcome the server has not settled; stored with the send mark, deleted at the stop rule.';
COMMENT ON COLUMN staged_writes.approval_resend_at IS
    'When the ingestion pass may next re-send the stored approval; kept in the row so a restart keeps the back-off.';
COMMENT ON COLUMN staged_writes.approval_resend_delay_secs IS
    'The back-off the next re-send advances by: doubling from the pass interval to a cap.';

-- The pass reads every write holding approval bytes, sent or held, so a
-- stop deletes them whether or not a re-send is due.
CREATE INDEX staged_writes_approval_bytes
    ON staged_writes (approval_resend_at)
    WHERE sent_approval_signature IS NOT NULL OR held_approval_signature IS NOT NULL;
