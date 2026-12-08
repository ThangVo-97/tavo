-- Gộp vai trò cho nhà xe nhỏ: kế toán vào phòng vé (AGENT, gọi là "Văn phòng"), phụ xe vào tài xế (DRIVER, "Tài xế, phụ xe").
-- Vị trí trên từng chuyến (TripCrew.role: lái / phụ xe) giữ nguyên.
UPDATE "User" SET "roles" = ARRAY(
  SELECT DISTINCT r FROM unnest(array_replace(array_replace("roles", 'ACCOUNTANT'::"Role", 'AGENT'::"Role"), 'ASSISTANT'::"Role", 'DRIVER'::"Role")) AS r
  WHERE NOT (r = 'AGENT' AND 'OWNER' = ANY("roles")) ORDER BY r
)
WHERE "roles" && ARRAY['ACCOUNTANT', 'ASSISTANT']::"Role"[];

ALTER TYPE "Role" RENAME TO "Role_old";
CREATE TYPE "Role" AS ENUM ('OWNER', 'AGENT', 'DRIVER', 'PARTNER');
ALTER TABLE "User" ALTER COLUMN "roles" TYPE "Role"[] USING ("roles"::text[]::"Role"[]);
DROP TYPE "Role_old";
