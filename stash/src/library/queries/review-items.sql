select id, url, saved_at, received_at, revision, state, title, note, tags, page_title, page_description, frames, shots, unpacked_at, decided_at, later_until, gone
from items
where state = 'inbox' or decided_at >= :since
