// Signing with the Neuron wallet: this program writes a payment into a file, a member signs it in Neuron, and this
// program finds the file that Neuron saved and takes the signature out of it.
//
//   writeForNeuron   the payment's file, for one member
//   settingsForNeuron   the group's settings, for a Neuron that doesn't know the group yet
//   placeFile, removeFile   the file in the folder "Sign here"
//   looksFor, usualFolders   the search for Neuron's file
//   readFromNeuron   the new signatures in a file, or the reason why there are none
//   readFromChain   the same for a transaction that Neuron sent by itself
//   copyWith   the payment's own file with these signatures, for the engine's `join`
//
// In this order: write, place, look until something is found, copy and join, and remove our file. When it was the last
// signature, Neuron may have sent the payment itself, so a caller asks a node for it as well as looking for a file.
//
// Only signatures that the engine has checked go into a file, and only signatures that a member made for this very
// payment come out of one. Nothing here sends anything, or knows any key.

export { readFromChain } from "./chain.ts";
export { copyWith } from "./copy.ts";
export { looksFor, type Found, type Look, type Note } from "./find.ts";
export { placeFile, removeFile, type Placed, type Removed } from "./folder.ts";
export { readFromNeuron } from "./read.ts";
export { REASONS, type Cannot, type Nothing, type Reason } from "./reasons.ts";
export { settingsForNeuron, type NamedGroup, type WrittenSettings } from "./settings.ts";
export type { Signature, Signed } from "./signatures.ts";
export { usualFolders, type System } from "./usual.ts";
export { writeForNeuron, type Written } from "./write.ts";
