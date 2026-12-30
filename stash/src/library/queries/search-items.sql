select cast(id as text) as id, cast(snippet(search, 7, '', '', '…', 12) as text) as snippet
from search
where search match cast(:query as text)
order by bm25(search)
limit cast(:limit as integer)
