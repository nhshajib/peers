import { serve } from "../_shared/http.ts";
import { actions } from "./actions.ts";

serve({ name: "student-auth", actions, auth: "none" });
