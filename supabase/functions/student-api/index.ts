import { serve } from "../_shared/http.ts";
import { actions } from "./actions.ts";

serve({ name: "student-api", actions, auth: "student" });
