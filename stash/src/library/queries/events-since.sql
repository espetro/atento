select seq, at, source, kind, item_id, before, after, detail
from events
where seq > :seq
order by seq
limit :limit
