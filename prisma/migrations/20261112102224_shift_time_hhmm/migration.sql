ALTER TABLE "Shift"
  ALTER COLUMN "startTime" TYPE VARCHAR(5)
  USING to_char("startTime", 'HH24:MI'),
  ALTER COLUMN "endTime" TYPE VARCHAR(5)
  USING to_char("endTime", 'HH24:MI');
