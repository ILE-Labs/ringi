// One look, in a thread that may hold only little memory.

import { parentPort, workerData } from "node:worker_threads";

import { look } from "../../src/chain/look.ts";

const { nodes } = await look(workerData.payment, workerData.options);
parentPort?.postMessage(nodes.map((said) => (said.ok ? said.state : said.trouble)));
