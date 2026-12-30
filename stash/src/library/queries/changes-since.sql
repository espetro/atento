select id, url, saved_at, received_at, revision, state, title, note, tags, page_title, page_description, frames, shots, unpacked_at
from items
where revision > :revision
order by revision
limit :limit
