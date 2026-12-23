// Takes about 100 MB of memory, no more, and then answers.
const all = Array.from({ length: 100 }, (_, i) => Array.from({ length: 20_000 }, (_, j) => `${i} ${j} ${"x".repeat(20)}`));
process.stdout.write(JSON.stringify({ id: "all of it", length: all.length }));
