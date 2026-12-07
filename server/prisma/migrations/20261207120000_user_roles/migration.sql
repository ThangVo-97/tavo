-- Một người có thể giữ nhiều vai trò: role -> roles[]
ALTER TABLE "User" ADD COLUMN "roles" "Role"[] NOT NULL DEFAULT ARRAY[]::"Role"[];
UPDATE "User" SET "roles" = ARRAY["role"];
ALTER TABLE "User" ALTER COLUMN "roles" DROP DEFAULT;
ALTER TABLE "User" DROP COLUMN "role";
