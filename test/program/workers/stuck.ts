// Works on and on. It ends by itself after 20 seconds, so that a test that fails leaves nothing behind.
while (performance.now() < 20_000);
