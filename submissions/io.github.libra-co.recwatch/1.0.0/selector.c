// SPDX-License-Identifier: MIT
// RecWatch, SDK v1. All state is in the host's room-scoped private document.
// No clock, OBS, file or network imports. Never use a scene name as a signal.
typedef unsigned int u32;
typedef unsigned long long u64;
typedef unsigned char byte;

static char in[49152], out[4096];
static u32 pos, limit, used, invalid;
static char at(u32 i) { return i < limit ? in[i] : 0; }
static void skip(void) {
    while (pos < limit && (byte)in[pos] <= ' ')
        ++pos;
}

// Host input is already JSON. Index tokens once, so escaped strings and
// nested fields in settings or the previous document cannot act as keys.
typedef struct {
    u32 start, end, next;
} Token;
static Token tok[320];
static u32 last;
static u32 parse(u32 depth) {
    skip();
    if (depth > 16 || last + 1 >= sizeof tok / sizeof *tok || pos >= limit)
        return 0;
    u32 n = ++last;
    tok[n].start = pos;
    char c = in[pos++];
    if (c == '"') {
        for (;;) {
            if (pos >= limit)
                return 0;
            char v = in[pos++];
            if (v == '"')
                break;
            if (v == '\\')
                ++pos;
        }
    } else if (c == '{' || c == '[') {
        char close = c == '{' ? '}' : ']';
        skip();
        if (at(pos) != close)
            for (;;) {
                if (!parse(depth + 1))
                    return 0;
                if (c == '{') {
                    skip();
                    if (at(pos++) != ':' || !parse(depth + 1))
                        return 0;
                }
                skip();
                if (at(pos) == close)
                    break;
                if (at(pos++) != ',')
                    return 0;
            }
        ++pos;
    } else {
        while (pos < limit) {
            char v = in[pos];
            if (v == ',' || v == '}' || v == ']' || (byte)v <= ' ')
                break;
            ++pos;
        }
    }
    tok[n].end = pos;
    tok[n].next = last + 1;
    return n;
}

static int equal(u32 t, const char *value) {
    if (!t)
        return 0;
    for (u32 p = tok[t].start; p < tok[t].end; ++p)
        if (!*value || in[p] != *value++)
            return 0;
    return !*value;
}
static int token_eq(u32 a, u32 b) {
    if (!a || !b || tok[a].end - tok[a].start != tok[b].end - tok[b].start)
        return 0;
    for (u32 i = tok[a].start, j = tok[b].start; i < tok[a].end; ++i, ++j)
        if (in[i] != in[j])
            return 0;
    return 1;
}
static int is_string(u32 t) {
    return t && in[tok[t].start] == '"' && tok[t].end - tok[t].start > 2 &&
           tok[t].end - tok[t].start <= 258;
}
static u32 get(u32 t, const char *name) {
    if (!t || in[tok[t].start] != '{')
        return 0;
    for (u32 p = t + 1; p < tok[t].next; p = tok[tok[p].next].next)
        if (equal(p, name))
            return tok[p].next;
    return 0;
}
#define KEY(t, key) get(t, "\"" #key "\"")
#define IS(t, name) equal(t, "\"" #name "\"")
static int flag(u32 t) { return equal(t, "true") ? 1 : equal(t, "false") ? 0 : -1; }
static u32 number(u32 t) {
    if (!t)
        return 0;
    u32 v = 0;
    for (u32 p = tok[t].start; p < tok[t].end; ++p) {
        u32 digit = (u32)(in[p] - '0');
        if (digit > 9 || v > (0xffffffffu - digit) / 10)
            return 0;
        v = v * 10 + digit;
    }
    return v;
}
static void ch(char c) {
    if (used < sizeof out)
        out[used++] = c;
    else
        invalid = 1;
}
static void text(const char *s) {
    while (*s)
        ch(*s++);
}
static void opaque(u32 t) {
    if (!is_string(t)) {
        invalid = 1;
        return;
    }
    for (u32 p = tok[t].start; p < tok[t].end; ++p)
        ch(in[p]);
}
static void uint_text(u32 n) {
    if (n >= 10)
        uint_text(n / 10);
    ch((char)('0' + n % 10));
}
static void pair(u32 n) {
    ch((char)('0' + n / 10));
    ch((char)('0' + n % 10));
}
static void clock_text(u32 epoch) {
    u32 sec = (epoch % 86400 + 28800) % 86400;
    pair(sec / 3600);
    ch(':');
    pair(sec / 60 % 60);
    ch(':');
    pair(sec % 60);
}
static u64 result(void) { return invalid ? 0 : (((u64)(u32)out << 32) | used); }

