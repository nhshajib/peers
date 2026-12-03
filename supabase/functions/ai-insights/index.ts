import { serve } from "../_shared/http.ts";
import { actions } from "./actions.ts";

serve({ name: "ai-insights", actions, auth: "instructor" });
