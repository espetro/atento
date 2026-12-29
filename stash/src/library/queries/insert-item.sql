insert into items (id, url, saved_at, received_at, revision)
values (:id, :url, :savedAt, :receivedAt, (select last_revision + 1 from history))
on conflict (id) do nothing
