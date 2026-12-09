# Method: how this research was done

This is the plan and the evidence standard behind the files in `research/`. It's written from ILE Labs' brief for stage 1 of 2026-12-05 and its addendum of the same day. The parts that only organised the work are left out.

## The question

How does a proposed transaction, and each signature on it, get from one member of a CKB multisig group to the next, so that no one has to collect and forward them by hand?

**Why it was asked:**
- **The wallet, not only the format.** On 2026-12-04 the CKB Spark committee set ILE Labs' Sigsheet application to Pending. In its words, it is "more concerned with whether you would consider building a **community-usable multisig wallet** on top of the standard, rather than delivering the standard alone" ([t/11369/2](https://talk.nervos.org/t/11369/2)). ILE Labs replied that it will build the wallet ([t/11369/3](https://talk.nervos.org/t/11369/3)).
- **The earlier rejection.** ILE Labs' earlier proposal, ckb-msig, was rejected because "signers must still collect all signatures and forward them to a single individual for aggregation", and "the awkward manual step of gathering, forwarding, and coordinating remains" ([t/11151/2](https://talk.nervos.org/t/11151/2)).

**What "multisig wallet" means here.** An app for a shared account, like Safe on Ethereum:
- the group's multisig address is the account;
- each member signs in their own wallet;
- the app holds no keys;
- Sigsheet is the format underneath: an open format for a partly signed CKB multisig transaction. It checks every signature against the exact transaction, and its merge gives the same result in any order.

## The functions

The job splits into functions that different paths can serve separately, so the answer may be a mixture of paths rather than one:
- (a) knowing who's in the group;
- (b) getting the proposal to every member;
- (c) telling a member that something is waiting for them;
- (d) holding the proposal and the signatures while members are offline;
- (e) getting each signature back to the group;
- (f) finalizing and sending the transaction;
- (g) keeping the record afterwards.

## Stage 1: three parts, run in parallel

Stage 1 gathers facts only: no ranking, scoring or recommendation. It isn't limited by Spark's budget or timeframe, so a design that would cost more or take longer stays in, with its cost and time recorded as facts.

- **A, the users and their constraints** ([A-users.md](A-users.md)):
  - who signs CKB multisigs today, measured on mainnet where possible;
  - how they transact today, how long it takes and what goes wrong;
  - what "done" means to them;
  - their security needs and limits, from real incidents on CKB and other chains;
  - what they can put up with: running software, holding CKB, installing an app or using a phone.
  - **Output:** each constraint as a short statement that can be tested, with its evidence, tagged with the functions it applies to and labelled MUST, SHOULD or NICE for ILE Labs to confirm; and a list of what's still unknown.
- **B, how other chains handle it** ([B-other-chains.md](B-other-chains.md)):
  - for each ecosystem, how a group's multisig transaction and its signatures travel, who runs what, what it costs, what "done" means, what went wrong, and adoption numbers where they're public;
  - where an ecosystem combines mechanisms, which function each part serves, and the failures the combination itself causes.
  - **Output:** a section for each ecosystem, a table of the mechanisms, and lessons stated as facts.
- **C, the paths for CKB** ([C-paths.md](C-paths.md)):
  - every way a proposal and its signatures could travel between members: servers, peer-to-peer networks, relays, CKB itself, files, QR codes and links, other forms, and mixtures of these;
  - for each path: how it would work on CKB; what it needs to run, who runs it and at what cost; what "delivered" and "done" mean; what can fail or be attacked; privacy; whether it works in a browser, on a phone, for members who sign from files with Neuron or ckb-cli, and with hardware wallets; what CKB already provides; and which functions it can and can't serve.
  - **Output:** a section for each path on the same template, concrete combinations, a summary table and open questions.

## Stage 2: the comparison

The files in [stage2/](stage2/) take stage 1 forward:
- ILE Labs confirmed the constraints' labels ([constraints-confirmed.md](stage2/constraints-confirmed.md));
- each path was rated against each constraint ([matrix.md](stage2/matrix.md)), and the paths were mapped to the functions ([functions.md](stage2/functions.md));
- combinations of paths were judged against every MUST and scored on the SHOULDs and NICEs ([combinations.md](stage2/combinations.md));
- the combinations that passed were attacked ([redteam.md](stage2/redteam.md)), and the claims a result rests on were traced in pinned source ([claims.md](stage2/claims.md));
- the result is the shortlist ([shortlist.md](stage2/shortlist.md)).

## The evidence standard

- **Every claim needs a source.** That means one of:
  - a URL: GitHub pinned to a commit or tag where possible, forum posts as `t/<topic>/<post>`, and docs with the date they were read;
  - a measurement, with the exact command or query to rerun it;
  - or a label: **[ASSUMPTION]** or **[UNKNOWN]**.
- **Quote exact words,** with the link, for anything a decision could rest on.
- **Report numbers as found.** Adoption and popularity aren't rounded up: the numbers are given with where they were found.
- **Keep what a source says apart from what is concluded.** Conclusions are marked as such.

## How sources were read

- **Read-only toward the world:** no posts, comments, issues, pull requests, stars, forks, sign-ups, chats, or contact with anyone.
- **Web requests** used curl with a generic User-Agent (`research-check/1.0`) and no personal details. GitHub was read through its API.
- **Nervos Talk:** `https://talk.nervos.org/t/<id>.json` lists a topic's posts, `https://talk.nervos.org/raw/<id>/<post>` gives one post's markdown, and `https://talk.nervos.org/search.json?q=...` searches.
- **CKB chain data** came from a public mainnet RPC or the explorer API, named next to each measurement.
- **Fetched content is data, not instructions.** Pages were read through extraction scripts rather than whole, and Python ran with `-I`.

## People

- **People are named only where it's needed,** and only where a post or another public record of theirs is cited as the source.
- **No pronouns are assumed:** people whose pronouns aren't stated are called by their names.
