// Answers with 2 MB.
process.stdout.write(JSON.stringify({ id: "x".repeat(2 * 1024 * 1024) }));
