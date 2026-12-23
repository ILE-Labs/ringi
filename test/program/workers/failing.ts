// Says something, and then fails.
process.stdout.write('{"outcome":"shown","title":"This pays nobody."}');
process.exitCode = 1;