enum Phase { UNKNOWN, IDLE, RECORDING, MISSING, PAUSED };
enum End { OPEN, RECOVERED, STOPPED, UNCERTAIN, BACK_AFTER_LOSS, STOP_AFTER_LOSS };
enum Part { BEGIN, REASON, FINISH, END_KIND, WIDTH };
enum { KEEP = 3, SLOTS = KEEP * WIDTH };

// A missing boolean is not evidence of a stopped recording.
static u32 phase(u32 d) {
    if (flag(KEY(d, connected)) != 1)
        return UNKNOWN;
    int live = flag(KEY(d, streaming));
    if (live != 1)
        return live == 0 ? IDLE : UNKNOWN;
    int rec = flag(KEY(d, recording)), pause = flag(KEY(d, paused));
    if (rec < 0 || pause < 0)
        return UNKNOWN;
    return pause ? PAUSED : rec ? RECORDING : MISSING;
}

static void row(const u32 *r) {
    text("{\"text\":\"");
    clock_text(r[BEGIN]);
    text(r[REASON] == PAUSED ? " · 录制暂停" : " · 未录制");
    text("\",\"detail\":\"");
    if (r[END_KIND] == OPEN)
        text("尚未确认恢复");
    else if (r[END_KIND] == UNCERTAIN)
        text("曾失联 · 尚未确认恢复");
    else {
        clock_text(r[FINISH]);
        if (r[END_KIND] == STOPPED || r[END_KIND] == STOP_AFTER_LOSS)
            text(" 停流 · 结束时间未知");
        else if (r[END_KIND] == BACK_AFTER_LOSS || r[FINISH] < r[BEGIN])
            text(" 已录制 · 时长未知");
        else {
            u32 elapsed = r[FINISH] - r[BEGIN];
            text(" 恢复 · 约 ");
            if (elapsed >= 60) {
                uint_text(elapsed / 60);
                text("分");
            }
            uint_text(elapsed % 60);
            text("秒");
        }
    }
    text("\"}");
}

static u64 observe(u32 e, u32 data) {
    u32 now = number(KEY(e, time)), sid = KEY(e, session);
    if (!now || !is_string(sid))
        return 0;
    int same = token_eq(sid, KEY(data, session));
    u32 previous = same ? number(KEY(data, phase)) : UNKNOWN;
    u32 count = same ? number(KEY(data, count)) : 0;
    u32 slots[SLOTS];
    for (u32 i = 0; i < SLOTS; ++i)
        slots[i] = 0;
    u32 history = same ? KEY(data, spans) : 0;
    if (history && in[tok[history].start] == '[') {
        u32 j = 0;
        for (u32 p = history + 1; p < tok[history].next && j < SLOTS; p = tok[p].next)
            slots[j++] = number(p);
    }
    u32 current = phase(KEY(e, details));
    int open = slots[BEGIN] && (slots[END_KIND] == OPEN || slots[END_KIND] == UNCERTAIN);
    int warn = current >= MISSING && !open;
    int lost = current == UNKNOWN && previous >= RECORDING;
    if (warn) {
        for (u32 i = SLOTS; i-- > WIDTH;)
            slots[i] = slots[i - WIDTH];
        slots[BEGIN] = now;
        slots[REASON] = current;
        slots[FINISH] = 0;
        slots[END_KIND] = OPEN;
        if (count < 0xffffffffu)
            ++count;
    } else if (open && current == UNKNOWN) {
        slots[END_KIND] = UNCERTAIN;
    } else if (open && (current == RECORDING || current == IDLE)) {
        int blind = slots[END_KIND] == UNCERTAIN;
        slots[FINISH] = now;
        slots[END_KIND] = current == IDLE ? (blind ? STOP_AFTER_LOSS : STOPPED)
                                          : (blind ? BACK_AFTER_LOSS : RECOVERED);
    }
    const char *names[] = {"unknown", "idle", "safe", "missing", "paused"};
    text("{\"rules\":[\"");
    text(names[current]);
    ch('"');
    if (warn)
        text(",\"warn\"");
    if (lost)
        text(",\"lost\"");
    text("],\"data\":{\"put\":{\"session\":");
    opaque(sid);
    text(",\"seen\":\"");
    clock_text(now);
    text("\",\"count\":");
    uint_text(count);
    text(",\"phase\":");
    uint_text(current);
    text(",\"spans\":[");
    for (u32 i = 0; i < SLOTS; ++i) {
        if (i)
            ch(',');
        uint_text(slots[i]);
    }
    text("],\"recent\":[");
    for (u32 i = 0; i < SLOTS && slots[i]; i += WIDTH) {
        if (i)
            ch(',');
        row(slots + i);
    }
    text("]}");
    if (!same && !token_eq(sid, KEY(data, mark_session)))
        text(",\"remove\":[\"status\",\"last_ref\",\"mark_session\",\"request\"]");
    text("}}");
    return result();
}

