update items
set page_title = :pageTitle, page_description = :pageDescription, frames = :frames, shots = :shots,
    unpacked_at = :at, revision = (select last_revision + 1 from history)
where id = :id
