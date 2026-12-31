-- An author withdraws their own staged act while no approval of it was
-- sent (data-model.md "Staged writes"). The write expires like any other;
-- this moment is what tells it apart from one the GC collected. No CHECK
-- ties it to the expired state: a record that lands late promotes an
-- expired row whatever ended it.
ALTER TABLE staged_writes ADD COLUMN withdrawn_at TIMESTAMPTZ;
