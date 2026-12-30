update items
set state = :state, title = :title, note = :note, tags = :tags,
    decided_at = :decidedAt, later_until = :laterUntil,
    revision = (select last_revision + 1 from history)
where id = :id
