// Anybody can pass a signature on: it proves by itself whose it is, and for which payment. It doesn't prove when it was
// made. So no page may take somebody else's word for that, as long as the signer's own is there.

import assert from "node:assert/strict";
import { after, test } from "node:test";

import { closeAll } from "../chain/servers.ts";
import { ask, itemBy, requestIn, signByFile, type Person } from "../run/people.ts";
import { linesIn } from "../setup/town.ts";
import { crowd, openedBy } from "./stage.ts";

after(closeAll);

/** The item with somebody's signature for a request. */
const signatureOf = ({ running }: Person, request: string, signer: string) => {
  const found = [...running!.items.values()].find((item) => item.type === "signature" && item.content.request === request && item.content.signer === signer);
  assert(found?.type === "signature");
  return found;
};

test("a member passes Kai's signature on and dates it a year back: no page says that Kai signed then", async (t) => {
  const here = await crowd(t, [1000, 700]);
  const [ada, ben, cleo] = here.people as [Person, Person, Person];
  const request = await ask(cleo.running!.program);
  await here.look(2);
  await signByFile(ben, request);
  await here.look(2);
  const honest = linesIn((await openedBy(here, ada, request)).story);
  assert.match(honest, /Ben|Member 2/);

  const { content, time } = signatureOf(ben, request, ben.signer);
  await cleo.running!.take([itemBy(cleo, { type: "signature", group: here.group, content }, time - 365 * 86_400_000)]);
  await here.look(2);
  assert.equal(requestIn(ada.running!.program, request).signing?.signed.length, 1);
  assert.equal(linesIn((await openedBy(here, ada, request)).story), honest, "the story is the same as before");
});
