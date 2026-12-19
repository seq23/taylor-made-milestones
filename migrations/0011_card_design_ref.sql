-- The design a customer picked for a card: a library catalog id, or 'u<id>' for one of Brittny's uploads. NULL = no design chosen
-- (every card made before this, which keeps printing the drawn front). Additive only.
ALTER TABLE cards ADD COLUMN design_ref TEXT;
