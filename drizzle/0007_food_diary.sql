CREATE TABLE IF NOT EXISTS food_diary_documents (
  owner_id TEXT NOT NULL,
  document_key TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  body TEXT NOT NULL,
  PRIMARY KEY (owner_id, document_key)
) WITHOUT ROWID;
