import { serve } from "../_shared/http.ts";
import { actions } from "./actions.ts";

serve({ name: "instructor-auth", actions, auth: "none" });
