import { serve } from "../_shared/http.ts";
import { actions } from "./actions.ts";

serve({ name: "student-booking", actions, auth: "student" });
