select id, url, saved_at, received_at, revision, state, title, note, tags
from items
where id = :id
