-- Why generation failed for an assistant message (null: it didn't fail, user messages, older answers).
ALTER TABLE messages ADD COLUMN failed_reason text;
