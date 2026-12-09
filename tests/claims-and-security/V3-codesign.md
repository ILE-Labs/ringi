# V3 C3: code signing for Ringi's downloads

Read-only research, 2026-12-08. It answers a review question on code signing. **The PRD** is ILE Labs' draft requirements for Ringi's first phase, which aren't published. FR-nn, DR-nn, Q-nn and section numbers such as "PRD 7.1" point into it; where a result depends on one, the text quotes it. Every price carries the page it came from and the date. Where a figure is not on a page read in this run, it says so.

## 1. The answer

The review point holds in part, and changes two sentences of the PRD:

1. **"Skipping them adds one step" (PRD 12.1, Q-31) is wrong for current systems.** On macOS since Sequoia and on Windows the step is longer, and on Windows 11 with Smart App Control on it is not possible at all. Section 3 gives what a member sees.
2. **Signing helps less on Windows than the review says.** A signature does not remove the SmartScreen warning for a new publisher: Microsoft's own page says reputation takes "several weeks and hundreds of clean installs from a wide audience". A committee-sized audience may never reach that. A signature does still give a named publisher on the warning, lets reputation carry between versions, and is what Smart App Control requires. So: sign, and also write the first-run steps into the guide.
3. **The free Windows route (SignPath Foundation) is open to an MIT project, but not before a release exists** (section 4).
4. The review's "GPG/checksum by the committee" fallback is the one signature the PRD already promises (FR-76), and the PRD never says which tool or key. That is gap G-09 in the claims register. Section 6 recommends one.

## 2. Recommendation, with costs

