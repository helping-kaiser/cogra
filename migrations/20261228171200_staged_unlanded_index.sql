-- Every ingestion pass marks the staged writes that are not landed while
-- the mirror holds their act (data-model.md "Staged writes"). Landed rows
-- are never collected, so the table grows with every act; the partial
-- index holds only the rows that read asks about.
CREATE INDEX staged_writes_unlanded_idx
    ON staged_writes (act_id) WHERE state <> 'landed';
