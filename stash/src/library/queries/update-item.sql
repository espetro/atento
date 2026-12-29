update items
set state = :state, title = :title, note = :note, tags = :tags,
    revision = (select last_revision + 1 from history)
where id = :id
