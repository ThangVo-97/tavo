-- Bỏ vai trò Điều hành: ở nhà xe nhỏ người điều hành chính là chủ xe.
-- Tài khoản đang là điều hành chuyển thành chủ nhà xe; chủ nhà xe đã toàn quyền nên bỏ luôn phòng vé / kế toán ghép kèm, giữ tài xế / phụ xe.
UPDATE "User" SET "roles" = ARRAY(
  SELECT DISTINCT r FROM unnest(array_replace("roles", 'DISPATCHER'::"Role", 'OWNER'::"Role")) AS r
  WHERE r NOT IN ('AGENT', 'ACCOUNTANT') ORDER BY r
)
WHERE 'DISPATCHER' = ANY("roles");

ALTER TYPE "Role" RENAME TO "Role_old";
CREATE TYPE "Role" AS ENUM ('OWNER', 'AGENT', 'ACCOUNTANT', 'DRIVER', 'ASSISTANT', 'PARTNER');
ALTER TABLE "User" ALTER COLUMN "roles" TYPE "Role"[] USING ("roles"::text[]::"Role"[]);
DROP TYPE "Role_old";
