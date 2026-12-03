import { serve } from "../_shared/http.ts";
import { actions } from "./actions.ts";

serve({ name: "instructor-api", actions, auth: "instructor" });
