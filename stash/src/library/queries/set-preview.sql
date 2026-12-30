update items
set page_title = :pageTitle, page_description = :pageDescription, frames = :frames, shots = :shots,
    unpacked_at = :at, gone = :gone, revision = (select last_revision + 1 from history)
where id = :id
