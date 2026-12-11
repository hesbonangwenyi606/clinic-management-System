SELECT COALESCE(
  json_agg(
    json_build_object('name', migration_name, 'checksum', checksum, 'finished', finished_at IS NOT NULL)
    ORDER BY migration_name COLLATE "C"
  ),
  '[]'::json
)
FROM public._prisma_migrations
WHERE rolled_back_at IS NULL;
