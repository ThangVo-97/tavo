-- Tài xế, phụ xe không dùng máy tính: vai trò này đứng riêng, không ghép với chủ nhà xe hay văn phòng.
-- Người đang ghép giữ vai trò quản lý (vẫn đăng nhập trang quản lý như trước), bỏ vai trò tài xế. Các chuyến đã xếp họ giữ nguyên.
UPDATE "User" SET "roles" = array_remove("roles", 'DRIVER'::"Role")
WHERE 'DRIVER' = ANY("roles") AND "roles" && ARRAY['OWNER', 'AGENT']::"Role"[];
