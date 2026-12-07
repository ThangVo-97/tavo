import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import type { Route } from "./types";

export const useRoutes = () => useQuery({ queryKey: ["routes"], queryFn: () => api.get<Route[]>("/admin/routes") });