| Platform | Do this | Cost | When |
| :-- | :-- | :-- | :-- |
| macOS | Enrol in the Apple Developer Program, sign with a Developer ID Application certificate, notarize and staple. | **$99 a year** (Apple's fee; the pages read in this run did not print it, see section 3.1; the review quotes the same figure) | Enrol in week 1 of phase 1. Notarization is part of the build. |
| Windows | Sign with **Microsoft Artifact Signing** (formerly Trusted Signing), Basic plan, from CI. Apply to SignPath Foundation after v1 is published, as the free alternative. | **$9.99 a month** (Basic, up to 5,000 signatures; $0.005 per extra) = $119.88 a year. SignPath Foundation: free. | Identity validation takes 1 to 30 business days: start in week 1. |
| Linux | No operating-system signing. Ship `tar.gz` and AppImage with a detached release signature and checksums. | $0 | Part of the release signature (section 6). |
| Release signature (all three) | One minisign key (or equivalent), public key published in three places, signature file next to every download. | $0 | Before the first release. |

**Year-one cost: $99 (Apple) + $119.88 (Azure) = $218.88.** With SignPath instead of Azure after v1: $99. Both are above the proposal's whole deliverable 5 price ($200) and are not in the budget. ILE Labs should decide before submission whether the grant pays (then say so in section 8) or ILE Labs does. This register item is a decision, not research.

**One decision ILE Labs must make first: whose name is on the certificate.** Both Apple and Microsoft validate an identity. An organization identity needs a registered legal entity; an individual identity puts a person's legal name on the signature. The proposal is written as ILE Labs only. Microsoft: public-trust certificates for organizations in the United States, Canada, the European Union, the United Kingdom, Australia, New Zealand, Japan, South Korea, Singapore, Switzerland, Norway and Israel; for individual developers only in the United States or Canada (quickstart page, section 5.2). Whether ILE Labs is a legal entity in one of those places is not in any file read, so this report cannot say which route is open.

## 3. What a member sees without code signing

### 3.1 macOS (Apple Developer pages and news, 2026-12-08)

- Downloaded outside the App Store and not notarized: Gatekeeper blocks the first launch. Since macOS Sequoia (15) the old Control-click then Open shortcut is gone: Apple's developer news says so ("Updates to runtime protection in macOS Sequoia"). The member must try to open the app, then go to **System Settings, Privacy & Security**, scroll to the end, click **Open Anyway**, and confirm again. Reported by MacRumors, AppleInsider, 9to5Mac (links in section 7).
- Apple's stated position: any app distributed outside the App Store should be notarized.
- A command-line binary downloaded with `curl` is not quarantined, so the Rust checker is not blocked in that case; a browser download is. (General knowledge, not tested here.)
- **Price:** the two Apple pages read in this run (compare memberships, how it works) did not print the annual fee. The $99 figure is Apple's long-standing price and the review's figure; confirm on the enrolment page. Fee waivers exist for nonprofits, schools and governments; ILE Labs' status is not known here.
- **Unknown here:** whether an Apple organization account needs a D-U-N-S number and how long enrolment takes. Plan for days to weeks.

### 3.2 Windows (Microsoft Learn, "SmartScreen reputation for Windows app developers", updated 2026-08-17)

| Case | First-run result (Microsoft's table) |
| :-- | :-- |
| No signature | "Windows protected your PC". The member must choose **More info**, then **Run anyway**. "Enterprise policy can prevent continuation entirely." |
| Self-signed | Same as no signature. |
| Valid OV or EV certificate | Warning too, until reputation accumulates; the verified publisher name is shown. |
| Microsoft Store | No warning. |

- "EV certificates no longer bypass SmartScreen." Do not pay for EV to avoid warnings.
- Unsigned files "must build reputation for each new version, starting with zero". Signed files can keep reputation from one version to the next if the signing identity stays the same.
- Reputation: "can take several weeks and hundreds of clean installs from a wide audience". There is no way to submit a file for consumer endpoints.
- **Windows 11 Smart App Control** "will block execution of unsigned files unless the file has a positive reputation", and its checks apply to all executables. For a member with Smart App Control on, an unsigned Ringi will not run, and the "Run anyway" path is not offered. This is the strongest argument for signing.
- The cheapest way to no warning at all is the Microsoft Store; its fee and review rules were not read in this run, so no figure is given.

### 3.3 Linux

No operating-system gate on a downloaded `tar.gz` or AppImage: the member makes the file executable and runs it. Distributions' package managers check their own repository keys, which does not apply to a direct download. So on Linux the only integrity check is the one ILE Labs provides: a detached signature and checksums. (General knowledge, not tested in this run.)

## 4. Windows options

### 4.1 Azure: Artifact Signing (formerly Trusted Signing)

| Item | Finding | Source |
| :-- | :-- | :-- |
| Price | Basic **$9.99 a month**, up to 5,000 signatures, then **$0.005** each. Premium **$99.99 a month**, up to 100,000 signatures. Billed in full, not pro-rated, from the day the account is created. | Microsoft pricing page (cached copies show "$-"; the figure is from Microsoft's SmartScreen page, "Starts at $9.99/month", and a Microsoft product page found by search) |
| Rename | "Artifact Signing is simply the new name for Trusted Signing." | Microsoft Learn FAQ |
| Paid Azure subscription | Required: "doesn't support free, trial, or sponsored Azure subscriptions". | FAQ |
| Identity validation | Organization: 1 to 30 business days, possibly longer; three attempts to supply documents; domain-matching email. Individual: government ID and a Verified ID check on a phone. Renew before expiry or signing stops. | Quickstart, FAQ |
| Eligibility | See section 2 (organizations in 12 regions; individuals only in the United States and Canada). | Quickstart |
| From CI | SignTool, PowerShell, GitHub Actions or the SDK; "No hardware token required". The signing key never leaves the service. | FAQ, SmartScreen page |
| EV | Not issued, and "no plan to issue EV certificates". Not needed (see 3.2). | FAQ |
| Subject name | The certificate's name is the validated legal name; "you can't use a custom Common Name or Organization". | FAQ |

### 4.2 SignPath Foundation (free for open source)

Read from `https://signpath.org/terms` on 2026-12-08.

| Condition | Fit for Ringi |
| :-- | :-- |
| "The project must use an OSI-approved Open Source license without commercial dual-licensing for all components." | MIT is OSI-approved; the page does not name MIT. Fits, provided no component is proprietary ("may not contain any proprietary, non open-source component"). |
| "The project must already be released in the form that should be signed." | **Not met until v1 exists.** Apply after the first unsigned release. Until then, ship unsigned or Azure-signed. |
| "must be actively maintained" | Fits; maintenance commitment of six months in the proposal. |
| "Binary artifacts must be built from source code in a verifiable way": an automated build | Needs the release built by CI from the tagged commit. Fits with GitHub Actions; the page does not name an CI system. |
| "Every release needs manual approval for signing." | A person approves each release; adds a step, also a control. |
| Multi-factor authentication for all team members; defined author, reviewer and approver roles | Needs at least two people in roles. A one-person team may not satisfy "reviewers" and "approvers". Unknown. |
| A "Code signing policy" section on the project's home page | Write one. |
| "The team responsible for code signing must also be the team responsible for development and maintenance." | Fits. |
| Price | The page prints none; the programme is described as free certificates for eligible projects. |
| Approval time | Not stated. |
| Whose name appears | Not stated on the page read; SignPath Foundation's own name is the publisher on its certificates (general knowledge, to confirm), not ILE Labs'. For a wallet that asks to be trusted by name, Azure with an ILE Labs identity is better. |

## 5. Gaps and honest limits of this research

- Apple's fee, enrolment time and D-U-N-S requirement: not printed on the pages read.
- Whether ILE Labs qualifies for either Microsoft identity route: unknown.
- Tauri versus Electron is undecided (PRD 7.1). Both can be signed and notarized; neither build is byte-reproducible by default, which matters for FR-78 (reproducible builds, an unproven assumption, gap G-10).
- Nothing was run: no certificate bought, no installer built. All first-run behaviour is from vendor documentation and press, so the proposal should say "documented", not "tested". The guide test of deliverable 5 (a first-time user on each system) should record what that user saw with the release as signed.

## 6. The release signature that FR-76 and the proposal promise (G-09)

The proposal says members "check ILE Labs' signature". Nothing says what it is. Proposed text: "Each release file has a detached signature made with ILE Labs' release key (minisign), and a checksum file. The public key is published in three places: the repository, the release notes of every release, and the specification thread (t/11298). A member verifies with one command." Why this and not OS signing alone: it is the only check that works on Linux, it covers the Rust checker and the command line, and it is not tied to a certificate authority or a legal-entity decision. The harness has not yet produced or verified one; FR-76's test ("a tampered download fails the documented signature check") does that in phase 1. Minisign was not researched in this run beyond being the proposed tool.

Also worth recording in the release: build provenance from CI (a signed statement of which commit and workflow built each file). Not researched here.

## 7. Sources (all read 2026-12-08)

- Microsoft Learn, SmartScreen reputation for Windows app developers (updated 2026-08-17): https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation
- Microsoft Learn, Artifact Signing FAQ (2026-11-17) and quickstart (2026-05-21): https://learn.microsoft.com/en-us/azure/artifact-signing/faq , https://learn.microsoft.com/en-us/azure/artifact-signing/quickstart
- Microsoft pricing pages (Basic $9.99, Premium $99.99 as reported by search; the page itself printed "$-" in the cache): https://azure.microsoft.com/pricing/details/artifact-signing/
- SignPath Foundation terms: https://signpath.org/terms
- Apple Developer news, runtime protection in macOS Sequoia: https://developer.apple.com/news/?id=saqachfa ; MacRumors: https://www.macrumors.com/2024/08/06/macos-sequoia-gatekeeper-security-change/ ; AppleInsider: https://appleinsider.com/articles/24/08/06/apple-removes-control-click-option-for-skipping-gatekeeper-in-macos-sequoia
- Apple Developer program pages (fee not printed): https://developer.apple.com/support/compare-memberships/ , https://developer.apple.com/programs/how-it-works/

## 8. Text changes this file supports

| Where | Change |
| :-- | :-- |
| PRD 12.1 and Q-31 | Replace "adds one step" with the first-run steps in section 3, and state the costs in section 2. |
| Proposal 5, "Downloads only, and signed" | Say what is signed: "a detached signature on every file, and the operating systems' own signatures where the platform needs them". |
| Proposal 8, deliverable 5 | Say who pays the $218.88 a year, or that signing is by ILE Labs at its own cost. |
| PRD 15.1 Q-31 | Close it with the recommendation, once ILE Labs picks the identity. |
