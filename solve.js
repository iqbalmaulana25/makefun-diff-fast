// makefun-diff-fast: a faster drop-in for makefun-diff 1.0.0.
//
// Same patch format and the same Myers tie-breaks as makefun-diff 1.0.0
// (deletion wins when a deletion and an insertion reach the same point;
// no pruning of edge diagonals; every snake followed as far as it goes),
// computed over the texts' own split lines with compact typed V rows and
// no per-step allocation.
//
// How it works:
//  - Lines are the texts split on "\n"; a bare last line stays bare, and
//    every line comparison checks bare-ness alongside the text, so "foo\n"
//    and "foo" are different lines. The hot loop compares V values and
//    flat split strings, never allocating; each snake is one comparison
//    against sentinels that end both texts.
//  - Common prefix / suffix are trimmed on the split lines.
//  - Myers's greedy forward search stores one compact Int32Array of
//    furthest x per edit depth d (index (k + d) / 2), with -1 for an
//    unreachable diagonal, carrying each step's insertion predecessor into
//    the next step's deletion predecessor, and stops at the first depth
//    whose reaching diagonal gets to both ends.
//  - The winning path is rebuilt by walking the stored V rows backwards,
//    re-applying the same deletion-on-tie choice at every step, then the
//    runs are turned into hunks exactly as makefun-diff does.

const FORMAT = 'makefun-diff/1';
const CONTEXT = 3;

const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/** One line of a patch: op + the line, a newline, and "%" on its own line when the line had none. */
function written(op, parts, i) {
  if (i < parts.length - 1) return op + parts[i] + '\n';
  return op + parts[i] + '\n%\n';
}

/** make.fun's own patch of input.old into input.new, as one string. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  // Split into lines: a line is its text up to "\n"; the last part is a
  // bare line (no "\n") when non-empty. Two lines are equal when their
  // texts are equal and both end the same way, so "foo\n" and "foo" differ:
  // ob / nb name the bare last line of each text (-1 when there is none),
  // and every line comparison below checks bare-ness alongside the text.
  const aParts = input.old.split('\n');
  const bParts = input.new.split('\n');
  const aLast = aParts.length - 1;
  const bLast = bParts.length - 1;
  const n = aLast + (aParts[aLast] !== '' ? 1 : 0);
  const m = bLast + (bParts[bLast] !== '' ? 1 : 0);
  const ob = aParts[aLast] !== '' ? aLast : -1;
  const nb = bParts[bLast] !== '' ? bLast : -1;

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && aParts[prefix] === bParts[prefix] && (prefix === ob) === (prefix === nb)) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && aParts[n - 1 - suffix] === bParts[m - 1 - suffix] && (n - 1 - suffix === ob) === (m - 1 - suffix === nb)) suffix++;

  const N = n - prefix - suffix;
  const M = m - prefix - suffix;
  // The middle lines, each followed by a sentinel no line can equal (-1 and
  // -2 are distinct, so the snake stops at either text's end with one test).
  // obm / nbm name the bare line inside the middle, if it is there (-1 if
  // it was trimmed away or does not exist).
  const a = aParts.slice(prefix, n - suffix);
  const b = bParts.slice(prefix, m - suffix);
  a.push(-1);
  b.push(-2);
  const obm = ob >= prefix && ob < n - suffix ? ob - prefix : -1;
  const nbm = nb >= prefix && nb < m - suffix ? nb - prefix : -1;

  // Myers's greedy forward search. Vs[d] holds the furthest x on each
  // diagonal at d edits, compactly: index j = (k + d) / 2 for k = 2j - d,
  // so a row is d + 1 long and -1 marks an unreachable diagonal.
  const Vs = [];
  let D = 0;
  const v0 = new Int32Array(1);
  let x = 0;
  let y = 0;
  while (a[x] === b[y] && (x === obm) === (y === nbm)) { x++; y++; }
  v0[0] = x;
  Vs.push(v0);
  if (x !== N || y !== M) {
    outer: for (let d = 1; ; d++) {
      const v = new Int32Array(d + 1);
      Vs.push(v);
      const prev = Vs[d - 1];
      // The insertion predecessor of this step (prev[j]) is the deletion
      // predecessor of the next (prev[(j + 1) - 1]), so carry it over.
      let pvDel = -1;
      let pvIns = prev[0];
      for (let j = 0; j <= d; j++) {
        const k = 2 * j - d;
        // A deletion is possible while the predecessor still holds an old
        // line (pv < N); an insertion while it still holds a new line
        // (pv - k <= M). Deletion wins the tie, as in makefun-diff.
        let xDel = -1;
        let xIns = -1;
        if (pvDel >= 0 && pvDel < N) xDel = pvDel + 1;
        if (pvIns >= 0 && pvIns - k <= M) xIns = pvIns;
        if (xDel >= 0 || xIns >= 0) {
          x = xDel >= xIns ? xDel : xIns;
          y = x - k;
          while (a[x] === b[y] && (x === obm) === (y === nbm)) { x++; y++; }
          v[j] = x;
        } else {
          v[j] = -1;
        }
        pvDel = pvIns;
        pvIns = prev[j + 1];
      }
      // Only the diagonal k = N - M can reach both ends; it is j = (N - M + d) / 2,
      // so a row is done when that entry, if it exists, reaches N.
      const t = N - M + d;
      if ((t & 1) === 0) {
        const tj = t >> 1;
        if (tj >= 0 && tj <= d && v[tj] === N) { D = d; break outer; }
      }
    }
  }

  // Walk the winning path back from (N, M) at d = D, diagonal k = N - M,
  // re-applying the same predecessor choice at every step. Each step
  // contributes one edit and the snake of kept lines that follows it.
  const segs = [];
  let k = N - M;
  x = N;
  for (let d = D; d >= 1; d--) {
    const prev = Vs[d - 1];
    const j = (k + d) / 2;
    const pvDel = prev[j - 1];
    const pvIns = prev[j];
    let xDel = -1;
    let xIns = -1;
    if (pvDel >= 0 && pvDel < N) xDel = pvDel + 1;
    if (pvIns >= 0 && pvIns - k <= M) xIns = pvIns;
    let x0;
    let del;
    if (xDel >= xIns) { x0 = xDel; del = true; }
    else { x0 = xIns; del = false; }
    segs.push({ keep: x - x0, del });
    if (del) { x = x0 - 1; k = k - 1; }
    else { x = x0; k = k + 1; }
  }

  // The runs of the edit script, in order, merging neighbours of one kind.
  const runs = [];
  const pushRun = (kind, count) => {
    if (count <= 0) return;
    const last = runs[runs.length - 1];
    if (last !== undefined && last.kind === kind) last.count += count;
    else runs.push({ kind, count });
  };
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  pushRun(KEEP, Vs[0][0]);
  for (let i = segs.length - 1; i >= 0; i--) {
    const s = segs[i];
    pushRun(s.del ? DELETE : INSERT, 1);
    pushRun(KEEP, s.keep);
  }
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs: each a stretch of deletions and insertions between two
  // kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written('=', aParts, at));
      for (let i = 0; i < c.dels; i++) out.push(written('-', aParts, c.o + i));
      for (let i = 0; i < c.ins; i++) out.push(written('+', bParts, c.p + i));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', aParts, at));
  }
  return out.join('');
}
