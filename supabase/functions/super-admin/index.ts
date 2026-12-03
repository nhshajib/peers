import { serve } from "../_shared/http.ts";
import { actions } from "./actions.ts";

serve({ name: "super-admin", actions, auth: "instructor" });
