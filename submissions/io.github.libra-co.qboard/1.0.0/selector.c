// Independent SDK v3 selector. No imports, host calls, or persistent Wasm
// state. The host supplies compact UTF-8 JSON. Keep string slices JSON-escaped
// end-to-end.
typedef unsigned char Byte;
typedef unsigned int U32;
typedef unsigned long long U64;
typedef struct {
  const Byte *p;
  U32 n;
} Text;
#define STR(lit) ((Text){(const Byte *)(lit), sizeof(lit) - 1})
#define IS(t, lit) same((t), STR(lit))
#define CAP 8
#define MAX_CHARS 80

static Byte inbox[48 * 1024], reply[16 * 1024];
static U32 used;
static int failed;
typedef struct {
  Text key, value;
} Pair;
typedef struct {
  Text owner, body;
} Question;
static Question line[CAP];
static Pair event[32], data[32], settings[12];

__attribute__((export_name("input"))) Byte *input(void) { return inbox; }
static int same(Text a, Text b) {
  if (a.n != b.n)
    return 0;
  for (U32 i = 0; i < a.n; i++)
    if (a.p[i] != b.p[i])
      return 0;
  return 1;
}
static const Byte *spaces(const Byte *p, const Byte *end) {
  while (p < end && *p <= 32)
    ++p;
  return p;
}
static int contains_zero(U64 x) {
  return ((x - 0x0101010101010101ULL) & ~x & 0x8080808080808080ULL) != 0;
}
static const Byte *after_string(const Byte *p, const Byte *end) {
  ++p;
  while (p < end) {
    if (*p == '\\' && end - p >= 2) {
      p += p[1] == 'u' && end - p >= 6 ? 6 : 2;
      continue;
    }
    // In a quote-free chunk, escapes matter only if they cross its end.
    // Wasm permits unaligned loads. Parsing below handles other chunks.
    if (end - p >= 8) {
      U64 v;
      __builtin_memcpy(&v, p, 8);
      if (!contains_zero(v ^ 0x2222222222222222ULL) && p[7] != '\\') {
        p += 8;
        continue;
      }
    }
    const Byte *stop = end - p > 8 ? p + 8 : end;
    while (p < stop) {
      Byte c = *p++;
      if (c == '"')
        return p;
      if (c == '\\' && p < end) {
        if (*p == 'u' && end - p >= 5)
          p += 5;
        else
          ++p;
      }
    }
  }
  failed = 1;
  return end;
}
// Skip one JSON value without ever mistaking viewer text for a field name.
static const Byte *after_value(const Byte *p, const Byte *end) {
  U32 depth = 0;
  while (p < end) {
    Byte c = *p;
    if (!depth && (c == ',' || c == '}' || c == ']' || c <= 32))
      break;
    if (c == '"') {
      p = after_string(p, end);
      if (!depth)
        break;
    } else {
      ++p;
      if (c == '[' || c == '{')
        ++depth;
      if (c == ']' || c == '}') {
        if (!depth) {
          failed = 1;
          break;
        }
        if (!--depth)
          break;
      }
    }
  }
  return p;
}
static Text string(Text v) {
  if (v.n < 2 || v.p[0] != '"' || v.p[v.n - 1] != '"')
    return STR("");
  return (Text){v.p + 1, v.n - 2};
}
static U32 ne, nd, ns;
// Descend only into the public selector envelope. Index the three children in
// a single pass. Rescanning the same messages quickly exhausts the host budget.
static const Byte *parse(const Byte *p, const Byte *end, Pair *out, U32 limit,
                         U32 *count) {
  if (p >= end || *p != '{') {
    failed = 1;
    return end;
  }
  p = spaces(p + 1, end);
  while (p < end && *p == '"' && !failed) {
    const Byte *k = p;
    p = after_string(p, end);
    Text key = string((Text){k, p - k});
    p = spaces(p, end);
    if (p >= end || *p++ != ':') {
      failed = 1;
      return end;
    }
    const Byte *b = p = spaces(p, end);
    if (!out && IS(key, "event"))
      p = parse(p, end, event, 32, &ne);
    else if (!out && IS(key, "settings"))
      p = parse(p, end, settings, 12, &ns);
    else if (!out && IS(key, "data") && p < end && *p == '{')
      p = parse(p, end, data, 32, &nd);
    else {
      p = after_value(p, end);
      if (out) {
        if (*count == limit) {
          failed = 1;
          return end;
        }
        out[(*count)++] = (Pair){key, {b, p - b}};
      }
    }
    p = spaces(p, end);
    if (p >= end || *p != ',')
      break;
    p = spaces(p + 1, end);
  }
  if (p >= end || *p != '}') {
    failed = 1;
    return end;
  }
  return p + 1;
}
static Text get(const Pair *pairs, U32 n, Text key) {
  for (U32 i = 0; i < n; i++)
    if (same(pairs[i].key, key))
      return pairs[i].value;
  return STR("");
}
static void put(Text v) {
  if (v.n > sizeof(reply) - used) {
    failed = 1;
    return;
  }
  __builtin_memcpy(reply + used, v.p, v.n);
  used += v.n;
}
#define EMIT(s) put(STR(s))
static void quoted(Text v) {
  EMIT("\"");
  put(v);
  EMIT("\"");
}
static Text slot(char key[2], Byte index) {
  key[1] = '0' + index;
  return (Text){(const Byte *)key, 2};
}
static int delimiter(Text v, int colon) {
  if (!v.n)
    return 0;
  if (*v.p == ' ' || (colon && *v.p == ':'))
    return 1;
  if (v.n >= 3 &&
      (IS(((Text){v.p, 3}), "　") || (colon && IS(((Text){v.p, 3}), "："))))
    return 3;
  if (v.n >= 2 && *v.p == '\\' &&
      (v.p[1] == 't' || v.p[1] == 'n' || v.p[1] == 'r'))
    return 2;
  return 0;
}
static Text trim(Text t) {
  const Byte *p = t.p, *end = p + t.n;
  while (p < end) {
    if (*p == ' ')
      ++p;
    else if (*p == 0xe3 && end - p >= 3 && p[1] == 0x80 && p[2] == 0x80)
      p += 3;
    else if (*p == '\\' && end - p >= 2 &&
             (p[1] == 't' || p[1] == 'n' || p[1] == 'r'))
      p += 2;
    else
      break;
  }
  while (end > p && end[-1] == ' ')
    --end;
  return (Text){p, end - p};
}
static Text bounded(Text t) {
  U32 i = 0;
  for (int n = 0; i < t.n && n < MAX_CHARS; n++) {
    U32 start = i;
    Byte b = t.p[i++];
    if (b == '\\') {
      if (i >= t.n)
        return STR("");
      if (t.p[i++] == 'u')
        i += 4;
    } else if (b > 127) {
      i += b >= 240 ? 3 : b >= 224 ? 2 : 1;
    }
    if (i > t.n)
      return (Text){t.p, start};
  }
  return (Text){t.p, i};
}
static Text question(Text body, Text prefix) {
  body = trim(body);
  if (!prefix.n || body.n <= prefix.n ||
      !same((Text){body.p, prefix.n}, prefix))
    return STR("");
  body.p += prefix.n;
  body.n -= prefix.n;
  U32 n = delimiter(body, 1);
  if (!n)
    return STR("");
  return bounded(trim((Text){body.p + n, body.n - n}));
}

