// Changes one of V8's settings while it runs: where V8 puts the files that it writes with another one.
import { setFlagsFromString } from "node:v8";

setFlagsFromString("--trace-turbo-path=elsewhere");
process.stdout.write(JSON.stringify({ id: "changed" }), () => process.exit());
