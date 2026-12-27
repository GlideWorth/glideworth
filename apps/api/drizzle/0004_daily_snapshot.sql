DELETE FROM progress_snapshots WHERE id IN (
 SELECT id FROM (
  SELECT id, row_number() OVER (
   PARTITION BY household_id, date
   ORDER BY (json_extract(body, '$.source') = 'auto') ASC,
    coalesce(json_extract(body, '$.createdAt'), created_at) DESC, rowid DESC
  ) AS priority FROM progress_snapshots
 ) WHERE priority > 1
);--> statement-breakpoint
DROP INDEX `progress_household_date_idx`;--> statement-breakpoint
CREATE UNIQUE INDEX `progress_household_date_idx` ON `progress_snapshots` (`household_id`,`date`);