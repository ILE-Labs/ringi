# Sizes of a NIP-17 gift wrap carrying a payload, per NIP-44 v2 as pinned (44.md at 7b2b463, calc_padded_len, u16/u32 prefix).
import math, sys
def padded_len(L):
    if L <= 32: return 32
    next_power = 1 << (math.floor(math.log2(L - 1)) + 1)
    chunk = 32 if next_power <= 256 else next_power // 8
    return chunk * ((L - 1) // chunk + 1)
def nip44_b64_len(L):
    prefix = 2 if L < 65536 else 6
    raw = 1 + 32 + prefix + padded_len(L) + 32   # version, nonce, ciphertext(prefix+padded), mac
    return 4 * math.ceil(raw / 3)
EVENT_FIXED = len('{"id":"","pubkey":"","created_at":1700000000,"kind":1059,"tags":[],"content":"","sig":""}') + 64 + 64 + 128
PTAG = len('["p",""],') + 64
def wrap_size(payload_escaped, n_recipients_in_rumor):
    rumor = EVENT_FIXED - 128 - len('"sig":""') + payload_escaped + PTAG * n_recipients_in_rumor  # rumor has no sig
    seal = EVENT_FIXED + nip44_b64_len(rumor)
    wrap = EVENT_FIXED + PTAG + nip44_b64_len(seal)
    return rumor, seal, wrap, wrap + len('["EVENT",]')
for N in (3, 15):
    for name, size in (("signature record", 367), ("DAO payout small", 1388), ("DAO payout format C", 2371), ("PR #34 format C", 733078)):
        for esc in (1.00, 1.05):
            r, s, w, msg = wrap_size(math.ceil(size * esc), N - 1)
            print(f"N={N:2d} {name:20s} esc={esc:.2f} rumor={r:9,d} seal={s:9,d} wrap={w:9,d} relay-msg={msg:9,d}")
# Largest payload (escaped) whose relay message fits each limit, N=15 (p-tags 14)
for limit in (131072, 524288, 1000000):
    lo, hi = 1, 2_000_000
    while lo < hi:
        mid = (lo + hi + 1) // 2
        if wrap_size(mid, 14)[3] <= limit: lo = mid
        else: hi = mid - 1
    chunks = math.ceil(733078 * 1.05 / lo)
    print(f"limit {limit:9,d}: max escaped payload {lo:9,d}; PR #34 chunks (esc 1.05) {chunks}; events for 15 members incl. self copy {chunks*15}")