// A click opens one association with a new reference. Keep a pending
// confirmation visible on a double click, but do not show an old success
// as the outcome of a subsequent request.
static u64 request_mark(u32 e, u32 data) {
    u32 sid = KEY(e, session);
    if (!is_string(sid))
        return 0;
    int same = token_eq(sid, KEY(data, mark_session));
    text("{\"rules\":[\"mark\"],\"data\":{\"put\":{\"request\":true,\"mark_session\":");
    opaque(sid);
    ch('}');
    if (!same)
        text(",\"remove\":[\"status\",\"last_ref\"]");
    else if (!IS(KEY(data, status), queued))
        text(",\"remove\":[\"status\"]");
    text("}}");
    return result();
}

static u64 receipt(u32 e, u32 data) {
    u32 detail = KEY(e, details), ref = KEY(detail, reference), sid = KEY(e, session);
    u32 old = KEY(data, last_ref), value = KEY(e, content);
    if (!IS(KEY(detail, rule), mark) || !IS(KEY(detail, effect), marker) || !is_string(ref) ||
        !is_string(sid) || !token_eq(value, KEY(detail, status)) ||
        !token_eq(sid, KEY(data, mark_session)))
        return 0;
    int waiting = IS(KEY(data, status), queued);
    if (token_eq(ref, old)) {
        if (!waiting || IS(value, queued))
            return 0;
        // A final result for A may arrive after the user clicked B.
        // It must not consume the new association reserved for B.
        text("[\"marked\"]");
        return result();
    }
    // Ignore unsolicited callbacks, especially late queued receipts.
    if (flag(KEY(data, request)) != 1)
        return 0;
    int refusal = IS(value, cooldown) || IS(value, overflow) || IS(value, quiet) ||
                  IS(value, empty) || IS(value, conflict);
    if (!IS(value, queued)) {
        if (refusal && waiting) {
            // Consume a rejected click but keep the earlier accepted request.
            text("[\"associate\"]");
            return result();
        }
        if (waiting || (is_string(old) && !refusal))
            return 0;
    }
    text("{\"rules\":[\"associate\",\"marked\"],\"data\":{\"put\":{\"last_ref\":");
    opaque(ref);
    text("}}}");
    return result();
}

u32 input(void) { return (u32)in; }
u64 on_event(int kind, int length, int cents) {
    (void)kind;
    (void)cents;
    if (length <= 0 || (u32)length > sizeof in)
        return 0;
    pos = last = used = invalid = 0;
    limit = (u32)length;
    u32 root = parse(0);
    skip();
    if (!root || pos != limit)
        return 0;
    u32 e = KEY(root, event), data = KEY(root, data), type = KEY(e, kind);
    if (flag(KEY(e, recovered)) == 1)
        return 0;
    if (IS(type, devices))
        return observe(e, data);
    if (IS(type, receipt))
        return receipt(e, data);
    if (IS(type, button) && IS(KEY(e, content), mark))
        return request_mark(e, data);
    return 0;
}
