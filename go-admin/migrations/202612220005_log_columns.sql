-- +goose Up
-- +goose StatementBegin
ALTER TABLE operation_logs
  ADD COLUMN IF NOT EXISTS nickname VARCHAR(60) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS action VARCHAR(120) NOT NULL DEFAULT '';
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
ALTER TABLE operation_logs
  DROP COLUMN IF EXISTS action,
  DROP COLUMN IF EXISTS nickname;
-- +goose StatementEnd
