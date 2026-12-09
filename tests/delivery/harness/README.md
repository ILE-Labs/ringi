# The V2 harness

Prototype code behind [V2-delivery.md](../V2-delivery.md): local Nostr relays, simulated wallets, files and a webhook.

- **Node 24** (the runs used v24.11.1). In this folder: `npm ci --ignore-scripts`.
- **`env.sh`** sets the work folder (`RINGI_V2_WORK`, default `ringi-v2` in the system's temporary folder) and the
  path to ckb-cli v2.0.0 (`CKB_CLI`). `bash run_all.sh` sources it and writes the raw outputs to [../raw/](../raw/).
- **`b6_discord_live.mjs`** posts to two real Discord webhooks. It reads their URLs at run time from
  `discord-webhook.txt` and `discord-webhook-2.txt` in the folder named by `HOOKDIR`, never prints or saves them, and
  stops if one would be written. Keep those files out of the repository.
- **The report itself** was assembled from the raw outputs by a script that isn't published here; every table in it can
  be checked against [../raw/](../raw/).
