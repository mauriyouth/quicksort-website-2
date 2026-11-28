import { config } from "zod";

// Zod 4 compiles schemas with `new Function`. A strict script-src reports that
// call even when Zod catches the exception. jitless keeps validation on the
// interpreter, so the policy does not need 'unsafe-eval'.
config({ jitless: true });
