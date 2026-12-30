update search
set text = cast(:text as text)
where id = cast(:id as text)
