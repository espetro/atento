select id, url, saved_at, received_at, revision
from items
where revision > :revision
order by revision
limit :limit
