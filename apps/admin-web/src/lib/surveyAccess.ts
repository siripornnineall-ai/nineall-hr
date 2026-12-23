import { createClient } from "@/lib/supabase/server";
import type { CurrentUser } from "@/lib/auth";

// Only คุณนัน (employee 90016) can read the Christmas 2569 survey answers (get_xmas_survey_results, migration 0202).
// Used to show the sidebar link to that account only; the database enforces the real check.
export const SURVEY_RESULTS_EMPLOYEE_CODE = "90016";

export async function canSeeSurveyResults(user: CurrentUser): Promise<boolean> {
  if (user.role !== "super_admin" || !user.employeeId) return false;
  const supabase = await createClient();
  const { data } = await supabase.from("employees").select("employee_code").eq("id", user.employeeId).maybeSingle();
  return data?.employee_code === SURVEY_RESULTS_EMPLOYEE_CODE;
}
