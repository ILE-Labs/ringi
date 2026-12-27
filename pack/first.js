#!/usr/bin/env node
// Ringi VERSION, a multisig wallet for groups on CKB: https://github.com/ILE-Labs/ringi
//
// This one file is all of Ringi: the program, its page and the libraries, whose licences are at the end. `npm run pack`
// made it from the source, and gives the same bytes again on any computer. It fetches and installs nothing.

// An old Node.js must be able to read these lines, and to read past all the others, so that it can say what's missing.
if (Number(process.versions.node.split(".")[0]) < MINIMUM) {
  await new Promise(function () {
    var text = "Ringi needs Node.js MINIMUM or newer, and this computer has " + process.versions.node + ". Get the newest one from https://nodejs.org, install it, open a new terminal window, and start Ringi again.\n";
    process.stderr.write(text, function () {
      process.exit(1);
    });
  });
}