__attribute__((export_name("on_event"))) U64 on_event(int unused_kind, U32 size,
                                                      int unused_amount) {
  (void)unused_kind;
  (void)unused_amount;
  if (!size || size > sizeof(inbox))
    return 0;
  used = 0;
  failed = 0;
  ne = nd = ns = 0;
  parse(inbox, inbox + size, 0, 0, 0);
  if (failed || !ne || IS(get(event, ne, STR("recovered")), "true"))
    return 0;
  Text kind = string(get(event, ne, STR("kind")));
  Text body = string(get(event, ne, STR("content")));
  Text session = string(get(event, ne, STR("session")));
  Text who = string(get(event, ne, STR("viewer")));
  int main_chat = IS(kind, "chat"),
      is_chat = main_chat || IS(kind, "source_chat");
  if (is_chat && (!who.n || who.n > 256))
    return 0;
  Text prefix = trim(string(get(settings, ns, STR("prefix"))));
  Text q = is_chat ? question(body, prefix) : STR("");
  if (failed || (is_chat && !q.n))
    return 0;
  if (failed || !session.n || session.n > 256)
    return 0;
  int paused = 0;
  U32 count = 0;
  char qk[2] = {'q', 0}, uk[2] = {'u', 0};
  if (same(string(get(data, nd, STR("scope"))), session)) {
    paused = IS(get(data, nd, STR("paused")), "true");
    // Rebuild the queue by slot number, independent of JSON key order.
    for (U32 i = 0; i < CAP; ++i)
      line[i] = (Question){STR(""), STR("")};
    for (U32 i = 0; i < nd; ++i) {
      Text k = data[i].key;
      if (k.n != 2 || k.p[1] < '0' || k.p[1] >= '0' + CAP)
        continue;
      Question *entry = &line[k.p[1] - '0'];
      if (k.p[0] == 'u')
        entry->owner = string(data[i].value);
      if (k.p[0] == 'q')
        entry->body = string(data[i].value);
    }
    while (count < CAP && line[count].body.n)
      ++count;
  }
  Text rule;
  if (is_chat) {
    if (paused)
      return 0;
    U32 i = 0;
    while (i < count && !same(line[i].owner, who))
      ++i;
    if (i == CAP || (i < count && same(line[i].body, q)))
      return 0;
    line[i] = (Question){who, q};
    if (i == count)
      ++count;
    rule = main_chat ? STR("join") : STR("extra");
  } else if (IS(kind, "button")) {
    rule = body;
    if (IS(body, "manual")) {
      q = bounded(trim(string(get(event, ne, STR("input")))));
      if (!q.n || count == CAP)
        return 0;
      line[count++] = (Question){STR(""), q};
    } else if (IS(body, "pause"))
      paused = 1;
    else if (IS(body, "resume"))
      paused = 0;
    else if (IS(body, "clear")) {
      if (!paused)
        return 0;
      count = 0;
    } else {
      int later = IS(body, "later");
      if (!count || (later && count == 1) ||
          !(later || IS(body, "skip") || IS(body, "done")))
        return 0;
      Question head = line[0];
      for (U32 i = 1; i < count; i++)
        line[i - 1] = line[i];
      if (later)
        line[count - 1] = head;
      else
        --count;
    }
  } else {
    if (IS(kind, "connect"))
      rule = STR("open");
    else if (IS(kind, "start"))
      rule = STR("begin");
    else if (IS(kind, "stop"))
      rule = STR("end");
    else if (IS(kind, "disconnect"))
      rule = STR("leave");
    else
      return 0;
    if (!IS(kind, "connect")) {
      count = 0;
      paused = IS(kind, "stop") || IS(kind, "disconnect");
    }
  }
  EMIT("{\"rules\":[");
  quoted(rule);
  EMIT("],\"data\":{\"put\":{\"scope\":");
  quoted(session);
  EMIT(",\"paused\":");
  put(paused ? STR("true") : STR("false"));
  EMIT(",\"state\":\"");
  if (paused)
    EMIT("已暂停");
  else if (count == CAP)
    EMIT("已满，可改题");
  else
    EMIT("收题中");
  EMIT(" · ");
  Byte digit = '0' + count;
  put((Text){&digit, 1});
  EMIT("/8 · 口令「");
  put(prefix);
  EMIT("」\"");
  for (U32 i = 0; i < count; i++) {
    EMIT(",");
    quoted(slot(qk, i));
    EMIT(":");
    quoted(line[i].body);
    EMIT(",");
    quoted(slot(uk, i));
    EMIT(":");
    quoted(line[i].owner);
  }
  EMIT("},\"remove\":[");
  for (U32 i = count; i < CAP; i++) {
    if (i != count)
      EMIT(",");
    quoted(slot(qk, i));
    EMIT(",");
    quoted(slot(uk, i));
  }
  EMIT("]}}");
  if (failed)
    return 0;
  return ((U64)(U32)reply << 32) | used;
}
